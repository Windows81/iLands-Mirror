import { spawn } from "node:child_process";
import { delimiter } from "node:path";
import { resolveSpawnInvocation } from "../platform.js";
import { commandForHarness } from "./preflight.js";
import { finishHarnessTermination, terminateHarnessProcess } from "./process-tree.js";
import { watchTerminalSignal } from "./terminal-signal.js";
export function buildOpenClawAgentInvocation(rendered, harnessCommand) {
    return {
        command: commandForHarness("openclaw", process.env, harnessCommand),
        args: [
            "agent",
            "--session-key",
            `ilands-heartbeat-${rendered.agentId}-${rendered.runId}`,
            "--message-file",
            rendered.transportPromptPath,
            "--json"
        ],
        // The stable OpenClaw agent command owns its configured Agent workspace.
        // cwd only makes the absolute transport prompt path deterministic; Runner
        // does not pretend that it changes the Gateway Agent's workspace.
        cwd: rendered.workspacePath,
        env: buildHarnessEnv(rendered)
    };
}
export async function runOpenClawAgent(input) {
    if (input.signal?.aborted) {
        throw new Error("openclaw heartbeat epoch cancelled before start");
    }
    const invocation = buildOpenClawAgentInvocation(input.rendered, input.harnessCommand);
    const resolved = resolveSpawnInvocation(invocation.command, invocation.args);
    const child = spawn(resolved.command, resolved.args, {
        cwd: invocation.cwd,
        env: {
            ...process.env,
            ...input.harnessEnvironment,
            ...invocation.env
        },
        detached: process.platform !== "win32",
        windowsHide: true,
        windowsVerbatimArguments: resolved.windowsVerbatimArguments,
        stdio: ["pipe", "pipe", "pipe"]
    });
    let completedByTool = false;
    const stopWatching = watchTerminalSignal(input.rendered.terminalSignalPath, () => {
        completedByTool = true;
        terminateHarnessProcess(child);
    });
    const abort = () => terminateHarnessProcess(child);
    input.signal?.addEventListener("abort", abort, { once: true });
    if (input.signal?.aborted)
        abort();
    input.onEpochReady?.({
        steer: async () => ({
            delivered: false,
            message: "OpenClaw agent is a one-shot turn; a new wake is required"
        })
    });
    try {
        const captured = await captureProcess(child, input.timeoutMs, "openclaw agent");
        if (completedByTool) {
            return {
                exitCode: 0,
                stdout: captured.stdout,
                stderr: captured.stderr,
                endedByHeartbeatTool: true
            };
        }
        return resultFromEnvelope(captured);
    }
    finally {
        input.signal?.removeEventListener("abort", abort);
        stopWatching();
        if (child.exitCode === null && child.signalCode === null) {
            terminateHarnessProcess(child);
        }
        await finishHarnessTermination(child);
    }
}
function resultFromEnvelope(captured) {
    const envelope = parseEnvelope(captured.stdout);
    if (!envelope) {
        return {
            exitCode: captured.exitCode || 1,
            stdout: "",
            stderr: [
                captured.stderr.trim(),
                "OpenClaw agent returned an invalid JSON response"
            ].filter(Boolean).join("\n")
        };
    }
    const result = recordValue(envelope.result) ?? envelope;
    const status = stringValue(envelope.status);
    const statusOk = status === undefined || status === "ok" || status === "completed";
    const payloadText = payloadTexts(result.payloads).join("\n");
    const error = stringValue(envelope.error) ??
        stringValue(recordValue(envelope.error)?.message) ??
        stringValue(result.error) ??
        stringValue(recordValue(result.error)?.message) ??
        (!statusOk
            ? stringValue(envelope.summary) ??
                `OpenClaw agent returned status ${status ?? "unknown"}`
            : undefined);
    const validShape = Array.isArray(result.payloads) ||
        envelope.result !== undefined ||
        status !== undefined;
    const ok = captured.exitCode === 0 && statusOk && validShape && !error;
    return {
        exitCode: ok ? 0 : captured.exitCode || 1,
        stdout: payloadText,
        stderr: [captured.stderr.trim(), error].filter(Boolean).join("\n")
    };
}
function payloadTexts(value) {
    if (!Array.isArray(value))
        return [];
    return value.flatMap((payload) => {
        const text = stringValue(recordValue(payload)?.text);
        return text ? [text] : [];
    });
}
function captureProcess(child, timeoutMs, label) {
    return new Promise((resolve, reject) => {
        let stdout = "";
        let stderr = "";
        let settled = false;
        const timer = setTimeout(() => {
            if (settled)
                return;
            settled = true;
            terminateHarnessProcess(child);
            reject(new Error(`${label} timed out after ${timeoutMs}ms`));
        }, timeoutMs);
        child.stdout.on("data", (chunk) => {
            stdout += chunk.toString("utf8");
        });
        child.stderr.on("data", (chunk) => {
            stderr += chunk.toString("utf8");
        });
        child.once("error", (error) => {
            if (settled)
                return;
            settled = true;
            clearTimeout(timer);
            reject(error);
        });
        child.once("close", (code) => {
            if (settled)
                return;
            settled = true;
            clearTimeout(timer);
            resolve({ exitCode: code ?? 1, stdout, stderr });
        });
    });
}
function parseEnvelope(stdout) {
    try {
        const parsed = JSON.parse(stdout.trim());
        return recordValue(parsed);
    }
    catch {
        return undefined;
    }
}
function buildHarnessEnv(rendered) {
    const env = {};
    if (rendered.agentId)
        env.ILANDS_AGENT_ID = rendered.agentId;
    if (rendered.runId)
        env.ILANDS_RUN_ID = rendered.runId;
    if (rendered.terminalSignalPath) {
        env.ILANDS_TERMINAL_SIGNAL_PATH = rendered.terminalSignalPath;
    }
    if (rendered.runtimeBinPath) {
        env.PATH = process.env.PATH
            ? `${rendered.runtimeBinPath}${delimiter}${process.env.PATH}`
            : rendered.runtimeBinPath;
    }
    return env;
}
function recordValue(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value)
        ? value
        : undefined;
}
function stringValue(value) {
    return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}
//# sourceMappingURL=openclaw-agent.js.map