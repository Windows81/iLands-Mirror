import { RunnerHttpError } from "./http.js";
import { loadFreshCredentials } from "./byoa/resolve.js";
import { isRunnerRuntimeState } from "./runtime-issues.js";
const RUNTIME_STATUS_TIMEOUT_MS = 5_000;
export async function reportRunnerRuntimeState(input) {
    const env = input.env ?? process.env;
    const fetchImpl = input.fetchImpl ?? fetch;
    const credentials = await (input.loadCredentials ?? loadFreshCredentials)(env, fetchImpl);
    if (!credentials ||
        credentials.authMode !== "device" ||
        !credentials.gatewayUrl ||
        !credentials.authorizationId ||
        !credentials.agentId) {
        return undefined;
    }
    if (credentials.agentId !== input.agentId) {
        throw new Error("Runner runtime status Agent does not match Device credentials");
    }
    const gatewayUrl = credentials.gatewayUrl.replace(/\/+$/, "");
    const url = `${gatewayUrl}/byoa/runner/authorizations/${credentials.authorizationId}/runtime-status`;
    const response = await fetchImpl(url, {
        method: "PUT",
        headers: {
            authorization: `Bearer ${credentials.accessToken}`,
            "content-type": "application/json"
        },
        body: JSON.stringify({ schemaVersion: 1, state: input.state }),
        signal: AbortSignal.timeout(input.timeoutMs ?? RUNTIME_STATUS_TIMEOUT_MS)
    });
    const raw = await response.text();
    const body = raw ? parseJson(raw) : null;
    if (!response.ok) {
        throw new RunnerHttpError(`Runner runtime status failed with HTTP ${response.status}`, response.status, body, url);
    }
    return parseRuntimeStatusReport(body, credentials.authorizationId, input.agentId);
}
function parseRuntimeStatusReport(value, authorizationId, agentId) {
    if (!isRecord(value)) {
        throw new Error("Runner runtime status response is not an object");
    }
    const state = value.state;
    const changedAt = value.changedAt;
    if (value.schemaVersion !== 1 ||
        value.authorizationId !== authorizationId ||
        value.agentId !== agentId ||
        !isRunnerRuntimeState(state) ||
        typeof value.statusVersion !== "number" ||
        !Number.isSafeInteger(value.statusVersion) ||
        value.statusVersion < 0 ||
        (changedAt !== null && typeof changedAt !== "string") ||
        typeof value.reportedAt !== "string" ||
        typeof value.changed !== "boolean") {
        throw new Error("Runner runtime status response is invalid");
    }
    return {
        schemaVersion: 1,
        authorizationId,
        agentId,
        state,
        statusVersion: value.statusVersion,
        changedAt,
        reportedAt: value.reportedAt,
        changed: value.changed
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
//# sourceMappingURL=runtime-status.js.map