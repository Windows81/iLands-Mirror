import { manualBrowserInstructions, runLoginFlow } from "./oauth.js";
import { DEFAULT_BYOA_GATEWAY_URL, DEFAULT_OAUTH_CLIENT_ID, DEFAULT_OAUTH_ISSUER, byoaGatewayUrlFor, loadFreshCredentials } from "./resolve.js";
import { clearCredentials, loadCredentials, saveCredentials } from "./store.js";
function parseAuthFlags(argv, valueFlags, booleanFlags) {
    const values = {};
    const booleans = new Set();
    const allowedValues = new Set(valueFlags);
    const allowedBooleans = new Set(booleanFlags);
    for (let index = 0; index < argv.length; index += 1) {
        const token = argv[index];
        if (token === undefined) {
            break;
        }
        const equalsIndex = token.indexOf("=");
        const key = equalsIndex >= 0 ? token.slice(0, equalsIndex) : token;
        if (allowedBooleans.has(key)) {
            if (equalsIndex >= 0) {
                return { error: `${key} does not take a value` };
            }
            booleans.add(key);
            continue;
        }
        if (!allowedValues.has(key)) {
            return { error: `unknown flag: ${key}` };
        }
        const value = equalsIndex >= 0 ? token.slice(equalsIndex + 1) : argv[index + 1];
        if (value === undefined) {
            return { error: `${key} requires a value` };
        }
        if (equalsIndex < 0) {
            index += 1;
        }
        values[key] = value;
    }
    return { values, booleans };
}
function jsonLine(data) {
    return `${JSON.stringify(data)}\n`;
}
export async function runLoginCommand(argv, env = process.env) {
    const parsed = parseAuthFlags(argv, ["--client-id", "--issuer", "--gateway", "--timeout-seconds"], ["--no-browser"]);
    if ("error" in parsed) {
        return { exitCode: 2, stderr: jsonLine({ ok: false, code: "E_UNKNOWN_OPTION", message: parsed.error }) };
    }
    const clientId = parsed.values["--client-id"]?.trim() || env.ILANDS_OAUTH_CLIENT_ID?.trim() || DEFAULT_OAUTH_CLIENT_ID;
    const issuer = parsed.values["--issuer"]?.trim() || env.ILANDS_OAUTH_ISSUER?.trim() || DEFAULT_OAUTH_ISSUER;
    const gateway = parsed.values["--gateway"]?.trim() || env.ILANDS_GATEWAY_URL?.trim() || DEFAULT_BYOA_GATEWAY_URL;
    const timeoutSeconds = Number(parsed.values["--timeout-seconds"] ?? "");
    try {
        const creds = await runLoginFlow({
            issuer,
            clientId,
            gatewayUrl: gateway,
            ...(Number.isFinite(timeoutSeconds) && timeoutSeconds > 0 ? { timeoutMs: timeoutSeconds * 1000 } : {}),
            ...(parsed.booleans.has("--no-browser")
                ? {
                    onAuthorizeUrl: (url) => {
                        process.stderr.write(`${manualBrowserInstructions(url)}\n`);
                    }
                }
                : {})
        });
        saveCredentials(creds, env);
        return {
            exitCode: 0,
            stdout: jsonLine({
                ok: true,
                logged_in: true,
                user: creds.user,
                issuer: creds.issuer,
                gateway_url: creds.gatewayUrl ?? DEFAULT_BYOA_GATEWAY_URL,
                access_token_expires_at: creds.expiresAt,
                hint: "ilands-runner, ilands, and dl now use this login (shared credential store)."
            })
        };
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const hint = error instanceof Error && "hint" in error ? error.hint : undefined;
        return {
            exitCode: 1,
            stderr: jsonLine({
                ok: false,
                code: "E_BACKEND",
                message: `login failed: ${message}`,
                ...(hint ? { hint } : {})
            })
        };
    }
}
export function runLogoutCommand(env = process.env) {
    const had = loadCredentials(env) !== null;
    clearCredentials(env);
    return {
        exitCode: 0,
        stdout: jsonLine({ ok: true, logged_in: false, cleared: had })
    };
}
export async function runWhoamiCommand(env = process.env) {
    let creds = null;
    try {
        creds = await loadFreshCredentials(env);
    }
    catch (error) {
        return {
            exitCode: 1,
            stderr: jsonLine({
                ok: false,
                logged_in: false,
                message: error instanceof Error ? error.message : String(error),
                hint: "run `ilands-runner login`"
            })
        };
    }
    if (!creds) {
        return {
            exitCode: 1,
            stderr: jsonLine({
                ok: false,
                logged_in: false,
                message: "not logged in",
                hint: "run `ilands-runner login` or `ilands-runner init`"
            })
        };
    }
    const now = Math.floor(Date.now() / 1000);
    return {
        exitCode: 0,
        stdout: jsonLine({
            ok: true,
            mode: "byoa",
            logged_in: true,
            user: creds.user,
            issuer: creds.issuer,
            gateway_url: byoaGatewayUrlFor(creds, env),
            access_token_expires_at: creds.expiresAt,
            access_token_expired: creds.expiresAt <= now,
            has_refresh_token: Boolean(creds.refreshToken)
        })
    };
}
//# sourceMappingURL=cli.js.map