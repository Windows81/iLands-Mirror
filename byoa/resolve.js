import { refreshAccessToken } from "./oauth.js";
import { resolveRunnerHome } from "../runner-home.js";
import { loadCredentials, saveCredentials } from "./store.js";
import { createDeviceRefreshProof, loadDeviceIdentity } from "./device-identity.js";
import { clearDeviceRefreshAttempt, loadOrCreateDeviceRefreshAttempt } from "./refresh-attempt.js";
// 新装 Runner 必须连接真实用户环境。命名上 staging-edge 才是 live；
// test-edge 仅供内部验证，不能作为公开发布包的默认值。
export const DEFAULT_BYOA_GATEWAY_URL = "https://staging-edge.ilands.ai";
export const DEFAULT_OAUTH_ISSUER = "https://clerk.ilands.ai";
export const DEFAULT_OAUTH_CLIENT_ID = "fIQZIN6q7FhwiF4z";
const REFRESH_SKEW_SECONDS = 30;
/** Terminal credential state: the stored credential can no longer be
 *  refreshed automatically and a human must re-authorize. Deliberately a
 *  distinct type so the daemon can stop blind retrying and surface a
 *  precise remedy instead of the old misleading "run auth refresh" text
 *  (auth refresh fails identically in this state). */
export class CredentialReauthRequiredError extends Error {
    reauthRequired = true;
    reason;
    constructor(reason, message) {
        super(message);
        this.name = "CredentialReauthRequiredError";
        this.reason = reason;
    }
}
export class RunnerDeviceAuthRefreshError extends Error {
    status;
    body;
    code;
    constructor(status, body) {
        const code = runnerErrorCode(body);
        super(`Runner Device Auth refresh failed with HTTP ${status}${code ? ` (${code})` : ""}`);
        this.name = "RunnerDeviceAuthRefreshError";
        this.status = status;
        this.body = body;
        this.code = code;
    }
}
function stripSlash(url) {
    return url.replace(/\/+$/, "");
}
function nowEpochSeconds() {
    return Math.floor(Date.now() / 1000);
}
export function byoaGatewayUrlFor(creds, env = process.env) {
    const fromEnv = env.ILANDS_GATEWAY_URL?.trim();
    return stripSlash(fromEnv || creds?.gatewayUrl || DEFAULT_BYOA_GATEWAY_URL);
}
// Single-flight per authorization: concurrent refreshes race the server-side
// refresh-token rotation — the loser persists a stale token and the next
// refresh 401s. Keyed by authorizationId so distinct credentials never share
// a promise (a global would alias different agents/config dirs).
const inflightDeviceRefresh = new Map();
export async function loadFreshCredentials(env = process.env, fetchImpl = fetch, options) {
    const creds = loadCredentials(env);
    if (!creds) {
        return null;
    }
    const refreshWindow = options?.refreshWithinSeconds ?? REFRESH_SKEW_SECONDS;
    if (creds.expiresAt - nowEpochSeconds() > refreshWindow) {
        return creds;
    }
    if (!creds.refreshToken) {
        // No refresh token in the loaded entry. For device credentials this means
        // only the access-only mirror was readable — either the secret store lost
        // the full entry, or it is temporarily unreadable (locked keychain,
        // headless session). The daemon keeps retrying on a slow cadence, so a
        // temporarily locked store self-heals; a truly lost entry needs re-auth.
        throw new CredentialReauthRequiredError(creds.authMode === "device"
            ? "refresh_credential_missing_or_inaccessible"
            : "credentials_missing_or_inaccessible", creds.authMode === "device"
            ? "runner device credential has no refresh token (secret store entry missing or unreadable). If the macOS keychain is locked, unlock it and the runner recovers on its own; otherwise run `ilands-runner auth reauthorize --harness <selected-harness>` to re-authorize this Agent"
            : "byoa access token expired and no refresh token is stored; run `ilands-runner login` to sign in again");
    }
    if (creds.authMode === "device") {
        const key = creds.authorizationId ?? `${creds.issuer}:${creds.user.id}`;
        const existing = inflightDeviceRefresh.get(key);
        if (existing) {
            return existing;
        }
        const refresh = refreshDeviceAccessToken(creds, env, fetchImpl).finally(() => {
            inflightDeviceRefresh.delete(key);
        });
        inflightDeviceRefresh.set(key, refresh);
        return refresh;
    }
    const refreshed = await refreshAccessToken({
        issuer: creds.issuer,
        clientId: creds.clientId,
        refreshToken: creds.refreshToken,
        fetchImpl
    });
    const next = {
        ...creds,
        accessToken: refreshed.access_token,
        ...(refreshed.refresh_token ? { refreshToken: refreshed.refresh_token } : {}),
        expiresAt: nowEpochSeconds() + (refreshed.expires_in ?? 3600)
    };
    saveCredentials(next, env);
    return next;
}
async function refreshDeviceAccessToken(creds, env, fetchImpl) {
    if (!creds.authorizationId ||
        !creds.gatewayUrl ||
        !creds.refreshToken ||
        !creds.runnerId) {
        throw new Error("Device credential is missing refresh metadata");
    }
    const runnerHome = resolveRunnerHome(env);
    const identity = await loadDeviceIdentity(runnerHome);
    if (!identity || identity.runnerId !== creds.runnerId) {
        throw new CredentialReauthRequiredError("credentials_missing_or_inaccessible", "runner device identity is missing or does not match this Authorization; run `ilands-runner auth reauthorize --harness <selected-harness>` to re-authorize this Agent");
    }
    const attempt = await loadOrCreateDeviceRefreshAttempt({
        runnerHome,
        authorizationId: creds.authorizationId,
        runnerId: creds.runnerId,
        refreshToken: creds.refreshToken
    });
    const proof = createDeviceRefreshProof(identity, creds.authorizationId, attempt.requestId, creds.refreshToken);
    const response = await fetchImpl(`${stripSlash(creds.gatewayUrl)}/byoa/runner/authorizations/${creds.authorizationId}/refresh`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ refreshToken: creds.refreshToken, ...proof })
    });
    const body = (await response.json());
    if (!response.ok) {
        throw new RunnerDeviceAuthRefreshError(response.status, body);
    }
    if (!isRecord(body))
        throw new Error("Runner Device Auth refresh response was invalid");
    const accessToken = requiredString(body.accessToken, "accessToken");
    const refreshToken = requiredString(body.refreshToken, "refreshToken");
    const expiresIn = body.expiresIn;
    if (typeof expiresIn !== "number" || !Number.isSafeInteger(expiresIn) || expiresIn <= 0) {
        throw new Error("Runner Device Auth refresh response.expiresIn was invalid");
    }
    const next = {
        ...creds,
        accessToken,
        refreshToken,
        expiresAt: nowEpochSeconds() + expiresIn,
        ...(typeof body.agentId === "string" ? { agentId: body.agentId } : {})
    };
    saveCredentials(next, env);
    await clearDeviceRefreshAttempt(runnerHome, attempt.requestId);
    return next;
}
function runnerErrorCode(value) {
    if (!isRecord(value) || !isRecord(value.error))
        return undefined;
    return typeof value.error.code === "string" ? value.error.code : undefined;
}
export function byoaToolEnv(inheritedEnv = process.env) {
    const keys = [
        "ILANDS_CONFIG_DIR",
        "ILANDS_CRED_STORE",
        "ILANDS_GATEWAY_URL",
        "ILANDS_OAUTH_ISSUER",
        "ILANDS_OAUTH_CLIENT_ID",
        "ILANDS_BYOA_CALLBACK_BASE_URL"
    ];
    const env = {};
    for (const key of keys) {
        const value = inheritedEnv[key];
        if (typeof value === "string" && value.trim().length > 0) {
            env[key] = value;
        }
    }
    return env;
}
function requiredString(value, label) {
    if (typeof value !== "string" || value.length === 0) {
        throw new Error(`Runner Device Auth refresh response.${label} was invalid`);
    }
    return value;
}
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
//# sourceMappingURL=resolve.js.map