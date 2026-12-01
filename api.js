import { getJson, postJson } from "./http.js";
import { loadFreshCredentials } from "./byoa/resolve.js";
export async function getRunnerEdgeHealth(input) {
    return parseRunnerEdgeHealthWire(await getJson(`${input.apiBaseUrl}/byoa/runner/_health`));
}
export async function prepareCliExecution(config, input) {
    const token = await requireAccessToken(config);
    const wire = parsePreparedCliExecutionWire(await postJson(`${config.apiBaseUrl}/byoa/runner/cli-executions/prepare`, stripUndefined({
        agent_id: input.agentId,
        run_id: input.runId,
        idempotency_key: input.idempotencyKey,
        ttl_seconds: input.ttlSeconds
    }), { token }));
    return {
        expiresAt: wire.expires_at,
        env: wire.env,
        context: wire.context
    };
}
export async function requireAccessToken(config) {
    const legacyToken = legacySessionToken(config);
    if (legacyToken)
        return legacyToken;
    const creds = await loadFreshCredentials();
    if (!creds) {
        throw new Error("Runner is not authenticated. Run `ilands-runner init` first.");
    }
    return creds.accessToken;
}
function legacySessionToken(config) {
    if (!config)
        return undefined;
    const value = config.session;
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
        return undefined;
    }
    const token = value["token"];
    return typeof token === "string" && token.length > 0 ? token : undefined;
}
function parseRunnerEdgeHealthWire(value) {
    if (value !== null &&
        typeof value === "object" &&
        !Array.isArray(value) &&
        typeof value.status === "string") {
        return { status: value.status };
    }
    throw new Error("Runner edge health response was invalid");
}
function parsePreparedCliExecutionWire(value) {
    const label = "CLI execution prepare response";
    const record = requireRecord(value, label);
    return {
        expires_at: requireString(record, "expires_at", label),
        env: requireStringRecord(record, "env", label),
        context: requireStringRecord(record, "context", label)
    };
}
function requireRecord(value, label) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
        throw new Error(`${label} must be a JSON object`);
    }
    return value;
}
function requireString(record, key, label) {
    const value = record[key];
    if (typeof value !== "string") {
        throw new Error(`${label}.${key} must be a string`);
    }
    return value;
}
function requireJsonObject(record, key, label) {
    const value = record[key];
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
        throw new Error(`${label}.${key} must be a JSON object`);
    }
    return value;
}
function requireStringRecord(record, key, label) {
    const value = requireJsonObject(record, key, label);
    for (const [entryKey, entryValue] of Object.entries(value)) {
        if (typeof entryValue !== "string") {
            throw new Error(`${label}.${key}.${entryKey} must be a string`);
        }
    }
    return value;
}
function stripUndefined(input) {
    return Object.fromEntries(Object.entries(input).filter((entry) => entry[1] !== undefined));
}
//# sourceMappingURL=api.js.map