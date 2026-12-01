import { randomUUID } from "node:crypto";
import { loadRunnerConfig, resolveRunnerHome } from "./config.js";
import { RunnerHttpError } from "./http.js";
import { loadDeviceIdentity, signDevicePayload } from "./byoa/device-identity.js";
import { appendRunnerDeviceEvent, loadRunnerDeviceEventOutbox, quarantineRunnerDeviceEvent, saveRunnerDeviceEventOutbox, withRunnerEventOutboxLock } from "./runner-event-outbox.js";
const RUNNER_EVENT_SCHEMA_VERSION = 1;
const RUNNER_EVENT_TIMEOUT_MS = 5_000;
const RUNNER_EVENT_PAYLOAD_MAX_BYTES = 4_096;
const RUNNER_DEVICE_AUTH_EVENT_TYPE = "runner.device_auth_state";
export async function reportConfiguredRunnerDeviceAuthState(input) {
    const runnerHome = resolveRunnerHome(input.env);
    const config = await loadRunnerConfig(runnerHome);
    return reportRunnerDeviceAuthStateFromConfig({ ...input, config, runnerHome });
}
export async function reportRunnerDeviceAuthStateFromConfig(input) {
    assertDeviceAuthStateReason(input.state, input.reason);
    const auth = input.config.auth;
    if (!auth?.authorizationId ||
        !auth.runnerId ||
        auth.agentId !== input.agentId) {
        return undefined;
    }
    const runnerHome = input.runnerHome ?? resolveRunnerHome(input.env);
    const authorizationId = auth.authorizationId;
    const runnerId = auth.runnerId;
    return withRunnerEventOutboxLock(runnerHome, async () => {
        const outbox = await loadRunnerDeviceEventOutbox(runnerHome);
        const queued = appendRunnerDeviceEvent(outbox, createStoredRunnerDeviceEvent({
            authorizationId,
            runnerId,
            gatewayUrl: input.config.apiBaseUrl,
            event: {
                type: RUNNER_DEVICE_AUTH_EVENT_TYPE,
                version: 1,
                payload: { state: input.state, reason: input.reason }
            },
            ...(input.nowSeconds !== undefined ? { nowSeconds: input.nowSeconds } : {}),
            ...(input.eventId ? { eventId: input.eventId } : {})
        }));
        // Persistence precedes the network request. A response-lost retry keeps
        // eventId/occurredAt stable and is acknowledged as an idempotent replay.
        await saveRunnerDeviceEventOutbox(runnerHome, outbox);
        const flushed = await flushRunnerDeviceEventOutboxUnlocked({
            runnerHome,
            ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
            ...(input.loadIdentity ? { loadIdentity: input.loadIdentity } : {}),
            ...(input.nowSeconds !== undefined ? { nowSeconds: input.nowSeconds } : {}),
            ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {})
        });
        const receipt = flushed.receipts.find((candidate) => candidate.eventId === queued.eventId);
        if (receipt)
            return { ...receipt, disposition: "delivered" };
        const quarantined = flushed.quarantined.find((candidate) => candidate.event.eventId === queued.eventId);
        if (!quarantined)
            return undefined;
        return {
            disposition: "quarantined",
            eventId: quarantined.event.eventId,
            eventType: quarantined.event.eventType,
            duplicate: false,
            quarantineReason: quarantined.reason
        };
    });
}
function assertDeviceAuthStateReason(state, reason) {
    const compatible = (state === "ready" && reason === "credential_restored") ||
        (state === "credential_unavailable" &&
            (reason === "credentials_missing_or_inaccessible" ||
                reason === "refresh_credential_missing_or_inaccessible")) ||
        (state === "reauthorization_required" &&
            (reason === "refresh_rejected" ||
                reason === "refresh_token_expired" ||
                reason === "refresh_state_diverged" ||
                reason === "signed_refresh_proof_required" ||
                reason === "device_proof_rejected"));
    if (!compatible) {
        throw new Error("Runner Device Auth event state and reason are incompatible");
    }
}
export async function reportRunnerDeviceEvent(input) {
    return sendStoredRunnerDeviceEvent({
        event: createStoredRunnerDeviceEvent(input),
        ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
        ...(input.loadIdentity ? { loadIdentity: input.loadIdentity } : {}),
        ...(input.nowSeconds !== undefined ? { nowSeconds: input.nowSeconds } : {}),
        ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {}),
        ...(input.runnerHome ? { runnerHome: input.runnerHome } : {})
    });
}
function createStoredRunnerDeviceEvent(input) {
    assertDeviceAuthStateReason(input.event.payload.state, input.event.payload.reason);
    const eventId = input.eventId ?? randomUUID();
    const occurredAt = input.nowSeconds ?? Math.floor(Date.now() / 1_000);
    const payloadJson = JSON.stringify(input.event.payload);
    const payloadBytes = Buffer.from(payloadJson, "utf8");
    if (payloadBytes.byteLength > RUNNER_EVENT_PAYLOAD_MAX_BYTES) {
        throw new Error("Runner event payload is too large");
    }
    const payload = payloadBytes.toString("base64url");
    return {
        schemaVersion: 1,
        authorizationId: input.authorizationId,
        runnerId: input.runnerId,
        gatewayUrl: input.gatewayUrl.replace(/\/+$/, ""),
        eventId,
        eventType: input.event.type,
        eventVersion: input.event.version,
        occurredAt,
        payload
    };
}
async function sendStoredRunnerDeviceEvent(input) {
    const identity = await (input.loadIdentity ?? loadDeviceIdentity)(input.runnerHome);
    if (!identity) {
        throw new Error("Runner device identity is missing; signed event cannot be reported");
    }
    assertMatchingIdentity(identity, input.event.runnerId);
    const signedAt = input.nowSeconds ?? Math.floor(Date.now() / 1_000);
    const proofPayload = runnerDeviceEventProofPayload({
        authorizationId: input.event.authorizationId,
        runnerId: input.event.runnerId,
        eventId: input.event.eventId,
        eventType: input.event.eventType,
        eventVersion: input.event.eventVersion,
        occurredAt: input.event.occurredAt,
        signedAt,
        payload: input.event.payload
    });
    const url = `${input.event.gatewayUrl}/byoa/runner/authorizations/${input.event.authorizationId}/events`;
    const response = await (input.fetchImpl ?? fetch)(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
            schemaVersion: RUNNER_EVENT_SCHEMA_VERSION,
            runnerId: input.event.runnerId,
            eventId: input.event.eventId,
            eventType: input.event.eventType,
            eventVersion: input.event.eventVersion,
            occurredAt: input.event.occurredAt,
            signedAt,
            payload: input.event.payload,
            signature: signDevicePayload(identity, proofPayload)
        }),
        signal: AbortSignal.timeout(input.timeoutMs ?? RUNNER_EVENT_TIMEOUT_MS)
    });
    const raw = await response.text();
    const body = raw ? parseJson(raw) : null;
    if (!response.ok) {
        throw new RunnerHttpError(`Runner device event failed with HTTP ${response.status}`, response.status, body, url);
    }
    return parseReceipt(body, input.event.eventId, input.event.eventType);
}
export async function flushConfiguredRunnerDeviceEventOutbox(input = {}) {
    const runnerHome = resolveRunnerHome(input.env);
    return withRunnerEventOutboxLock(runnerHome, () => flushRunnerDeviceEventOutboxUnlocked({ ...input, runnerHome }));
}
export async function flushRunnerDeviceEventOutbox(input) {
    return withRunnerEventOutboxLock(input.runnerHome, () => flushRunnerDeviceEventOutboxUnlocked(input));
}
async function flushRunnerDeviceEventOutboxUnlocked(input) {
    const outbox = await loadRunnerDeviceEventOutbox(input.runnerHome);
    const receipts = [];
    const quarantined = [];
    while (outbox.events.length > 0) {
        const event = outbox.events[0];
        if (!event)
            break;
        let receipt;
        try {
            receipt = await sendStoredRunnerDeviceEvent({
                event,
                runnerHome: input.runnerHome,
                ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
                ...(input.loadIdentity ? { loadIdentity: input.loadIdentity } : {}),
                ...(input.nowSeconds !== undefined ? { nowSeconds: input.nowSeconds } : {}),
                ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {})
            });
        }
        catch (error) {
            const failure = permanentRunnerDeviceEventFailure(error);
            if (!failure)
                throw error;
            const entry = await quarantineRunnerDeviceEvent({
                runnerHome: input.runnerHome,
                event,
                reason: failure.reason,
                status: failure.status
            });
            // Quarantine persistence precedes outbox removal. If the second write
            // is interrupted, the next flush deduplicates the quarantine entry and
            // safely completes the move without losing the original event.
            outbox.events.shift();
            await saveRunnerDeviceEventOutbox(input.runnerHome, outbox);
            quarantined.push(entry);
            continue;
        }
        outbox.events.shift();
        await saveRunnerDeviceEventOutbox(input.runnerHome, outbox);
        receipts.push(receipt);
    }
    return { receipts, quarantined };
}
export function runnerDeviceEventContentPayload(input) {
    return [
        "ilands-runner-event-content:v1",
        input.authorizationId,
        input.runnerId,
        input.eventId,
        input.eventType,
        String(input.eventVersion),
        String(input.occurredAt),
        input.payload
    ].join("\n");
}
export function runnerDeviceEventProofPayload(input) {
    return [
        "ilands-runner-event-proof:v1",
        runnerDeviceEventContentPayload(input),
        String(input.signedAt)
    ].join("\n");
}
function assertMatchingIdentity(identity, runnerId) {
    if (identity.runnerId !== runnerId) {
        throw new PermanentRunnerDeviceEventError("DEVICE_IDENTITY_MISMATCH", 0, "Runner device identity does not match the Authorization");
    }
}
class PermanentRunnerDeviceEventError extends Error {
    reason;
    status;
    constructor(reason, status, message) {
        super(message);
        this.name = "PermanentRunnerDeviceEventError";
        this.reason = reason;
        this.status = status;
    }
}
function permanentRunnerDeviceEventFailure(error) {
    if (error instanceof PermanentRunnerDeviceEventError) {
        return { reason: error.reason, status: error.status };
    }
    if (!(error instanceof RunnerHttpError))
        return undefined;
    const code = runnerErrorCode(error.body);
    if ((error.status === 401 && code === "INVALID_DEVICE_PROOF") ||
        (error.status === 409 &&
            (code === "AUTHORIZATION_NOT_REPORTABLE" ||
                code === "RUNNER_EVENT_ID_CONFLICT"))) {
        return { reason: code, status: error.status };
    }
    return undefined;
}
function runnerErrorCode(value) {
    if (!isRecord(value) || !isRecord(value.error))
        return undefined;
    return typeof value.error.code === "string" ? value.error.code : undefined;
}
function parseReceipt(value, eventId, eventType) {
    if (!isRecord(value) ||
        value.schemaVersion !== 1 ||
        value.eventId !== eventId ||
        value.eventType !== eventType ||
        typeof value.receivedAt !== "string" ||
        typeof value.duplicate !== "boolean") {
        throw new Error("Runner device event response is invalid");
    }
    return {
        schemaVersion: 1,
        eventId,
        eventType,
        receivedAt: value.receivedAt,
        duplicate: value.duplicate
    };
}
function parseJson(value) {
    try {
        return JSON.parse(value);
    }
    catch {
        return value;
    }
}
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
//# sourceMappingURL=runner-events.js.map