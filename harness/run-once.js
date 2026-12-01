import { unlink } from "node:fs/promises";
import { join } from "node:path";
import { loadRunnerConfig, saveAgentBinding, saveRunnerConfig, upsertLocalAgentSession } from "../config.js";
import { ensurePrivateDirectory, writePrivateFile } from "../private-files.js";
import { invokeRenderedHarness } from "./adapters.js";
import { renderRunPrompt } from "./prompt.js";
export async function runDirectPayload(input) {
    throwIfAborted(input.signal);
    const config = await loadRunnerConfig();
    const existingLocalAgentSession = localAgentSessionForAgent(config, input.agentId);
    const runtimeBinding = runtimeBindingForAgent(config, input.agentId);
    const harness = resolveHarness(input.harness, runtimeBinding, existingLocalAgentSession);
    const rendered = await renderRunPrompt({
        agentId: input.agentId,
        runId: input.runId,
        harness,
        payload: input.payload
    });
    await writeRunLedger({
        rendered,
        agentId: input.agentId,
        runId: input.runId,
        harness,
        status: "running",
        serverStatus: "live"
    });
    await writeActiveRunState({
        rendered,
        agentId: input.agentId,
        runId: input.runId,
        promptPath: rendered.promptPath,
        promptHash: rendered.promptHash,
        status: "running"
    });
    try {
        throwIfAborted(input.signal);
        const harnessResult = await invokeRenderedHarness({
            harness,
            harnessCommand: runtimeBinding?.harnessCommand,
            harnessEnvironment: runtimeBinding?.harnessEnvironment,
            rendered,
            signal: input.signal,
            onEpochReady: input.onEpochReady,
            timeoutMs: 10 * 60 * 1000
        });
        if (harnessResult.localAgentSessionId) {
            const latestConfig = await loadRunnerConfig();
            await saveAgentBinding(latestConfig, {
                agentId: input.agentId,
                harness,
                sessionId: harnessResult.localAgentSessionId
            });
            await saveRunnerConfig(upsertLocalAgentSession(latestConfig, {
                agentId: input.agentId,
                harness,
                sessionId: harnessResult.localAgentSessionId
            }));
        }
        const status = harnessResult.exitCode === 0 ? "completed" : "failed";
        await writeRunLedger({
            rendered,
            agentId: input.agentId,
            runId: input.runId,
            harness,
            localAgentSessionId: harnessResult.localAgentSessionId,
            status,
            serverStatus: "live",
            error: status === "failed" ? harnessResult.stderr : undefined
        });
        await clearActiveRunState(rendered);
        return {
            agentId: input.agentId,
            runId: input.runId,
            harness,
            status,
            harnessResult
        };
    }
    catch (error) {
        await writeRunLedger({
            rendered,
            agentId: input.agentId,
            runId: input.runId,
            harness,
            status: "failed",
            serverStatus: "live",
            error: error instanceof Error ? error.message : String(error)
        });
        await clearActiveRunState(rendered);
        throw error;
    }
}
function throwIfAborted(signal) {
    if (signal?.aborted) {
        throw new Error("heartbeat epoch cancelled");
    }
}
async function writeActiveRunState(input) {
    const path = activeRunPath(input.rendered);
    await writePrivateFile(path, `${JSON.stringify({
        agentId: input.agentId,
        runId: input.runId,
        localAgentSessionId: input.localAgentSessionId,
        promptPath: input.promptPath,
        promptHash: input.promptHash,
        status: input.status,
        updatedAt: new Date().toISOString()
    }, null, 2)}\n`);
}
async function clearActiveRunState(rendered) {
    await unlinkIfExists(activeRunPath(rendered));
}
async function unlinkIfExists(path) {
    try {
        await unlink(path);
    }
    catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) {
            throw error;
        }
    }
}
function activeRunPath(rendered) {
    return join(rendered.workspacePath, "active-run.json");
}
async function writeRunLedger(input) {
    const runsDir = join(input.rendered.workspacePath, "runs");
    await ensurePrivateDirectory(runsDir);
    const path = join(runsDir, `run_${input.runId}.json`);
    await writePrivateFile(path, `${JSON.stringify({
        agentId: input.agentId,
        runId: input.runId,
        harness: input.harness,
        localAgentSessionId: input.localAgentSessionId,
        promptPath: input.rendered.promptPath,
        promptHash: input.rendered.promptHash,
        status: input.status,
        serverStatus: input.serverStatus,
        error: input.error
    }, null, 2)}\n`);
}
function localAgentSessionForAgent(config, agentId) {
    return config.localAgentSession?.agentId === agentId
        ? config.localAgentSession
        : undefined;
}
function runtimeBindingForAgent(config, agentId) {
    return config.runtimeBinding?.agentId === agentId
        ? config.runtimeBinding
        : undefined;
}
function resolveHarness(requested, runtimeBinding, existingLocalAgentSession) {
    const configuredHarness = runtimeBinding?.harness ?? existingLocalAgentSession?.harness;
    if (requested !== undefined &&
        configuredHarness !== undefined &&
        requested !== configuredHarness) {
        throw new Error(`Agent runtime is bound to ${configuredHarness}; cannot switch to ${requested} without updating the runtime binding`);
    }
    const harness = requested ?? configuredHarness;
    if (harness === "claude-code" ||
        harness === "codex" ||
        harness === "openclaw" ||
        harness === "hermes" ||
        harness === "pi") {
        return harness;
    }
    throw new Error("--harness must be one of: claude-code, codex, openclaw, hermes, pi");
}
//# sourceMappingURL=run-once.js.map