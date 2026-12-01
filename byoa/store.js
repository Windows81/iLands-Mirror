import { execFileSync } from "node:child_process";
import { AsyncLocalStorage } from "node:async_hooks";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { isAgentHarnessKind } from "../types.js";
const KEYCHAIN_SERVICE = "ai.ilands.cli";
const KEYCHAIN_ACCOUNT = "byoa";
const CREDENTIALS_BASENAME = "credentials";
export function ilandsConfigDir(env = process.env) {
    const override = env.ILANDS_CONFIG_DIR?.trim();
    if (override) {
        return override;
    }
    if (process.platform === "win32") {
        const appData = env.APPDATA?.trim();
        if (appData) {
            return join(appData, "ilands");
        }
    }
    return join(env.HOME?.trim() || homedir(), ".ilands");
}
export function credentialsFilePath(env = process.env) {
    return join(ilandsConfigDir(env), CREDENTIALS_BASENAME);
}
// Full-credential fallback used only when the OS secret store cannot persist
// the entry. Lives in the runner-private home (NOT the sandbox-shared
// ~/.ilands config dir: design docs require that dir to carry only the
// access-only mirror, never a refresh token), and under a distinct name so
// the per-heartbeat mirror sync can never strip its refresh token.
const FALLBACK_BASENAME = "credentials-fallback";
function runnerPrivateHome(env) {
    const explicit = env.ILANDS_RUNNER_HOME?.trim();
    return explicit && explicit.length > 0 ? explicit : join(homedir(), ".ilands-runner");
}
export function credentialsFallbackFilePath(env = process.env) {
    return join(runnerPrivateHome(env), FALLBACK_BASENAME);
}
/** One-line JSON forensic event on stderr. The keychain helpers below used to
 *  fail silently, which made a disappeared entry undiagnosable (2026-08-18:
 *  runner went zombie for hours before anyone could tell what deleted it). */
/** Whitelisted, non-sensitive fields from an execFileSync error. NEVER log the
 *  error message: Node embeds the full command line in it, and the keychain
 *  write carries the complete credential JSON as an argv (`-w <json>`), so a
 *  raw message would leak access+refresh tokens into the daemon log. */
