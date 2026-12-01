import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
export class ByoaOauthError extends Error {
    hint;
    constructor(message, hint) {
        super(message);
        this.name = "ByoaOauthError";
        this.hint = hint;
    }
}
const OAUTH_SCOPES = "profile email offline_access";
export const DEFAULT_LOGIN_TIMEOUT_MS = 30 * 60_000;
const DEFAULT_EXPIRES_IN_S = 3600;
const BROWSER_OPEN_CONFIRMATION_MS = 3_000;
function stripSlash(url) {
    return url.replace(/\/+$/, "");
}
function base64url(buf) {
    return buf.toString("base64url");
}
export function generatePkce() {
    const verifier = base64url(randomBytes(48));
    const challenge = base64url(createHash("sha256").update(verifier).digest());
    return { verifier, challenge };
}
async function postForm(url, form, fetchImpl) {
    const res = await fetchImpl(url, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(form).toString()
    });
    const text = await res.text();
    if (!res.ok) {
        throw new ByoaOauthError(`token endpoint returned ${res.status}: ${text.slice(0, 300)}`, "the OAuth client may be misconfigured; check --client-id / --issuer");
    }
    const parsed = JSON.parse(text);
    if (!isRecord(parsed) || typeof parsed.access_token !== "string") {
        throw new ByoaOauthError("token endpoint returned a malformed response (no access_token)");
    }
    return {
        access_token: parsed.access_token,
        ...(typeof parsed.refresh_token === "string" ? { refresh_token: parsed.refresh_token } : {}),
        ...(typeof parsed.expires_in === "number" ? { expires_in: parsed.expires_in } : {}),
        ...(typeof parsed.token_type === "string" ? { token_type: parsed.token_type } : {}),
        ...(typeof parsed.scope === "string" ? { scope: parsed.scope } : {})
    };
}
export async function exchangeCode(args) {
    return postForm(`${stripSlash(args.issuer)}/oauth/token`, {
        grant_type: "authorization_code",
        code: args.code,
        redirect_uri: args.redirectUri,
        client_id: args.clientId,
        code_verifier: args.verifier
    }, args.fetchImpl ?? fetch);
}
export async function refreshAccessToken(args) {
    return postForm(`${stripSlash(args.issuer)}/oauth/token`, {
        grant_type: "refresh_token",
        refresh_token: args.refreshToken,
        client_id: args.clientId
    }, args.fetchImpl ?? fetch);
}
export async function fetchUserinfo(args) {
    const res = await (args.fetchImpl ?? fetch)(`${stripSlash(args.issuer)}/oauth/userinfo`, {
        headers: { authorization: `Bearer ${args.accessToken}` }
    });
    if (!res.ok) {
        throw new ByoaOauthError(`userinfo endpoint returned ${res.status}`);
    }
    const parsed = (await res.json());
    if (!isRecord(parsed)) {
        throw new ByoaOauthError("userinfo endpoint returned a malformed response");
    }
    const id = (typeof parsed.user_id === "string" && parsed.user_id) ||
        (typeof parsed.sub === "string" && parsed.sub) ||
        "";
    if (!id) {
        throw new ByoaOauthError("userinfo response has no user id (sub/user_id)");
    }
    const name = (typeof parsed.name === "string" && parsed.name.trim()) ||
        [parsed.given_name, parsed.family_name]
            .filter((part) => typeof part === "string" && part.trim().length > 0)
            .join(" ") ||
        undefined;
    const email = typeof parsed.email === "string" && parsed.email.trim() ? parsed.email : undefined;
    return { id, ...(name ? { name } : {}), ...(email ? { email } : {}) };
}
export function buildAuthorizeUrl(args) {
    const query = new URLSearchParams({
        response_type: "code",
        client_id: args.clientId,
        redirect_uri: args.redirectUri,
        scope: OAUTH_SCOPES,
        state: args.state,
        code_challenge: args.challenge,
        code_challenge_method: "S256"
    });
    return `${stripSlash(args.issuer)}/oauth/authorize?${query.toString()}`;
}
export async function openBrowser(url, options = {}) {
    const platform = options.platform ?? process.platform;
    const env = options.env ?? process.env;
    if (!browserSessionAvailable(platform, env)) {
        return false;
    }
    try {
        const invocation = browserInvocation(url, platform);
        const lookup = platform === "win32" ? "where" : "which";
        const lookupResult = spawnSync(lookup, [invocation.command], {
            encoding: "utf8",
            env,
            stdio: ["ignore", "pipe", "ignore"]
        });
        const resolvedCommand = lookupResult.stdout
            ?.split(/\r?\n/)
            .map((entry) => entry.trim())
            .find((entry) => entry.length > 0);
        if (lookupResult.status !== 0 || !resolvedCommand) {
            return false;
        }
        return await new Promise((resolve) => {
            const child = spawn(resolvedCommand, invocation.args, {
                stdio: "ignore",
                detached: true,
                env,
                windowsHide: true
            });
            let settled = false;
            const finish = (opened) => {
                if (settled)
                    return;
                settled = true;
                clearTimeout(confirmTimer);
                child.unref();
                resolve(opened);
            };
            const confirmTimer = setTimeout(() => finish(true), options.confirmationMs ?? BROWSER_OPEN_CONFIRMATION_MS);
            confirmTimer.unref();
            child.once("error", () => finish(false));
            child.once("exit", (code) => finish(code === 0));
        });
    }
    catch {
        return false;
    }
}
export function browserSessionAvailable(platform = process.platform, env = process.env) {
    if (platform !== "linux")
        return true;
    return [env.DISPLAY, env.WAYLAND_DISPLAY, env.BROWSER].some((value) => typeof value === "string" && value.trim().length > 0);
}
export function oauthLoopbackPort(authorizeUrl) {
    try {
        const redirectUri = new URL(authorizeUrl).searchParams.get("redirect_uri");
        if (!redirectUri)
            return undefined;
        const callback = new URL(redirectUri);
        if (callback.protocol !== "http:" ||
            callback.hostname !== "127.0.0.1" ||
            callback.pathname !== "/callback") {
            return undefined;
        }
        const port = Number(callback.port);
        return Number.isSafeInteger(port) && port > 0 && port <= 65_535
            ? port
            : undefined;
    }
    catch {
        return undefined;
    }
}
export function manualBrowserInstructions(authorizeUrl) {
    const loopbackPort = oauthLoopbackPort(authorizeUrl);
    return [
        "open this URL in a browser on the Runner host to continue:",
        authorizeUrl,
        ...(loopbackPort === undefined
            ? []
            : [
                "the OAuth callback is local to the Runner host; for a remote host, first create an SSH tunnel from your browser machine:",
                `ssh -N -L 127.0.0.1:${loopbackPort}:127.0.0.1:${loopbackPort} <user>@<runner-host>`
            ])
    ].join("\n");
}
export function browserInvocation(url, platform = process.platform) {
    if (platform === "darwin")
        return { command: "open", args: [url] };
    if (platform === "win32") {
        // Avoid cmd.exe `start`: OAuth URLs routinely contain `&`, which cmd
        // treats as a command separator even when the caller intended one argv.
        return {
            command: "rundll32.exe",
            args: ["url.dll,FileProtocolHandler", url]
        };
    }
    return { command: "xdg-open", args: [url] };
}
function startCallbackServer(state, timeoutMs) {
    return new Promise((resolveStart, rejectStart) => {
        let settle = null;
        let settleErr = null;
        const result = new Promise((resolve, reject) => {
            settle = resolve;
            settleErr = reject;
        });
        const server = createServer((req, res) => {
            const url = new URL(req.url ?? "/", "http://127.0.0.1");
            if (url.pathname !== "/callback") {
                res.writeHead(404).end("not found");
                return;
            }
            const err = url.searchParams.get("error");
            const code = url.searchParams.get("code");
            const gotState = url.searchParams.get("state");
            const respond = (status, body) => {
                res.writeHead(status, { "content-type": "text/html; charset=utf-8" }).end(body);
            };
            if (err) {
                respond(200, "<h3>Login failed - you can close this window.</h3>");
                settleErr?.(new ByoaOauthError(`authorization was denied: ${err}`));
                return;
            }
            if (!code || gotState !== state) {
                respond(400, "<h3>Invalid callback - you can close this window.</h3>");
                settleErr?.(new ByoaOauthError("callback missing code or state mismatch"));
                return;
            }
            respond(200, "<h3>Logged in to ilands - you can close this window.</h3>");
            settle?.({ code });
        });
        const timer = setTimeout(() => {
            settleErr?.(new ByoaOauthError(`login timed out after ${Math.round(timeoutMs / 1000)}s`));
        }, timeoutMs);
        timer.unref();
        server.on("error", rejectStart);
        server.listen(0, "127.0.0.1", () => {
            const addr = server.address();
            resolveStart({
                server,
                redirectUri: `http://127.0.0.1:${addr.port}/callback`,
                result
            });
        });
    });
}
export async function runLoginFlow(opts) {
    const { verifier, challenge } = generatePkce();
    const state = base64url(randomBytes(16));
    const { server, redirectUri, result } = await startCallbackServer(state, opts.timeoutMs ?? DEFAULT_LOGIN_TIMEOUT_MS);
    try {
        const authorizeUrl = buildAuthorizeUrl({
            issuer: opts.issuer,
            clientId: opts.clientId,
            redirectUri,
            challenge,
            state
        });
        if (opts.onAuthorizeUrl) {
            await opts.onAuthorizeUrl(authorizeUrl);
        }
        else if (!(await openBrowser(authorizeUrl))) {
            process.stderr.write(`${manualBrowserInstructions(authorizeUrl)}\n`);
        }
        const { code } = await result;
        const tokens = await exchangeCode({
            issuer: opts.issuer,
            clientId: opts.clientId,
            code,
            redirectUri,
            verifier,
            fetchImpl: opts.fetchImpl
        });
        const user = await fetchUserinfo({
            issuer: opts.issuer,
            accessToken: tokens.access_token,
            fetchImpl: opts.fetchImpl
        });
        return {
            version: 1,
            issuer: stripSlash(opts.issuer),
            clientId: opts.clientId,
            accessToken: tokens.access_token,
            ...(tokens.refresh_token ? { refreshToken: tokens.refresh_token } : {}),
            expiresAt: Math.floor(Date.now() / 1000) + (tokens.expires_in ?? DEFAULT_EXPIRES_IN_S),
            user,
            ...(opts.gatewayUrl ? { gatewayUrl: stripSlash(opts.gatewayUrl) } : {})
        };
    }
    finally {
        server.close();
    }
}
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
//# sourceMappingURL=oauth.js.map