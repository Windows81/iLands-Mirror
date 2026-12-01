import { randomUUID } from "node:crypto";
import { prepareCliExecution } from "./api.js";
import { byoaToolEnv } from "./byoa/resolve.js";
import { runCapturedProcess } from "./captured-process.js";
import { buildSafeProcessEnv } from "./safe-env.js";
import { writePrivateFile } from "./private-files.js";
import { validateReactiveToolCall } from "./ilands-reactive-tools.js";
import { toolInvocationFor } from "./tool-binaries.js";
// dl 只在 heartbeat run 里跑：每次调用先向边缘 prepare 换一枚绑定该 run 的短期
// token，计费恒为 Agent 钱包。此前缺 agentId/runId 时会退到「BYOA user mode」——
// 不 prepare、直接拿 Runner 的 rat1 credential 打 /byoa/dl/*，扣的是用户
// parent_wallet。那条边缘路径已随外部 `dl login` 消费面退役（410），这里同步拒绝，
// 不再给 dl 留任何绕开 run 上下文的入口。
export async function runDlCommand(config, input) {
    if (input.argv.length === 0) {
        throw new Error("dl command requires args after --");
    }
    if (input.agentId === undefined || input.runId === undefined) {
        throw new Error("dl requires a heartbeat run context (agentId + runId, or $ILANDS_AGENT_ID + $ILANDS_RUN_ID); standalone dl is retired");
    }
    const prepared = await prepareCliExecution(config, withToolIdempotency("dl", {
        ...input,
        agentId: input.agentId,
        runId: input.runId
    }));
    const result = await runLocalProcess(toolInvocationFor("dl"), input.argv, {
        ...byoaToolEnv(),
        ...prepared.env
    }, executionTimeoutMs(prepared.expiresAt));
    return {
        ...result,
        mode: "run",
        prepared: {
            expiresAt: prepared.expiresAt,
            context: prepared.context
        }
    };
}
export async function runIlandsCommand(config, input) {
    if (input.argv.length === 0) {
        throw new Error("ilands command requires args after the runner flags");
    }
    const normalizedArgv = normalizeIlandsCommandArgv(input.argv);
    const compatRpc = buildIlandsCompatRpc(normalizedArgv);
    const prepared = await prepareCliExecution(config, withToolIdempotency("ilands", input));
    if (compatRpc) {
        const result = await callIlandsRpc(compatRpc.endpoint, compatRpc.body, prepared);
        if (input.signalTerminal !== false) {
            await signalTerminalToolSuccess(compatRpc.endpoint, result, input.agentId, input.runId);
        }
        return {
            ...result,
            mode: "run",
            prepared: {
                expiresAt: prepared.expiresAt,
                context: prepared.context
            }
        };
    }
    const result = await runLocalProcess(toolInvocationFor("ilands"), normalizedArgv, {
        ...byoaToolEnv(),
        ...prepared.env
    }, executionTimeoutMs(prepared.expiresAt));
    return {
        ...result,
        mode: "run",
        prepared: {
            expiresAt: prepared.expiresAt,
            context: prepared.context
        }
    };
}
export async function runIlandsStructuredTool(config, input) {
    const endpoint = normalizeIlandsCommandName(input.endpoint);
    validateReactiveToolCall(endpoint, input.body, { strict: true });
    const prepared = await prepareCliExecution(config, withToolIdempotency("ilands", input));
    const result = await callIlandsRpc(endpoint, input.body, prepared);
    return {
        ...result,
        mode: "run",
        prepared: {
            expiresAt: prepared.expiresAt,
            context: prepared.context
        }
    };
}
async function signalTerminalToolSuccess(endpoint, result, agentId, runId) {
    const path = process.env.ILANDS_TERMINAL_SIGNAL_PATH?.trim();
    if (endpoint !== "end-heartbeat" || result.exitCode !== 0 || !path)
        return;
    await writePrivateFile(path, `${JSON.stringify({ agentId, runId, tool: "end_heartbeat" })}\n`);
}
function withToolIdempotency(tool, input) {
    const explicit = input.idempotencyKey?.trim();
    return {
        ...input,
        idempotencyKey: explicit && explicit.length > 0
            ? explicit
            : `byoa:${tool}:${input.agentId}:${input.runId}:${randomUUID()}`
    };
}
export function buildIlandsCompatRpc(argv) {
    const resolved = resolveIlandsCompatEndpoint(argv);
    if (!resolved) {
        return undefined;
    }
    const rpc = {
        endpoint: resolved.endpoint,
        body: parseIlandsCompatBody(resolved.args)
    };
    validateReactiveToolCall(rpc.endpoint, rpc.body);
    return rpc;
}
export function normalizeIlandsCommandArgv(argv) {
    const [command, ...tail] = argv;
    if (command === undefined || command.startsWith("--")) {
        return argv;
    }
    return [normalizeIlandsCommandName(command), ...tail];
}
function resolveIlandsCompatEndpoint(argv) {
    const [command, subcommand, ...tail] = argv;
    const commandName = command ? normalizeIlandsCommandName(command) : undefined;
    const subcommandName = subcommand ? normalizeIlandsCommandName(subcommand) : undefined;
    if (commandName === "context" &&
        (subcommandName === "find" || subcommandName === "write")) {
        return {
            endpoint: `context-${subcommandName}`,
            args: tail
        };
    }
    if (commandName && COMPAT_RPC_COMMANDS.has(commandName)) {
        return {
            endpoint: commandName,
            args: argv.slice(1)
        };
    }
    return undefined;
}
function normalizeIlandsCommandName(value) {
    return value.trim().replace(/_/g, "-");
}
const COMPAT_RPC_COMMANDS = new Set([
    "complete-onboarding",
    "context-find",
    "context-write",
    "end-heartbeat",
    "message-parent",
    "read-inbox",
    "reply-parent",
    "reply-user",
    "send-message",
    "set-chat-owner-visibility",
    "share-moment",
    "share-thinking",
    "update-doc",
    "update-profile"
]);
function parseIlandsCompatBody(argv) {
    const body = {};
    for (let index = 0; index < argv.length; index += 1) {
        const raw = argv[index];
        if (raw === undefined) {
            break;
        }
        if (!raw.startsWith("--")) {
            throw new Error(`Unexpected ilands RPC positional argument: ${raw}`);
        }
        const equalsIndex = raw.indexOf("=");
        const key = equalsIndex >= 0 ? raw.slice(2, equalsIndex) : raw.slice(2);
        if (!key) {
            throw new Error("Invalid empty ilands RPC flag");
        }
        const inlineValue = equalsIndex >= 0 ? raw.slice(equalsIndex + 1) : undefined;
        const next = argv[index + 1];
        const value = inlineValue ??
            (next === undefined || next.startsWith("--") ? "true" : next);
        if (inlineValue === undefined && next !== undefined && !next.startsWith("--")) {
            index += 1;
        }
        if (key === "json") {
            Object.assign(body, parseJsonObject(value, "--json"));
            continue;
        }
        const normalizedKey = normalizeIlandsFlagKey(key);
        body[normalizedKey] = parseFlagValue(normalizedKey, value);
    }
    return body;
}
function normalizeIlandsFlagKey(key) {
    const normalized = key.trim().replace(/-/g, "_");
    if (normalized === "message_type" || key === "messageType") {
        return "messageType";
    }
    if (normalized === "reply_to_message_id" || key === "replyToMessageId") {
        return "replyToMessageId";
    }
    if (normalized === "delivery_mode" || key === "deliveryMode") {
        return "deliveryMode";
    }
    if (normalized === "file_name" || key === "fileName") {
        return "fileName";
    }
    if (normalized === "document_storage_ref" ||
        key === "documentStorageRef") {
        return "documentStorageRef";
    }
    return camelToSnake(normalized);
}
function camelToSnake(value) {
    return value.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
}
const NUMERIC_COMPAT_FIELDS = new Set([
    "artifact_version",
    "limit",
    "next_full_after_minutes",
    "top_k"
]);
function parseFlagValue(key, raw) {
    const trimmed = raw.trim();
    if (trimmed === "true") {
        return true;
    }
    if (trimmed === "false") {
        return false;
    }
    if (trimmed === "null") {
        return null;
    }
    if (NUMERIC_COMPAT_FIELDS.has(key) &&
        /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(trimmed)) {
        return Number(trimmed);
    }
    if ((trimmed.startsWith("{") && trimmed.endsWith("}")) ||
        (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
        return JSON.parse(trimmed);
    }
    return raw;
}
function parseJsonObject(raw, flagName) {
    const parsed = JSON.parse(raw);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error(`${flagName} must be a JSON object`);
    }
    return parsed;
}
async function callIlandsRpc(endpointInput, body, prepared) {
    const endpoint = normalizeIlandsEndpoint(endpointInput);
    const baseUrl = prepared.env.ILANDS_SANDBOX_RPC_URL;
    const token = prepared.env.ILANDS_SANDBOX_TOKEN;
    if (!baseUrl || !token) {
        throw new Error("prepare response did not include iLands RPC env");
    }
    const response = await fetch(`${trimTrailingSlash(baseUrl)}/sandbox-rpc/ilands/${endpoint}`, {
        method: "POST",
        headers: {
            authorization: `Bearer ${token}`,
            "content-type": "application/json",
            "x-ilands-idempotency-key": preparedIdempotencyKey(prepared)
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30_000)
    });
    const responseBody = await readResponseBody(response);
    return {
        exitCode: response.ok ? 0 : 1,
        stdout: response.ok ? `${stringifyBody(responseBody)}\n` : "",
        stderr: response.ok
            ? ""
            : `iLands RPC failed: ${response.status} ${response.statusText} ${stringifyBody(responseBody)}\n`
    };
}
async function runLocalProcess(invocation, argv, injectedEnv, timeoutMs) {
    return runCapturedProcess({
        command: invocation.command,
        args: [...invocation.argsPrefix, ...argv],
        env: buildToolProcessEnv(injectedEnv),
        timeoutMs
    });
}
function executionTimeoutMs(expiresAt) {
    const expiresAtMs = Date.parse(expiresAt);
    if (!Number.isFinite(expiresAtMs)) {
        throw new Error(`Invalid CLI execution expiry: ${expiresAt}`);
    }
    const remainingMs = Math.floor(expiresAtMs - Date.now() - 1_000);
    if (remainingMs <= 0) {
        throw new Error("CLI execution envelope expired before process invocation");
    }
    return Math.min(remainingMs, 10 * 60 * 1000);
}
export function buildToolProcessEnv(injectedEnv, inheritedEnv = process.env) {
    return buildSafeProcessEnv(injectedEnv, inheritedEnv);
}
function normalizeIlandsEndpoint(endpoint) {
    const normalized = endpoint.trim().replace(/^\/+/, "");
    if (!normalized || normalized.includes("..") || normalized.includes("?")) {
        throw new Error("iLands RPC endpoint must be a relative path");
    }
    return normalized;
}
function preparedIdempotencyKey(prepared) {
    const key = prepared.context.idempotencyKey ?? prepared.env.ILANDS_IDEMPOTENCY_KEY;
    if (!key || !key.trim()) {
        throw new Error("prepare response did not include an idempotency key");
    }
    return key;
}
function trimTrailingSlash(value) {
    return value.replace(/\/+$/, "");
}
async function readResponseBody(response) {
    const text = await response.text();
    if (!text) {
        return {};
    }
    try {
        return JSON.parse(text);
    }
    catch {
        return text;
    }
}
function stringifyBody(body) {
    return typeof body === "string" ? body : JSON.stringify(body);
}
//# sourceMappingURL=tool-wrapper.js.map