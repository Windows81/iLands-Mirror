import { hostname, platform } from "node:os";
import { readFile, rm, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { postJson, RunnerHttpError } from "../http.js";
import { assertPassportHarness, loadPendingPassport, passportHash, pendingPassportPath, savePendingPassport } from "../passport.js";
import { ensurePrivateDirectory, writePrivateFileAtomic } from "../private-files.js";
import { resolveRunnerHome } from "../config.js";
import { createDeviceProof, createDeviceRefreshProof, loadDeviceIdentity, loadOrCreateDeviceIdentity, publicDeviceJwk } from "./device-identity.js";
import { saveCredentials, syncAgentAccessCredentials } from "./store.js";
import { isAgentHarnessKind } from "../types.js";
import { clearDeviceRefreshAttempt, loadOrCreateDeviceRefreshAttempt } from "./refresh-attempt.js";
const DEVICE_ISSUER = "ilands-runner-device-auth";
const DEVICE_CLIENT_ID = "ilands-runner";
const DEFAULT_POLL_INTERVAL_SECONDS = 5;
const DEFAULT_POLL_TIMEOUT_SECONDS = 30 * 60;
const DEFAULT_WINDOWS_HANDOFF_POLL_TIMEOUT_SECONDS = 2 * 60 * 60;
export async function activatePassport(input) {
    assertPassportHarness(input.passport, input.harness);
    const identity = await loadOrCreateDeviceIdentity();
    const hash = passportHash(input.passport);
    const activation = parseActivationWire(await postDeviceJson(`${input.gatewayUrl}/byoa/runner/device-authorizations`, {
        purpose: "create_from_passport",
        runnerId: identity.runnerId,
        devicePublicKey: publicDeviceJwk(identity),
        deviceName: hostname(),
        platform: platform(),
        harness: input.harness,
        passportPreview: input.passport.preview,
        passportHash: hash
    }, undefined, input.fetchImpl));
    const passportPath = await savePendingPassport(activation.activationId, input.passport);
    const pending = {
        version: 1,
        purpose: "create_from_passport",
        activationId: activation.activationId,
        deviceCode: activation.deviceCode,
        userCode: activation.userCode,
        verificationUrl: activation.verificationUrl,
        verificationUrlComplete: activation.verificationUrlComplete,
        expiresAt: new Date(Date.now() + activation.expiresIn * 1000).toISOString(),
        intervalSeconds: Math.max(activation.interval, DEFAULT_POLL_INTERVAL_SECONDS),
        harness: input.harness,
        passportPath,
        gatewayUrl: input.gatewayUrl
    };
    await savePendingActivation(pending);
    input.onActivationCreated?.(pending);
    input.onAuthorizationRequired?.(pending);
    return completePendingActivation(pending, {
        timeoutSeconds: input.timeoutSeconds,
        fetchImpl: input.fetchImpl,
        sleep: input.sleep
    });
}
export async function activateWindowsHandoff(input) {
    if ((input.runtimePlatform ?? process.platform) !== "win32") {
        throw new Error("Windows handoff claim requires native Windows");
    }
    const { handoffRef } = parseWindowsHandoffToken(input.handoffToken);
    const existingActivationId = await loadWindowsHandoffActivationId(handoffRef);
    if (existingActivationId) {
        let pending;
        try {
            // Only the missing activation file can invalidate this pointer. Component,
            // login and plugin ENOENT errors must preserve the original claim.
            pending = await loadPendingActivation(existingActivationId);
        }
        catch (error) {
            if (!isNodeError(error) || error.code !== "ENOENT")
                throw error;
        }
        if (pending) {
            assertPendingWindowsHandoff(pending, handoffRef);
            if (pending.gatewayUrl !== input.gatewayUrl)
                throw new Error("Pending handoff gateway does not match");
            return continueWindowsHandoff(pending, input);
        }
        // Retain the index until the idempotent server claim is durable again.
    }
    const identity = existingActivationId
        ? await requirePendingDeviceIdentity()
        : await loadOrCreateDeviceIdentity();
    const claim = requireRecord(await postDeviceJson(`${input.gatewayUrl}/byoa/runner/windows-handoffs/claim`, {
        schemaVersion: 1,
        handoffToken: input.handoffToken,
        runnerId: identity.runnerId,
        devicePublicKey: publicDeviceJwk(identity),
        deviceName: hostname(),
        platform: "win32",
    }, undefined, input.fetchImpl), "Windows handoff claim response");
    if (claim.schemaVersion !== 1 ||
        claim.status !== "activation_created" ||
        claim.handoffRef !== handoffRef ||
        (claim.harness !== "claude-code" && claim.harness !== "codex")) {
        throw new Error("Windows handoff claim response is invalid");
    }
    const activation = parseActivationWire(claim);
    const pending = {
        version: 1,
        purpose: "create_from_passport",
        transport: "windows_handoff",
        handoffRef,
        activationId: activation.activationId,
        deviceCode: activation.deviceCode,
        userCode: activation.userCode,
        verificationUrl: activation.verificationUrl,
        verificationUrlComplete: activation.verificationUrlComplete,
        expiresAt: new Date(Date.now() + activation.expiresIn * 1000).toISOString(),
        intervalSeconds: Math.max(activation.interval, DEFAULT_POLL_INTERVAL_SECONDS),
        harness: claim.harness,
        gatewayUrl: input.gatewayUrl,
    };
    await savePendingActivation(pending);
    await saveWindowsHandoffActivationIndex(pending);
    return continueWindowsHandoff(pending, input, true);
}
function expiredWindowsHandoff() {
    return new Error("Windows handoff expired. Keep the existing Runner data and Passport. Check the existing Agent/authorization before requesting a new handoff from the original Agent conversation; do not reuse this expired command.");
}
async function requirePendingDeviceIdentity() {
    const identity = await loadDeviceIdentity();
    if (!identity)
        throw new Error("The pending authorization's device identity is missing. Preserve Runner data and recover the original device identity; do not create a replacement identity or Agent.");
    return identity;
}
async function expiredHandoffCredentials(pending, options) {
    if (Date.parse(pending.expiresAt) > Date.now())
        return undefined;
    const identity = await requirePendingDeviceIdentity();
    try {
        // A consumed activation may already belong to an Agent after the original
        // TTL. Query its signed authoritative token result before any preparation
        // or browser prompt; local time alone cannot discard that binding.
        const wire = parseCredentialWire(await postDeviceJson(`${pending.gatewayUrl}/byoa/runner/device-authorizations/token`, { activationId: pending.activationId, runnerId: identity.runnerId,
            deviceCode: pending.deviceCode, ...createDeviceProof(identity, pending.activationId) }, undefined, options.fetchImpl));
        const credentials = credentialsFromWire(wire, pending.gatewayUrl, identity.runnerId);
        if (!credentials.agentId)
            throw new Error("This handoff has no confirmed Agent binding after its local time window. Preserve Runner data and check the existing authorization and system clock before requesting another handoff.");
        saveCredentials(credentials);
        syncAgentAccessCredentials(credentials);
        return credentials;
    }
    catch (error) {
        // Server time wins if this computer's clock is ahead. Other failures stop
        // here without losing state or opening an unverified authorization page.
        if (isPendingAuthorization(error)) {
            // The server requires strictly increasing proof timestamps in seconds.
            // Respect the activation's polling interval before preparation/recheck or
            // completion can exchange another proof in the same second.
            await (options.sleep ?? delay)(pending.intervalSeconds * 1000);
            return undefined;
        }
        if (deviceErrorCode(error) === "expired_token")
            throw expiredWindowsHandoff();
        throw error;
    }
}
async function continueWindowsHandoff(pending, input, created = false) {
    const originalIdentity = await requirePendingDeviceIdentity();
    let approvedCredentials = await expiredHandoffCredentials(pending, input);
    await input.onHandoffClaimed?.(pending);
    const currentIdentity = await requirePendingDeviceIdentity();
    if (originalIdentity.runnerId !== currentIdentity.runnerId || publicDeviceJwk(originalIdentity) !== publicDeviceJwk(currentIdentity)) {
        throw new Error("Device identity changed during setup. Preserve the original Runner identity and pending authorization before retrying.");
    }
    approvedCredentials ??= await expiredHandoffCredentials(pending, input);
    if (created)
        input.onActivationCreated?.(pending);
    if (!approvedCredentials)
        await input.onAuthorizationRequired?.(pending);
    try {
        return await completePendingActivation(pending, { ...input, approvedCredentials });
    }
    catch (error) {
        if (deviceErrorCode(error) === "expired_token")
            throw expiredWindowsHandoff();
        throw error;
    }
}
export async function clearCompletedWindowsHandoff(activation) {
    if (activation.transport !== "windows_handoff" || !activation.handoffRef) {
        throw new Error("Pending activation is not a Windows handoff");
    }
    await clearPendingActivation(activation.activationId, {
        handoffRef: activation.handoffRef,
    });
}
export async function resumePassportActivation(input) {
    const pending = await loadPendingActivation(input.activationId);
    if (pending.transport === "windows_handoff") {
        if (process.platform !== "win32") {
            throw new Error("Windows handoff resume requires native Windows");
        }
        return continueWindowsHandoff(pending, { ...input, onHandoffClaimed: input.onPreparationRequired });
    }
    await input.onPreparationRequired?.(pending);
    input.onAuthorizationRequired?.(pending);
    try {
        return await completePendingActivation(pending, input);
    }
    catch (error) {
        if (deviceErrorCode(error) === "expired_token") {
            return reissuePendingActivation(pending, input);
        }
        throw error;
    }
}
export async function activateExistingAgent(input) {
    const identity = await loadOrCreateDeviceIdentity();
    const activation = parseActivationWire(await postDeviceJson(`${input.gatewayUrl}/byoa/runner/device-authorizations`, {
        purpose: "bind_existing",
        runnerId: identity.runnerId,
        devicePublicKey: publicDeviceJwk(identity),
        deviceName: hostname(),
        platform: platform(),
        harness: input.harness
    }, undefined, input.fetchImpl));
    const pending = {
        version: 1,
        purpose: "bind_existing",
        activationId: activation.activationId,
        deviceCode: activation.deviceCode,
        userCode: activation.userCode,
        verificationUrl: activation.verificationUrl,
        verificationUrlComplete: activation.verificationUrlComplete,
        expiresAt: new Date(Date.now() + activation.expiresIn * 1000).toISOString(),
        intervalSeconds: Math.max(activation.interval, DEFAULT_POLL_INTERVAL_SECONDS),
        harness: input.harness,
        gatewayUrl: input.gatewayUrl
    };
    await savePendingActivation(pending);
    input.onActivationCreated?.(pending);
    input.onAuthorizationRequired?.(pending);
    return completePendingActivation(pending, {
        timeoutSeconds: input.timeoutSeconds,
        fetchImpl: input.fetchImpl,
        sleep: input.sleep
    });
}
export async function refreshDeviceCredentials(credentials, fetchImpl) {
    if (credentials.authMode !== "device" ||
        !credentials.authorizationId ||
        !credentials.refreshToken ||
        !credentials.gatewayUrl ||
        !credentials.runnerId) {
        throw new Error("Device credential is missing refresh metadata");
    }
    const runnerHome = resolveRunnerHome();
    const identity = await loadDeviceIdentity(runnerHome);
    if (!identity || identity.runnerId !== credentials.runnerId) {
        throw new Error("Runner device identity is missing or does not match this Authorization; re-authorize this Agent");
    }
    const attempt = await loadOrCreateDeviceRefreshAttempt({
        runnerHome,
        authorizationId: credentials.authorizationId,
        runnerId: credentials.runnerId,
        refreshToken: credentials.refreshToken
    });
    const proof = createDeviceRefreshProof(identity, credentials.authorizationId, attempt.requestId, credentials.refreshToken);
    const wire = parseCredentialWire(await postDeviceJson(`${credentials.gatewayUrl}/byoa/runner/authorizations/${credentials.authorizationId}/refresh`, { refreshToken: credentials.refreshToken, ...proof }, undefined, fetchImpl));
    const next = credentialsFromWire(wire, credentials.gatewayUrl, credentials.runnerId);
    saveCredentials(next);
    syncAgentAccessCredentials(next);
    await clearDeviceRefreshAttempt(runnerHome, attempt.requestId);
    return next;
}
export async function issueRunnerLiveTicket(input) {
    const authorizationId = input.credentials.authorizationId;
    if (input.credentials.authMode !== "device" || !authorizationId) {
        throw new Error("Runner live ticket requires Device Auth credentials");
    }
    const value = requireRecord(await postDeviceJson(`${input.gatewayUrl}/byoa/runner/authorizations/${authorizationId}/live-ticket`, {}, input.credentials.accessToken, input.fetchImpl), "Runner live ticket response");
    return {
        ticket: requireString(value.ticket, "ticket"),
        expiresIn: requirePositiveInteger(value.expiresIn, "expiresIn")
    };
}
export async function revokeDeviceAuthorization(input) {
    const authorizationId = input.credentials.authorizationId;
    if (input.credentials.authMode !== "device" || !authorizationId)
        return;
    await postDeviceJson(`${input.gatewayUrl}/byoa/runner/authorizations/${authorizationId}/revoke`, {}, input.credentials.accessToken, input.fetchImpl);
}
async function completePendingActivation(pending, options) {
    const windowsHandoff = pending.transport === "windows_handoff";
    const passport = pending.purpose === "create_from_passport" && !windowsHandoff
        ? await loadPendingPassport(pending.activationId)
        : undefined;
    const identity = await requirePendingDeviceIdentity();
    const deadline = Date.now() +
        (options.timeoutSeconds ??
            (windowsHandoff
                ? DEFAULT_WINDOWS_HANDOFF_POLL_TIMEOUT_SECONDS
                : DEFAULT_POLL_TIMEOUT_SECONDS)) *
            1000;
    const sleep = options.sleep ?? delay;
    let retrySeconds = pending.intervalSeconds;
    let credentials = options.approvedCredentials;
    while (!credentials && Date.now() < deadline) {
        const proof = createDeviceProof(identity, pending.activationId);
        try {
            const wire = parseCredentialWire(await postDeviceJson(`${pending.gatewayUrl}/byoa/runner/device-authorizations/token`, {
                activationId: pending.activationId,
                runnerId: identity.runnerId,
                deviceCode: pending.deviceCode,
                ...proof
            }, undefined, options.fetchImpl));
            credentials = credentialsFromWire(wire, pending.gatewayUrl, identity.runnerId);
            saveCredentials(credentials);
            syncAgentAccessCredentials(credentials);
            break;
        }
        catch (error) {
            if (isPendingAuthorization(error)) {
                retrySeconds = pending.intervalSeconds;
            }
            else if (isSlowDown(error)) {
                retrySeconds = Math.min(30, retrySeconds + 5);
            }
            else if (isTransientPollingError(error)) {
                retrySeconds = Math.min(30, Math.max(pending.intervalSeconds, retrySeconds * 2));
            }
            else if (deviceErrorCode(error) === "access_denied") {
                await clearPendingActivation(pending.activationId, {
                    keepPassport: pending.purpose === "create_from_passport" && !windowsHandoff,
                    ...(pending.handoffRef ? { handoffRef: pending.handoffRef } : {}),
                });
                throw error;
            }
            else {
                throw error;
            }
            await sleep(retrySeconds * 1000);
        }
    }
    if (!credentials) {
        if (windowsHandoff) {
            throw new Error("Timed out waiting for browser approval. Rerun the same Windows bootstrap command to resume this handoff.");
        }
        throw new Error(`Timed out waiting for browser approval. Resume with \`ilands-runner passport resume --activation-id ${pending.activationId}\`.`);
    }
    options.onAuthorizationApproved?.();
    if (pending.purpose === "bind_existing") {
        if (!credentials.agentId) {
            throw new Error("Approved existing-Agent activation did not include an Agent binding");
        }
        const result = {
            activation: pending,
            credentials,
            agentId: credentials.agentId
        };
        await clearPendingActivation(pending.activationId);
        return result;
    }
    if (windowsHandoff && credentials.agentId) {
        return {
            activation: pending,
            credentials,
            agentId: credentials.agentId,
        };
    }
    if (!windowsHandoff && !passport)
        throw new Error("Pending Passport is missing");
    const uploaded = parsePassportUploadWire(await postDeviceJson(windowsHandoff
        ? `${pending.gatewayUrl}/byoa/runner/device-authorizations/${pending.activationId}/windows-handoff`
        : `${pending.gatewayUrl}/byoa/runner/device-authorizations/${pending.activationId}/passport`, windowsHandoff
        ? { schemaVersion: 1, handoffRef: pending.handoffRef }
        : { passport }, credentials.accessToken, options.fetchImpl));
    const activeCredentials = credentialsFromWire(uploaded.access, pending.gatewayUrl, identity.runnerId, credentials);
    saveCredentials(activeCredentials);
    syncAgentAccessCredentials(activeCredentials);
    const result = {
        activation: pending,
        credentials: activeCredentials,
        agentId: uploaded.agentId
    };
    if (!windowsHandoff) {
        await clearPendingActivation(pending.activationId);
    }
    return result;
}
async function reissuePendingActivation(pending, options) {
    if (pending.transport === "windows_handoff") {
        throw new Error("Windows handoff expired; request a new handoff from the original Agent conversation. Do not reuse this expired command or create an unbound activation.");
    }
    if (pending.purpose === "bind_existing") {
        const result = await activateExistingAgent({
            harness: pending.harness,
            gatewayUrl: pending.gatewayUrl,
            ...options
        });
        await clearPendingActivation(pending.activationId);
        return result;
    }
    const passport = await loadPendingPassport(pending.activationId);
    const result = await activatePassport({
        passport,
        harness: pending.harness,
        gatewayUrl: pending.gatewayUrl,
        ...options
    });
    await clearPendingActivation(pending.activationId);
    return result;
}
async function clearPendingActivation(activationId, options = {}) {
    const directory = dirname(pendingActivationPath(activationId));
    if (!options.keepPassport) {
        await rm(directory, { recursive: true, force: true });
        if (options.handoffRef) {
            await rm(windowsHandoffActivationIndexPath(options.handoffRef), {
                force: true,
            });
        }
        return;
    }
    try {
        await unlink(pendingActivationPath(activationId));
    }
    catch (error) {
        if (!isNodeError(error) || error.code !== "ENOENT")
            throw error;
    }
}
function credentialsFromWire(wire, gatewayUrl, runnerId, previous) {
    const refreshToken = wire.refreshToken ?? previous?.refreshToken;
    if (!refreshToken) {
        throw new Error("Device credential response.refreshToken is missing");
    }
    return {
        version: 1,
        authMode: "device",
        issuer: DEVICE_ISSUER,
        clientId: DEVICE_CLIENT_ID,
        accessToken: wire.accessToken,
        refreshToken,
        expiresAt: Math.floor(Date.now() / 1000) + wire.expiresIn,
        user: { id: wire.userId },
        gatewayUrl,
        authorizationId: wire.authorizationId,
        ...(runnerId ? { runnerId } : {}),
        ...(wire.agentId ? { agentId: wire.agentId } : {}),
        harness: wire.harness
    };
}
async function postDeviceJson(url, body, token, fetchImpl) {
    if (!fetchImpl)
        return postJson(url, body, { token });
    const headers = { "content-type": "application/json" };
    if (token)
        headers.authorization = `Bearer ${token}`;
    const response = await fetchImpl(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body)
    });
    const raw = await response.text();
    const parsed = raw ? JSON.parse(raw) : null;
    if (!response.ok) {
        throw new RunnerHttpError(`Request failed: ${response.status} ${response.statusText} for ${url}`, response.status, parsed, url);
    }
    return parsed;
}
async function savePendingActivation(pending, home = resolveRunnerHome()) {
    const path = pendingActivationPath(pending.activationId, home);
    await ensurePrivateDirectory(dirname(path));
    await writePrivateFileAtomic(path, `${JSON.stringify(pending, null, 2)}\n`);
}
async function loadPendingActivation(activationId, home = resolveRunnerHome()) {
    const value = JSON.parse(await readFile(pendingActivationPath(activationId, home), "utf8"));
    const record = requireRecord(value, "Pending activation");
    if (record.version !== 1 ||
        record.activationId !== activationId ||
        typeof record.deviceCode !== "string" ||
        typeof record.userCode !== "string" ||
        typeof record.verificationUrl !== "string" ||
        typeof record.verificationUrlComplete !== "string" ||
        typeof record.expiresAt !== "string" ||
        !Number.isFinite(Date.parse(record.expiresAt)) ||
        typeof record.intervalSeconds !== "number" ||
        !isAgentHarnessKind(record.harness) ||
        (record.purpose !== undefined &&
            record.purpose !== "create_from_passport" &&
            record.purpose !== "bind_existing") ||
        (record.passportPath !== undefined && typeof record.passportPath !== "string") ||
        (record.transport !== undefined &&
            record.transport !== "direct_passport" &&
            record.transport !== "windows_handoff") ||
        (record.handoffRef !== undefined &&
            (typeof record.handoffRef !== "string" ||
                !/^[A-Za-z0-9_-]{22,64}$/.test(record.handoffRef))) ||
        (record.transport === "windows_handoff" &&
            (typeof record.handoffRef !== "string" || record.passportPath !== undefined)) ||
        typeof record.gatewayUrl !== "string") {
        throw new Error("Pending activation file is invalid");
    }
    const verification = activationVerificationFields({
        userCode: record.userCode,
        verificationUrl: record.verificationUrl,
        verificationUrlComplete: record.verificationUrlComplete
    });
    return {
        version: 1,
        purpose: record.purpose === "bind_existing" ? "bind_existing" : "create_from_passport",
        ...(record.transport === "windows_handoff"
            ? { transport: "windows_handoff", handoffRef: record.handoffRef }
            : {}),
        activationId,
        deviceCode: record.deviceCode,
        ...verification,
        expiresAt: record.expiresAt,
        intervalSeconds: record.intervalSeconds,
        harness: record.harness,
        ...(typeof record.passportPath === "string"
            ? { passportPath: record.passportPath }
            : {}),
        gatewayUrl: record.gatewayUrl
    };
}
function pendingActivationPath(activationId, home = resolveRunnerHome()) {
    pendingPassportPath(activationId, home);
    return join(home, "activations", activationId, "activation.json");
}
function parseWindowsHandoffToken(value) {
    const parts = value.split(".");
    if (parts.length !== 2 ||
        !parts.every((part) => /^[A-Za-z0-9_-]{22,64}$/.test(part))) {
        throw new Error("Windows handoff token is invalid");
    }
    return { handoffRef: parts[0] };
}
function assertPendingWindowsHandoff(pending, handoffRef) {
    if (pending.transport !== "windows_handoff" ||
        pending.handoffRef !== handoffRef ||
        (pending.harness !== "claude-code" && pending.harness !== "codex")) {
        throw new Error("Pending Windows handoff binding is invalid");
    }
}
async function saveWindowsHandoffActivationIndex(pending, home = resolveRunnerHome()) {
    if (!pending.handoffRef)
        throw new Error("Windows handoff reference is missing");
    const path = windowsHandoffActivationIndexPath(pending.handoffRef, home);
    await ensurePrivateDirectory(dirname(path));
    await writePrivateFileAtomic(path, `${JSON.stringify({
        version: 1,
        handoffRef: pending.handoffRef,
        activationId: pending.activationId,
    }, null, 2)}\n`);
}
async function loadWindowsHandoffActivationId(handoffRef, home = resolveRunnerHome()) {
    let value;
    try {
        value = JSON.parse(await readFile(windowsHandoffActivationIndexPath(handoffRef, home), "utf8"));
    }
    catch (error) {
        if (isNodeError(error) && error.code === "ENOENT")
            return null;
        throw error;
    }
    const record = requireRecord(value, "Windows handoff activation index");
    if (record.version !== 1 ||
        record.handoffRef !== handoffRef ||
        typeof record.activationId !== "string" ||
        !/^\d+$/.test(record.activationId)) {
        throw new Error("Windows handoff activation index is invalid");
    }
    return record.activationId;
}
function windowsHandoffActivationIndexPath(handoffRef, home = resolveRunnerHome()) {
    if (!/^[A-Za-z0-9_-]{22,64}$/.test(handoffRef)) {
        throw new Error("Windows handoff reference is invalid");
    }
    return join(home, "handoffs", `${handoffRef}.json`);
}
function parseActivationWire(value) {
    const record = requireRecord(value, "Device Authorization response");
    const verification = activationVerificationFields({
        userCode: record.userCode,
        verificationUrl: record.verificationUrl,
        verificationUrlComplete: record.verificationUrlComplete
    });
    return {
        activationId: requireDecimalId(record.activationId, "activationId"),
        deviceCode: requireString(record.deviceCode, "deviceCode"),
        ...verification,
        expiresIn: requirePositiveInteger(record.expiresIn, "expiresIn"),
        interval: requirePositiveInteger(record.interval, "interval")
    };
}
function activationVerificationFields(input) {
    const userCode = normalizeUserCode(requireString(input.userCode, "userCode"));
    const verificationUrl = requireVerificationUrl(requireString(input.verificationUrl, "verificationUrl"), "verificationUrl");
    const verificationUrlComplete = requireVerificationUrl(requireString(input.verificationUrlComplete, "verificationUrlComplete"), "verificationUrlComplete");
    const verification = new URL(verificationUrl);
    const complete = new URL(verificationUrlComplete);
    if (complete.origin !== verification.origin ||
        complete.pathname !== verification.pathname ||
        normalizeUserCode(complete.searchParams.get("code") ?? "") !== userCode) {
        throw new Error("verificationUrlComplete must match verificationUrl and userCode");
    }
    return { userCode, verificationUrl, verificationUrlComplete };
}
function normalizeUserCode(value) {
    const compact = value.toUpperCase().replace(/[\s-]+/g, "");
    if (!/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{10}$/.test(compact)) {
        throw new Error("userCode is invalid");
    }
    return `${compact.slice(0, 4)}-${compact.slice(4, 8)}-${compact.slice(8)}`;
}
function requireVerificationUrl(value, label) {
    let url;
    try {
        url = new URL(value);
    }
    catch {
        throw new Error(`${label} must be an absolute URL`);
    }
    const loopbackHostname = url.hostname === "localhost" ||
        url.hostname === "127.0.0.1" ||
        url.hostname === "[::1]";
    if (url.protocol !== "https:" && !(url.protocol === "http:" && loopbackHostname)) {
        throw new Error(`${label} must use https (or loopback http for development)`);
    }
    if (url.username || url.password || url.hash) {
        throw new Error(`${label} must not contain credentials or a fragment`);
    }
    return url.toString();
}
function parseCredentialWire(value) {
    const record = requireRecord(value, "Device credential response");
    const status = record.authorizationStatus;
    const purpose = record.purpose;
    const harness = record.harness;
    if (status !== "provisioning" && status !== "active") {
        throw new Error("Device credential response.authorizationStatus is invalid");
    }
    if (purpose !== null &&
        purpose !== "create_from_passport" &&
        purpose !== "bind_existing") {
        throw new Error("Device credential response.purpose is invalid");
    }
    if (!isAgentHarnessKind(harness)) {
        throw new Error("Device credential response.harness is invalid");
    }
    return {
        accessToken: requireString(record.accessToken, "accessToken"),
        ...(record.refreshToken === undefined
            ? {}
            : { refreshToken: requireString(record.refreshToken, "refreshToken") }),
        expiresIn: requirePositiveInteger(record.expiresIn, "expiresIn"),
        authorizationId: requireDecimalId(record.authorizationId, "authorizationId"),
        authorizationStatus: status,
        purpose,
        agentId: record.agentId === null ? null : requireDecimalId(record.agentId, "agentId"),
        userId: requireString(record.userId, "userId"),
        harness
    };
}
function parsePassportUploadWire(value) {
    const record = requireRecord(value, "Passport upload response");
    if (record.status !== "agent_created") {
        throw new Error("Passport upload response.status is invalid");
    }
    return {
        status: "agent_created",
        agentId: requireDecimalId(record.agentId, "agentId"),
        access: parseCredentialWire(record.access)
    };
}
function isPendingAuthorization(error) {
    return deviceErrorCode(error) === "authorization_pending";
}
function isSlowDown(error) {
    return deviceErrorCode(error) === "slow_down";
}
function isNodeError(error) {
    return error instanceof Error && "code" in error;
}
function isTransientPollingError(error) {
    if (error instanceof RunnerHttpError) {
        return error.status === 408 || error.status === 429 || error.status >= 500;
    }
    return error instanceof TypeError;
}
function deviceErrorCode(error) {
    if (!(error instanceof RunnerHttpError) || error.status !== 400)
        return null;
    const body = error.body;
    if (!isRecord(body) || !isRecord(body.error))
        return null;
    return typeof body.error.code === "string" ? body.error.code : null;
}
function requireRecord(value, label) {
    if (!isRecord(value))
        throw new Error(`${label} must be an object`);
    return value;
}
function requireString(value, label) {
    if (typeof value !== "string" || value.length === 0) {
        throw new Error(`${label} must be a non-empty string`);
    }
    return value;
}
function requireDecimalId(value, label) {
    const result = requireString(value, label);
    if (!/^\d+$/.test(result))
        throw new Error(`${label} must be a decimal ID`);
    return result;
}
function requirePositiveInteger(value, label) {
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
        throw new Error(`${label} must be a positive integer`);
    }
    return value;
}
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function delay(milliseconds) {
    return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
//# sourceMappingURL=device-auth.js.map