import { readFile, rename, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { ensurePrivateDirectory, ensurePrivateFileMode, writePrivateFile } from "./private-files.js";
import { isIlandsId } from "./ids.js";
import { DEFAULT_BYOA_GATEWAY_URL } from "./byoa/resolve.js";
import { isAgentHarnessKind } from "./types.js";
import { HARNESS_RUNTIME_CATALOG } from "./harness/catalog.js";
import { resolveRunnerHome } from "./runner-home.js";
export { resolveRunnerHome } from "./runner-home.js";
const CONFIG_FILE = "config.json";
const BINDING_FILE = "binding.json";
const ACTIVE_RUN_FILE = "active-run.json";
const DEFAULT_API_BASE_URL = DEFAULT_BYOA_GATEWAY_URL;
const RUNNER_PACKAGE = createRequire(import.meta.url)("../package.json");
export const RUNNER_VERSION = runnerPackageVersion(RUNNER_PACKAGE);
function runnerPackageVersion(value) {
    if (!isRecord(value) ||
        typeof value.version !== "string" ||
        !/^\d+\.\d+\.\d+$/.test(value.version)) {
        throw new Error("ilands-runner package.json has an invalid version");
    }
    return value.version;
}
export function configPathForHome(home) {
    return join(home, CONFIG_FILE);
}
export function agentWorkspacePath(agentId, home = resolveRunnerHome()) {
    return join(home, "agents", String(agentId));
}
export function bindingPathForAgent(agentId, home = resolveRunnerHome()) {
    return join(agentWorkspacePath(agentId, home), BINDING_FILE);
}
export function activeRunPathForAgent(agentId, home = resolveRunnerHome()) {
    return join(agentWorkspacePath(agentId, home), ACTIVE_RUN_FILE);
}
export function defaultRunnerConfig() {
    const envApiBaseUrl = process.env.ILANDS_RUNNER_API_BASE_URL?.trim();
    return {
        apiBaseUrl: envApiBaseUrl && envApiBaseUrl.length > 0
            ? normalizeApiBaseUrl(envApiBaseUrl)
            : DEFAULT_API_BASE_URL,
        runnerVersion: RUNNER_VERSION
    };
}
export function normalizeApiBaseUrl(raw) {
    const trimmed = raw.trim();
    if (!trimmed) {
        throw new Error("Runner API base URL cannot be empty");
    }
    let parsed;
    try {
        parsed = new URL(trimmed);
    }
    catch {
        throw new Error("Runner API base URL must be a valid HTTP(S) URL");
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        throw new Error("Runner API base URL must use HTTP or HTTPS");
    }
    if (parsed.protocol === "http:" &&
        parsed.hostname !== "localhost" &&
        parsed.hostname !== "127.0.0.1" &&
        parsed.hostname !== "[::1]") {
        throw new Error("Runner API base URL must use HTTPS outside localhost");
    }
    if (parsed.username || parsed.password || parsed.search || parsed.hash) {
        throw new Error("Runner API base URL cannot include credentials, query, or fragment");
    }
    return trimmed.replace(/\/+$/, "");
}
export async function loadRunnerConfig(home = resolveRunnerHome()) {
    const path = configPathForHome(home);
    try {
        const raw = await readFile(path, "utf8");
        const parsed = JSON.parse(raw);
        const config = parseRunnerConfig(parsed);
        if (!config) {
            throw new Error(`Invalid runner config at ${path}`);
        }
        return canonicalRunnerConfig(config);
    }
    catch (error) {
        if (isNodeError(error) && error.code === "ENOENT") {
            return defaultRunnerConfig();
        }
        throw error;
    }
}
export async function saveRunnerConfig(config, home = resolveRunnerHome()) {
    const path = configPathForHome(home);
    await ensurePrivateDirectory(dirname(path));
    const tempPath = `${path}.${process.pid}.${randomUUID()}.tmp`;
    try {
        await writePrivateFile(tempPath, `${JSON.stringify(canonicalRunnerConfig(config), null, 2)}\n`);
        await rename(tempPath, path);
        await ensurePrivateFileMode(path);
    }
    finally {
        try {
            await unlink(tempPath);
        }
        catch (error) {
            if (!(isNodeError(error) && error.code === "ENOENT")) {
                throw error;
            }
        }
    }
}
function canonicalRunnerConfig(config) {
    const auth = authFromConfig(config);
    return {
        apiBaseUrl: normalizeApiBaseUrl(config.apiBaseUrl),
        runnerVersion: RUNNER_VERSION,
        ...(auth ? { auth } : {}),
        ...(config.runtimeBinding ? { runtimeBinding: config.runtimeBinding } : {}),
        ...(config.localAgentSession
            ? { localAgentSession: config.localAgentSession }
            : {})
    };
}
export async function saveAgentBinding(config, input, home = resolveRunnerHome(), nowIso = new Date().toISOString()) {
    const workspacePath = agentWorkspacePath(input.agentId, home);
    const binding = {
        agentId: input.agentId,
        userId: authFromConfig(config)?.userId ?? "unknown",
        harness: input.harness,
        workspacePath,
        localAgentSessionId: input.sessionId,
        stableInstructionVersion: input.stableInstructionVersion,
        updatedAt: nowIso
    };
    const bindingPath = bindingPathForAgent(input.agentId, home);
    await ensurePrivateDirectory(dirname(bindingPath));
    await writePrivateFile(bindingPath, `${JSON.stringify(binding, null, 2)}\n`);
    return binding;
}
export async function saveActiveRunState(state, home = resolveRunnerHome(), nowIso = new Date().toISOString()) {
    const activeRun = {
        ...state,
        updatedAt: nowIso
    };
    const path = activeRunPathForAgent(state.agentId, home);
    await ensurePrivateDirectory(dirname(path));
    await writePrivateFile(path, `${JSON.stringify(activeRun, null, 2)}\n`);
    return activeRun;
}
export async function loadActiveRunState(agentId, home = resolveRunnerHome()) {
    const path = activeRunPathForAgent(agentId, home);
    try {
        const raw = await readFile(path, "utf8");
        const parsed = JSON.parse(raw);
        if (!isActiveRunState(parsed) || parsed.agentId !== agentId) {
            throw new Error(`Invalid active run state at ${path}`);
        }
        return parsed;
    }
    catch (error) {
        if (isNodeError(error) && error.code === "ENOENT") {
            return undefined;
        }
        throw error;
    }
}
export async function clearActiveRunState(agentId, home = resolveRunnerHome()) {
    try {
        await unlink(activeRunPathForAgent(agentId, home));
    }
    catch (error) {
        if (!(isNodeError(error) && error.code === "ENOENT")) {
            throw error;
        }
    }
}
export function upsertLocalAgentSession(config, input, nowIso = new Date().toISOString()) {
    const previous = config.localAgentSession;
    const createdAt = previous?.agentId === input.agentId &&
        previous.harness === input.harness &&
        previous.sessionId === input.sessionId
        ? previous.createdAt
        : nowIso;
    return {
        ...config,
        localAgentSession: {
            agentId: input.agentId,
            harness: input.harness,
            sessionId: input.sessionId,
            createdAt,
            updatedAt: nowIso
        }
    };
}
export function upsertRuntimeBinding(config, input, nowIso = new Date().toISOString()) {
    const previous = config.runtimeBinding;
    const metadata = HARNESS_RUNTIME_CATALOG[input.harness];
    const runtimeSource = input.runtimeSource ?? "external";
    if (runtimeSource === "managed" &&
        input.harness !== "claude-code" &&
        input.harness !== "codex") {
        throw new Error(`Managed runtime is not available for ${input.harness}`);
    }
    return {
        ...config,
        runtimeBinding: {
            schemaVersion: 2,
            agentId: input.agentId,
            harness: input.harness,
            runtimeSource,
            protocol: metadata.protocol,
            capabilities: metadata.capabilities,
            ...(input.harnessCommand ? { harnessCommand: input.harnessCommand } : {}),
            ...(input.harnessVersion ? { harnessVersion: input.harnessVersion } : {}),
            ...(input.harnessEnvironment
                ? { harnessEnvironment: input.harnessEnvironment }
                : {}),
            createdAt: previous?.agentId === input.agentId && previous.harness === input.harness
                ? previous.createdAt
                : nowIso,
            updatedAt: nowIso
        }
    };
}
export function upsertRunnerAuthAgent(config, input) {
    const auth = authFromConfig(config);
    if (!auth) {
        throw new Error("Cannot bind agent before runner auth init");
    }
    return {
        ...config,
        auth: {
            ...auth,
            agentId: input.agentId,
            bindingId: input.bindingId ??
                (auth.agentId === input.agentId ? auth.bindingId : undefined),
            onboardingCompletedAt: auth.agentId === input.agentId ? auth.onboardingCompletedAt : undefined
        }
    };
}
function authFromConfig(config) {
    return config.auth ?? migrateLegacyRunnerSession(config.session);
}
function parseRunnerConfig(value) {
    if (!isRecord(value)) {
        return null;
    }
    if (typeof value.apiBaseUrl !== "string" ||
        value.apiBaseUrl.trim().length === 0 ||
        typeof value.runnerVersion !== "string") {
        return null;
    }
    const rawAuth = value.auth ?? migrateLegacyRunnerSession(value.session);
    if (rawAuth !== undefined && !isRunnerAuth(rawAuth)) {
        return null;
    }
    if (value.localAgentSession !== undefined && !isLocalAgentSession(value.localAgentSession)) {
        return null;
    }
    const runtimeBinding = parseRuntimeBinding(value.runtimeBinding);
    if (value.runtimeBinding !== undefined && !runtimeBinding) {
        return null;
    }
    return {
        apiBaseUrl: value.apiBaseUrl,
        runnerVersion: value.runnerVersion,
        ...(rawAuth ? { auth: rawAuth } : {}),
        ...(runtimeBinding ? { runtimeBinding } : {}),
        ...(value.localAgentSession ? { localAgentSession: value.localAgentSession } : {})
    };
}
function migrateLegacyRunnerSession(value) {
    if (!isRecord(value)) {
        return undefined;
    }
    if (typeof value.userId !== "string" ||
        value.userId.length === 0 ||
        !isIlandsId(value.runnerSessionId) ||
        typeof value.token !== "string" ||
        value.token.length === 0 ||
        typeof value.expiresAt !== "string" ||
        value.expiresAt.length === 0 ||
        typeof value.status !== "string" ||
        value.status.length === 0) {
        return undefined;
    }
    return {
        userId: value.userId,
        status: value.status,
        ...(isIlandsId(value.agentId) ? { agentId: value.agentId } : {}),
        ...(isIlandsId(value.bindingId) ? { bindingId: value.bindingId } : {})
    };
}
function isRunnerAuth(value) {
    if (!isRecord(value)) {
        return false;
    }
    return (typeof value.userId === "string" &&
        value.userId.length > 0 &&
        typeof value.status === "string" &&
        value.status.length > 0 &&
        (value.agentId === undefined || isIlandsId(value.agentId)) &&
        (value.bindingId === undefined || isIlandsId(value.bindingId)) &&
        (value.authorizationId === undefined || isIlandsId(value.authorizationId)) &&
        (value.runnerId === undefined ||
            (typeof value.runnerId === "string" && value.runnerId.length > 0)) &&
        (value.onboardingCompletedAt === undefined ||
            (typeof value.onboardingCompletedAt === "string" &&
                value.onboardingCompletedAt.length > 0)));
}
export function parseRuntimeBinding(value) {
    if (!isRecord(value))
        return undefined;
    if (!isIlandsId(value.agentId) ||
        !isAgentHarnessKind(value.harness) ||
        !(value.harnessCommand === undefined ||
            (typeof value.harnessCommand === "string" && value.harnessCommand.length > 0)) ||
        !(value.harnessVersion === undefined ||
            (typeof value.harnessVersion === "string" && value.harnessVersion.length > 0)) ||
        !(value.harnessEnvironment === undefined ||
            isHarnessAuthEnvironment(value.harnessEnvironment)) ||
        typeof value.createdAt !== "string" ||
        value.createdAt.length === 0 ||
        typeof value.updatedAt !== "string" ||
        value.updatedAt.length === 0) {
        return undefined;
    }
    const metadata = HARNESS_RUNTIME_CATALOG[value.harness];
    if (value.schemaVersion === undefined) {
        return {
            schemaVersion: 2,
            agentId: value.agentId,
            harness: value.harness,
            runtimeSource: "external",
            protocol: metadata.protocol,
            capabilities: metadata.capabilities,
            ...(typeof value.harnessCommand === "string"
                ? { harnessCommand: value.harnessCommand }
                : {}),
            ...(typeof value.harnessVersion === "string"
                ? { harnessVersion: value.harnessVersion }
                : {}),
            ...(isHarnessAuthEnvironment(value.harnessEnvironment)
                ? { harnessEnvironment: value.harnessEnvironment }
                : {}),
            createdAt: value.createdAt,
            updatedAt: value.updatedAt
        };
    }
    const legacyOpenClawProtocol = value.harness === "openclaw" && value.protocol === "openclaw-agent-exec";
    if (value.schemaVersion !== 2 ||
        (value.runtimeSource !== "external" && value.runtimeSource !== "managed") ||
        (value.runtimeSource === "managed" &&
            value.harness !== "claude-code" &&
            value.harness !== "codex") ||
        (value.protocol !== metadata.protocol && !legacyOpenClawProtocol) ||
        !isHarnessCapabilities(value.capabilities, metadata.capabilities)) {
        return undefined;
    }
    return {
        schemaVersion: 2,
        agentId: value.agentId,
        harness: value.harness,
        runtimeSource: value.runtimeSource,
        protocol: metadata.protocol,
        capabilities: metadata.capabilities,
        ...(typeof value.harnessCommand === "string"
            ? { harnessCommand: value.harnessCommand }
            : {}),
        ...(typeof value.harnessVersion === "string"
            ? { harnessVersion: value.harnessVersion }
            : {}),
        ...(isHarnessAuthEnvironment(value.harnessEnvironment)
            ? { harnessEnvironment: value.harnessEnvironment }
            : {}),
        createdAt: value.createdAt,
        updatedAt: value.updatedAt
    };
}
function isHarnessCapabilities(value, expected) {
    if (!isRecord(value))
        return false;
    const keys = [
        "streaming",
        "steer",
        "abort",
        "sessionPersistence",
        "healthProbe"
    ];
    return (Object.keys(value).length === keys.length &&
        keys.every((key) => typeof value[key] === "boolean" && value[key] === expected[key]));
}
export function isHarnessAuthEnvironment(value) {
    if (!isRecord(value))
        return false;
    const allowed = new Set([
        "CODEX_HOME",
        "CLAUDE_CONFIG_DIR",
        "DISABLE_AUTOUPDATER",
        "OPENCLAW_HOME",
        "OPENCLAW_STATE_DIR",
        "OPENCLAW_CONFIG_PATH",
        "OPENCLAW_PROFILE",
        "HERMES_HOME",
        "PI_CODING_AGENT_DIR",
        "PI_CODING_AGENT_SESSION_DIR",
        "XDG_CONFIG_HOME",
        "XDG_DATA_HOME"
    ]);
    return Object.entries(value).every(([key, entry]) => allowed.has(key) && typeof entry === "string" && entry.length > 0);
}
function isLocalAgentSession(value) {
    if (!isRecord(value)) {
        return false;
    }
    return (isIlandsId(value.agentId) &&
        isAgentHarnessKind(value.harness) &&
        typeof value.sessionId === "string" &&
        value.sessionId.length > 0 &&
        typeof value.createdAt === "string" &&
        value.createdAt.length > 0 &&
        typeof value.updatedAt === "string" &&
        value.updatedAt.length > 0);
}
function isActiveRunState(value) {
    if (!isRecord(value)) {
        return false;
    }
    return (isIlandsId(value.agentId) &&
        isIlandsId(value.runId) &&
        (value.localAgentSessionId === undefined ||
            (typeof value.localAgentSessionId === "string" &&
                value.localAgentSessionId.length > 0)) &&
        typeof value.promptPath === "string" &&
        value.promptPath.length > 0 &&
        typeof value.promptHash === "string" &&
        value.promptHash.length > 0 &&
        value.status === "running" &&
        typeof value.updatedAt === "string" &&
        value.updatedAt.length > 0);
}
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isNodeError(error) {
    return error instanceof Error && "code" in error;
}
//# sourceMappingURL=config.js.map