import { randomUUID } from "node:crypto";
import { readFile, rename, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { resolveRunnerHome, RUNNER_VERSION } from "./config.js";
import { isIlandsId } from "./ids.js";
import { ensurePrivateDirectory, ensurePrivateFileMode, writePrivateFile, } from "./private-files.js";
import { isAgentHarnessKind } from "./types.js";
import { isHarnessRuntimeIssueCode } from "./runtime-issues.js";
const DAEMON_STATUS_FILE = "daemon-status.json";
export function daemonStatusPathForAgent(agentId, runnerHome = resolveRunnerHome()) {
    return join(runnerHome, "agents", agentId, DAEMON_STATUS_FILE);
}
export async function loadDaemonStatus(agentId, runnerHome = resolveRunnerHome()) {
    const path = daemonStatusPathForAgent(agentId, runnerHome);
    try {
        const parsed = JSON.parse(await readFile(path, "utf8"));
        if (!isDaemonStatus(parsed) || parsed.agentId !== agentId) {
            throw new Error(`Invalid daemon status at ${path}`);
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
export async function clearDaemonStatus(agentId, runnerHome = resolveRunnerHome()) {
    try {
        await unlink(daemonStatusPathForAgent(agentId, runnerHome));
    }
    catch (error) {
        if (!(isNodeError(error) && error.code === "ENOENT")) {
            throw error;
        }
    }
}
export function createDaemonStatusTracker(input) {
    const now = input.now ?? (() => new Date());
    const startedAt = now().toISOString();
    const previousStatus = input.previousStatus?.harness === input.harness
        ? input.previousStatus
        : undefined;
    let harnessAuthIncidentOpen = previousStatus?.harnessAuthIncidentOpen ??
        previousStatus?.state === "harness_auth_required";
    let runnerAuthIncidentOpen = previousStatus?.runnerAuthIncidentOpen ??
        previousStatus?.state === "auth_required";
    let current = {
        ...previousStatus,
        schemaVersion: 1,
        agentId: input.agentId,
        harness: input.harness,
        runnerVersion: input.runnerVersion ?? RUNNER_VERSION,
        pid: input.pid ?? process.pid,
        state: "starting",
        startedAt,
        updatedAt: startedAt,
        harnessAuthIncidentOpen,
        runnerAuthIncidentOpen,
    };
    let pending = Promise.resolve();
    return {
        update(update) {
            const previous = current;
            const harnessAuthIncidentStarted = update.state === "harness_auth_required" && !harnessAuthIncidentOpen;
            const harnessAuthIncidentRecovered = update.state === "connected" &&
                update.lastRunStatus !== undefined &&
                harnessAuthIncidentOpen;
            const runnerAuthIncidentStarted = update.state === "auth_required" && !runnerAuthIncidentOpen;
            const runnerAuthIncidentRecovered = update.state === "connected" && runnerAuthIncidentOpen;
            if (update.state === "harness_auth_required") {
                harnessAuthIncidentOpen = true;
            }
            else if (update.state === "connected" &&
                update.lastRunStatus !== undefined) {
                // A completed invocation, or a non-auth failure returned by the real
                // provider, proves the selected harness credential is usable again.
                harnessAuthIncidentOpen = false;
            }
            if (update.state === "auth_required") {
                runnerAuthIncidentOpen = true;
            }
            else if (update.state === "connected") {
                // Opening runner-live proves that the Runner obtained a fresh Device
                // Auth ticket. This is the authoritative local recovery boundary.
                runnerAuthIncidentOpen = false;
            }
            const runnerAuthReason = update.state === "auth_required"
                ? update.runnerAuthReason ?? current.runnerAuthReason
                : runnerAuthIncidentRecovered
                    ? undefined
                    : current.runnerAuthReason;
            const snapshot = {
                ...current,
                ...update,
                updatedAt: now().toISOString(),
                harnessAuthIncidentOpen,
                runnerAuthIncidentOpen,
                runnerAuthReason,
            };
            current = snapshot;
            const write = async () => {
                await saveDaemonStatus(snapshot, input.runnerHome);
                await input.onTransition?.({
                    previous,
                    current: snapshot,
                    harnessAuthIncidentStarted,
                    harnessAuthIncidentRecovered,
                    runnerAuthIncidentStarted,
                    runnerAuthIncidentRecovered,
                });
            };
            pending = pending.then(write, write);
            return pending.then(() => snapshot);
        },
    };
}
async function saveDaemonStatus(status, runnerHome = resolveRunnerHome()) {
    const path = daemonStatusPathForAgent(status.agentId, runnerHome);
    await ensurePrivateDirectory(dirname(path));
    const tempPath = `${path}.${process.pid}.${randomUUID()}.tmp`;
    try {
        await writePrivateFile(tempPath, `${JSON.stringify(status, null, 2)}\n`);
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
function isDaemonStatus(value) {
    if (!isRecord(value)) {
        return false;
    }
    return (value.schemaVersion === 1 &&
        isIlandsId(value.agentId) &&
        isAgentHarnessKind(value.harness) &&
        optionalString(value.runnerVersion) &&
        typeof value.pid === "number" &&
        Number.isSafeInteger(value.pid) &&
        value.pid > 0 &&
        isDaemonLifecycleState(value.state) &&
        isNonEmptyString(value.startedAt) &&
        isNonEmptyString(value.updatedAt) &&
        optionalString(value.connectedAt) &&
        optionalString(value.lastHeartbeatAt) &&
        (value.lastRunId === undefined || isIlandsId(value.lastRunId)) &&
        (value.lastRunStatus === undefined ||
            value.lastRunStatus === "completed" ||
            value.lastRunStatus === "failed") &&
        optionalString(value.lastError) &&
        (value.harnessAuthIncidentOpen === undefined ||
            typeof value.harnessAuthIncidentOpen === "boolean") &&
        (value.runnerAuthIncidentOpen === undefined ||
            typeof value.runnerAuthIncidentOpen === "boolean") &&
        (value.runnerAuthReason === undefined ||
            value.runnerAuthReason === "credentials_missing_or_inaccessible" ||
            value.runnerAuthReason === "refresh_credential_missing_or_inaccessible" ||
            value.runnerAuthReason === "refresh_rejected" ||
            value.runnerAuthReason === "refresh_token_expired" ||
            value.runnerAuthReason === "refresh_state_diverged" ||
            value.runnerAuthReason === "signed_refresh_proof_required" ||
            value.runnerAuthReason === "device_proof_rejected"));
}
function isDaemonLifecycleState(value) {
    return (value === "starting" ||
        value === "connected" ||
        value === "disconnected" ||
        value === "heartbeat_running" ||
        value === "auth_required" ||
        isHarnessRuntimeIssueCode(value) ||
        value === "failed");
}
function optionalString(value) {
    return value === undefined || isNonEmptyString(value);
}
function isNonEmptyString(value) {
    return typeof value === "string" && value.length > 0;
}
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isNodeError(error) {
    return error instanceof Error && "code" in error;
}
//# sourceMappingURL=daemon-status.js.map