function sanitizedExecErrorDetail(error) {
    if (error === null || typeof error !== "object") {
        return { kind: typeof error };
    }
    const raw = error;
    const detail = {};
    if (typeof raw.code === "string" || typeof raw.code === "number")
        detail.code = raw.code;
    if (typeof raw.status === "number")
        detail.status = raw.status;
    if (typeof raw.signal === "string")
        detail.signal = raw.signal;
    if (typeof raw.killed === "boolean")
        detail.killed = raw.killed;
    return detail;
}
const loggedOnceEvents = new Set();
const storeEventReporter = new AsyncLocalStorage();
/** Change presentation only within an explicit human command; daemon JSON stays intact. */
export function withCredentialStoreReporter(report, run) {
    return storeEventReporter.run(report, run);
}
function logStoreEventOnce(event, detail = {}) {
    if (loggedOnceEvents.has(event)) {
        return;
    }
    loggedOnceEvents.add(event);
    logStoreEvent(event, detail);
}
function logStoreEvent(event, detail = {}) {
    try {
        const report = storeEventReporter.getStore();
        if (report) {
            report(event);
            return;
        }
        process.stderr.write(`${JSON.stringify({
            component: "byoa-store",
            event,
            argv: process.argv.slice(2, 4).join(" "),
            timestamp: new Date().toISOString(),
            ...detail
        })}\n`);
    }
    catch {
        // logging must never break credential flows
    }
}
function hasBinary(name) {
    try {
        execFileSync(process.platform === "win32" ? "where" : "which", [name], {
            stdio: "ignore"
        });
        return true;
    }
    catch {
        return false;
    }
}
function backend(env) {
    if (env.ILANDS_CRED_STORE?.trim() === "file") {
        return "file";
    }
    if (process.platform === "darwin") {
        return "keychain";
    }
    if (process.platform === "linux" && hasBinary("secret-tool")) {
        return "secret-tool";
    }
    if (process.platform === "win32") {
        return "dpapi";
    }
    return "file";
}
function parseCredentials(raw) {
    try {
        const parsed = JSON.parse(raw);
        if (!isRecord(parsed)) {
            return null;
        }
        if (parsed.version !== 1 ||
            typeof parsed.issuer !== "string" ||
            typeof parsed.client_id !== "string" ||
            typeof parsed.access_token !== "string" ||
            typeof parsed.expires_at !== "number" ||
            (parsed.auth_mode !== undefined &&
                parsed.auth_mode !== "oauth" &&
                parsed.auth_mode !== "device") ||
            !isRecord(parsed.user)) {
            return null;
        }
        const stored = parsed;
        if (typeof stored.user.id !== "string" || stored.user.id.length === 0) {
            return null;
        }
        return {
            version: 1,
            ...(stored.auth_mode ? { authMode: stored.auth_mode } : {}),
            issuer: stored.issuer,
            clientId: stored.client_id,
            accessToken: stored.access_token,
            ...(typeof stored.refresh_token === "string" ? { refreshToken: stored.refresh_token } : {}),
            expiresAt: stored.expires_at,
            user: stored.user,
            ...(typeof stored.gateway_url === "string" ? { gatewayUrl: stored.gateway_url } : {}),
            ...(typeof stored.authorization_id === "string"
                ? { authorizationId: stored.authorization_id }
                : {}),
            ...(typeof stored.runner_id === "string" ? { runnerId: stored.runner_id } : {}),
            ...(typeof stored.agent_id === "string" ? { agentId: stored.agent_id } : {}),
            ...(isAgentHarnessKind(stored.harness)
                ? { harness: stored.harness }
                : {})
        };
    }
    catch {
        return null;
    }
}
function toStoredCredentials(creds) {
    return {
        version: 1,
        ...(creds.authMode ? { auth_mode: creds.authMode } : {}),
        issuer: creds.issuer,
        client_id: creds.clientId,
        access_token: creds.accessToken,
        ...(creds.refreshToken ? { refresh_token: creds.refreshToken } : {}),
        expires_at: creds.expiresAt,
        user: creds.user,
        ...(creds.gatewayUrl ? { gateway_url: creds.gatewayUrl } : {}),
        ...(creds.authorizationId ? { authorization_id: creds.authorizationId } : {}),
        ...(creds.runnerId ? { runner_id: creds.runnerId } : {}),
        ...(creds.agentId ? { agent_id: creds.agentId } : {}),
        ...(creds.harness ? { harness: creds.harness } : {})
    };
}
function fileLoad(env) {
    const path = credentialsFilePath(env);
    if (!existsSync(path)) {
        return null;
    }
    try {
        return parseCredentials(readFileSync(path, "utf8"));
    }
    catch {
        return null;
    }
}
function writeCredentialsFile(path, creds) {
    const dir = dirname(path);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    try {
        chmodSync(dir, 0o700);
    }
    catch {
        // best-effort on filesystems that ignore chmod
    }
    writeFileSync(path, `${JSON.stringify(toStoredCredentials(creds), null, 2)}\n`, { mode: 0o600 });
    try {
        chmodSync(path, 0o600);
    }
    catch {
        // best-effort on filesystems that ignore chmod
    }
}
function fileSave(env, creds) {
    writeCredentialsFile(credentialsFilePath(env), creds);
}
function fallbackLoad(env) {
    const path = credentialsFallbackFilePath(env);
    if (!existsSync(path)) {
        return null;
    }
    try {
        return parseCredentials(readFileSync(path, "utf8"));
    }
    catch {
        return null;
    }
}
function fallbackSave(env, creds) {
    writeCredentialsFile(credentialsFallbackFilePath(env), creds);
}
function fallbackClear(env) {
    try {
        rmSync(credentialsFallbackFilePath(env), { force: true });
    }
    catch {
        // best-effort
    }
}
function accessOnlyCredentials(creds) {
    return {
        version: 1,
        ...(creds.authMode ? { authMode: creds.authMode } : {}),
        issuer: creds.issuer,
        clientId: creds.clientId,
        accessToken: creds.accessToken,
        expiresAt: creds.expiresAt,
        user: creds.user,
        ...(creds.gatewayUrl ? { gatewayUrl: creds.gatewayUrl } : {}),
        ...(creds.authorizationId ? { authorizationId: creds.authorizationId } : {}),
        ...(creds.runnerId ? { runnerId: creds.runnerId } : {}),
        ...(creds.agentId ? { agentId: creds.agentId } : {}),
        ...(creds.harness ? { harness: creds.harness } : {})
    };
}
export function saveAgentAccessCredentialsMirror(creds, env = process.env) {
    fileSave(env, accessOnlyCredentials(creds));
}
export function syncAgentAccessCredentials(creds, env = process.env) {
    if (backend(env) === "file") {
        return;
    }
    saveAgentAccessCredentialsMirror(creds, env);
}
function fileClear(env) {
    try {
        rmSync(credentialsFilePath(env), { force: true });
    }
    catch {
        // best-effort
    }
}
function keychainLoad() {
    try {
        const out = execFileSync("security", ["find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", KEYCHAIN_ACCOUNT, "-w"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5_000 });
        return parseCredentials(out.trim());
    }
    catch {
        return null;
    }
}
function keychainSave(creds) {
    try {
        execFileSync("security", [
            "add-generic-password",
            "-U",
            "-s",
            KEYCHAIN_SERVICE,
            "-a",
            KEYCHAIN_ACCOUNT,
            "-w",
            JSON.stringify(toStoredCredentials(creds))
        ], { stdio: "ignore", timeout: 5_000 });
        return true;
    }
    catch (error) {
        logStoreEvent("keychain_save_failed", sanitizedExecErrorDetail(error));
        return false;
    }
}
function keychainClear() {
    try {
        execFileSync("security", ["delete-generic-password", "-s", KEYCHAIN_SERVICE, "-a", KEYCHAIN_ACCOUNT], {
            stdio: "ignore",
            timeout: 5_000
        });
    }
    catch {
        // not present
    }
}
function secretToolLoad() {
    try {
        const out = execFileSync("secret-tool", ["lookup", "service", KEYCHAIN_SERVICE, "account", KEYCHAIN_ACCOUNT], {
            encoding: "utf8",
            stdio: ["ignore", "pipe", "ignore"]
        });
        return parseCredentials(out.trim());
    }
    catch {
        return null;
    }
}
function secretToolSave(creds) {
    try {
        execFileSync("secret-tool", ["store", "--label", "ilands CLI", "service", KEYCHAIN_SERVICE, "account", KEYCHAIN_ACCOUNT], { input: JSON.stringify(toStoredCredentials(creds)), stdio: ["pipe", "ignore", "ignore"], timeout: 5_000 });
        return true;
    }
    catch (error) {
        logStoreEvent("secret_tool_save_failed", sanitizedExecErrorDetail(error));
        return false;
    }
}
function secretToolClear() {
    try {
        execFileSync("secret-tool", ["clear", "service", KEYCHAIN_SERVICE, "account", KEYCHAIN_ACCOUNT], {
            stdio: "ignore"
        });
    }
    catch {
        // not present
    }
}
// Windows credential-at-rest protection. The stable Rust Host calls native
// DPAPI(CurrentUser) and applies an owner-only, non-inherited DACL. Plaintext
// crosses only stdin/stdout; it never appears in argv, logs or Host status.
// The encrypted file path and DPAPI blob format are unchanged from the former
// PowerShell ProtectedData bridge, so upgrades do not require reauthorization.
const DPAPI_BASENAME = "credentials-dpapi";
export function dpapiCredentialsFilePath(env = process.env) {
    return join(runnerPrivateHome(env), DPAPI_BASENAME);
}
function windowsHostExecutable(env) {
    const override = env.ILANDS_RUNNER_HOST_EXECUTABLE?.trim();
    if (override)
        return override;
    const userHome = env.USERPROFILE?.trim() || homedir();
    const localAppData = env.LOCALAPPDATA?.trim() || join(userHome, "AppData", "Local");
    return join(localAppData, "ilands-runner", "bin", "ilands-runner.exe");
}
function windowsHostEnvironment(env) {
    // Callers such as the service installer and Windows smoke tests may provide
    // an explicit Runner home without mutating this Node process. The native
    // Host must resolve the same CurrentUser credential path as the caller.
    return { ...process.env, ...env };
}
function dpapiSave(creds, env) {
    const path = dpapiCredentialsFilePath(env);
    try {
        execFileSync(windowsHostExecutable(env), ["__host", "credential", "protect"], {
            input: JSON.stringify(toStoredCredentials(creds)),
            env: windowsHostEnvironment(env),
            stdio: ["pipe", "ignore", "ignore"],
            timeout: 15_000,
            windowsHide: true
        });
        const fileStat = statSync(path);
        if (!fileStat.isFile() || fileStat.size === 0) {
            throw new Error("Windows Host did not persist a protected credential file");
        }
        dpapiCache = {
            path,
            mtimeMs: fileStat.mtimeMs,
            size: fileStat.size,
            credentials: creds
        };
        return true;
    }
    catch (error) {
        logStoreEvent("dpapi_save_failed", sanitizedExecErrorDetail(error));
        return false;
    }
}
// Each DPAPI unprotect crosses a fresh native Host process. loadCredentials
// sits on every API call, heartbeat entry and websocket reconnect, so the
// result is memoized against encrypted-file identity (mtime + size).
let dpapiCache;
function dpapiLoad(env) {
    const path = dpapiCredentialsFilePath(env);
    let fileStat;
    try {
        fileStat = statSync(path);
    }
    catch {
        dpapiCache = undefined;
        return null;
    }
    if (dpapiCache &&
        dpapiCache.path === path &&
        dpapiCache.mtimeMs === fileStat.mtimeMs &&
        dpapiCache.size === fileStat.size) {
        return dpapiCache.credentials;
    }
    const credentials = dpapiDecryptFile(env);
    if (credentials) {
        dpapiCache = { path, mtimeMs: fileStat.mtimeMs, size: fileStat.size, credentials };
    }
    else {
        // A failed decrypt may be transient (Host timeout); never cache it.
        dpapiCache = undefined;
    }
    return credentials;
}
function dpapiDecryptFile(env) {
    try {
        const out = execFileSync(windowsHostExecutable(env), ["__host", "credential", "unprotect"], {
            encoding: "utf8",
            env: windowsHostEnvironment(env),
            stdio: ["ignore", "pipe", "ignore"],
            timeout: 15_000,
            windowsHide: true
        });
        return parseCredentials(out);
    }
    catch (error) {
        logStoreEvent("dpapi_load_failed", sanitizedExecErrorDetail(error));
        return null;
    }
}
function dpapiClear(env) {
    dpapiCache = undefined;
    try {
        const path = dpapiCredentialsFilePath(env);
        rmSync(path, { force: true });
        if (existsSync(path)) {
            throw new Error("protected credential file still exists after deletion");
        }
    }
    catch (error) {
        logStoreEvent("dpapi_clear_failed", sanitizedExecErrorDetail(error));
        throw new Error("Could not clear iLands credentials from Windows DPAPI storage");
    }
}
export function loadCredentials(env = process.env) {
    const activeBackend = backend(env);
    if (activeBackend === "file") {
        return fileLoad(env);
    }
    const fromSecretStore = activeBackend === "keychain"
        ? keychainLoad()
        : activeBackend === "dpapi"
            ? dpapiLoad(env)
            : secretToolLoad();
    // DPAPI is the complete Windows credential contract. Never consult a
    // plaintext full-refresh-token fallback if decrypting the CurrentUser blob
    // fails; require recovery/re-authentication instead of silently weakening
    // protection at rest.
    const fallback = activeBackend === "dpapi" ? null : fallbackLoad(env);
    // Freshness reconciliation: a readable-but-unwritable secret store leaves a
    // stale entry behind while refreshes land in the fallback (and vice versa a
    // stale fallback must never shadow a healthy secret store). Prefer whichever
    // copy expires later; ties go to the secret store.
    if (fromSecretStore && fallback) {
        return fallback.expiresAt > fromSecretStore.expiresAt ? fallback : fromSecretStore;
    }
    if (fromSecretStore) {
        return fromSecretStore;
    }
    if (fallback) {
        logStoreEventOnce("secret_store_missing_fallback_used", { backend: activeBackend });
        return fallback;
    }
    return fileLoad(env);
}
function persistViaSecretStore(save, creds, env) {
    if (save(creds)) {
        fallbackClear(env);
        saveAgentAccessCredentialsMirror(creds, env);
        return;
    }
    // Secret-store write failed (the save fn already logged the reason). The old
    // behaviour left only an access-only mirror behind, so the refresh token was
    // silently lost and the runner died for good at the next access-token
    // expiry. Persist the FULL credential to the private fallback file instead
    // and keep going.
    fallbackSave(env, creds);
    saveAgentAccessCredentialsMirror(creds, env);
}
export function saveCredentials(creds, env = process.env) {
    switch (backend(env)) {
        case "keychain":
            persistViaSecretStore(keychainSave, creds, env);
            return;
        case "secret-tool":
            persistViaSecretStore(secretToolSave, creds, env);
            return;
        case "dpapi":
            if (!dpapiSave(creds, env)) {
                fallbackClear(env);
                throw new Error("Could not protect iLands credentials with Windows DPAPI; credentials were not persisted");
            }
            fallbackClear(env);
            saveAgentAccessCredentialsMirror(creds, env);
            return;
        case "file":
            fileSave(env, creds);
            return;
    }
}
export function clearCredentials(env = process.env) {
    logStoreEvent("credentials_cleared");
    if (process.platform === "darwin") {
        keychainClear();
    }
    if (process.platform === "linux" && hasBinary("secret-tool")) {
        secretToolClear();
    }
    if (process.platform === "win32") {
        try {
            dpapiClear(env);
        }
        finally {
            fallbackClear(env);
            fileClear(env);
        }
        return;
    }
    fallbackClear(env);
    fileClear(env);
}
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
//# sourceMappingURL=store.js.map