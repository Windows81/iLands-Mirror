import { spawn } from "node:child_process";
import { delimiter } from "node:path";
import { createInterface } from "node:readline";
import { resolveSpawnInvocation } from "../platform.js";
import { commandForHarness } from "./preflight.js";
import { finishHarnessTermination, terminateHarnessProcess } from "./process-tree.js";
import { watchTerminalSignal } from "./terminal-signal.js";
export function buildClaudeStreamInvocation(rendered, harnessCommand) {
    const args = [
        "-p",
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--replay-user-messages",
        "--verbose",
        "--no-session-persistence",
        "--permission-mode",
        "dontAsk"
    ];
    if (rendered.systemPromptText) {
        args.push("--system-prompt", rendered.systemPromptText);
    }
    else {
        args.push("--append-system-prompt-file", rendered.instructionsPath);
    }
    if (rendered.mcpConfigPath) {
        args.push("--mcp-config", rendered.mcpConfigPath, "--strict-mcp-config");
    }
    if (rendered.claudeSettingsPath) {
        args.push("--settings", rendered.claudeSettingsPath);
    }
    return {
        command: commandForHarness("claude-code", process.env, harnessCommand),
        args,
        cwd: rendered.workspacePath,
        env: buildClaudeEnv(rendered)
    };
}
export async function runClaudeStream(input) {
    if (input.signal?.aborted) {
        throw new Error("claude heartbeat epoch cancelled before start");
    }
    const invocation = buildClaudeStreamInvocation(input.rendered, input.harnessCommand);
    const spawnInvocation = resolveSpawnInvocation(invocation.command, invocation.args);
    const child = spawn(spawnInvocation.command, spawnInvocation.args, {
        cwd: invocation.cwd,
        env: {
            ...process.env,
            ...input.harnessEnvironment,
            ...invocation.env
        },
        detached: process.platform !== "win32",
        windowsHide: true,
        windowsVerbatimArguments: spawnInvocation.windowsVerbatimArguments,
        stdio: ["pipe", "pipe", "pipe"]
    });
    const session = new ClaudeStreamSession(child, input.rendered.promptText, input.onEpochReady);
    const stopWatching = watchTerminalSignal(input.rendered.terminalSignalPath, () => session.completeByTerminalTool());
    const abort = () => {
        terminateHarnessProcess(child);
        session.cancel();
    };
    input.signal?.addEventListener("abort", abort, { once: true });
    if (input.signal?.aborted)
        abort();
    try {
        return await withTimeout(session.run(), input.timeoutMs, () => {
            terminateHarnessProcess(child);
        });
    }
    finally {
        input.signal?.removeEventListener("abort", abort);
        stopWatching();
        try {
            await session.stop();
        }
        finally {
            await finishHarnessTermination(child);
        }
    }
}
class ClaudeStreamSession {
    child;
    initialPrompt;
    onEpochReady;
    sessionId;
    stderr = "";
    settled = false;
    ready = false;
    resolveResult;
    rejectResult;
    constructor(child, initialPrompt, onEpochReady) {
        this.child = child;
        this.initialPrompt = initialPrompt;
        this.onEpochReady = onEpochReady;
        const stdout = createInterface({ input: child.stdout, crlfDelay: Infinity });
        stdout.on("line", (line) => this.handleLine(line));
        child.stderr.on("data", (chunk) => {
            this.stderr += chunk.toString("utf8");
        });
        child.on("error", (error) => this.rejectResult?.(error));
        child.on("close", (code) => {
            if (!this.settled) {
                this.rejectResult?.(new Error(`claude stream exited before result (${code ?? "signal"})`));
            }
        });
    }
    run() {
        return new Promise((resolve, reject) => {
            this.resolveResult = resolve;
            this.rejectResult = reject;
            this.writeUserMessage(this.initialPrompt);
        });
    }
    async stop() {
        if (!this.child.stdin.destroyed)
            this.child.stdin.end();
        if (this.child.exitCode !== null || this.child.signalCode !== null)
            return;
        await new Promise((resolve) => {
            const timer = setTimeout(() => {
                terminateHarnessProcess(this.child);
                resolve();
            }, 1_000);
            this.child.once("close", () => {
                clearTimeout(timer);
                resolve();
            });
        });
    }
    completeByTerminalTool() {
        if (this.settled)
            return;
        this.settled = true;
        this.resolveResult?.({
            exitCode: 0,
            stdout: "",
            stderr: this.stderr.trim(),
            endedByHeartbeatTool: true,
            ...(this.sessionId ? { sessionId: this.sessionId } : {})
        });
        terminateHarnessProcess(this.child);
    }
    cancel() {
        if (this.settled)
            return;
        terminateHarnessProcess(this.child);
    }
    handleLine(line) {
        let message;
        try {
            message = JSON.parse(line);
        }
        catch {
            return;
        }
        const type = stringValue(message.type);
        const subtype = stringValue(message.subtype);
        const sessionId = stringValue(message.session_id) ?? stringValue(message.sessionId);
        if (sessionId)
            this.sessionId = sessionId;
        if (type === "system" && subtype === "init" && !this.ready) {
            this.ready = true;
            this.onEpochReady?.({ steer: (text) => this.steer(text) });
            return;
        }
        if (type !== "result")
            return;
        this.settled = true;
        const isError = message.is_error === true || subtype === "error";
        const result = stringValue(message.result) ?? "";
        this.resolveResult?.({
            exitCode: isError ? 1 : 0,
            stdout: result,
            stderr: this.stderr.trim(),
            ...(this.sessionId ? { sessionId: this.sessionId } : {})
        });
    }
    async steer(text) {
        if (!this.ready || this.settled || this.child.stdin.destroyed) {
            return { delivered: false, message: "claude heartbeat turn is not active" };
        }
        try {
            this.writeUserMessage(text);
            return { delivered: true };
        }
        catch (error) {
            return {
                delivered: false,
                message: error instanceof Error ? error.message : String(error)
            };
        }
    }
    writeUserMessage(text) {
        this.child.stdin.write(`${JSON.stringify({
            type: "user",
            message: {
                role: "user",
                content: [{ type: "text", text }]
            }
        })}\n`);
    }
}
function buildClaudeEnv(rendered) {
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
function stringValue(value) {
    return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}
async function withTimeout(promise, timeoutMs, onTimeout) {
    let timer;
    const timeout = new Promise((_resolve, reject) => {
        timer = setTimeout(() => {
            onTimeout();
            reject(new Error(`claude stream timed out after ${timeoutMs}ms`));
        }, timeoutMs);
    });
    try {
        return await Promise.race([promise, timeout]);
    }
    finally {
        if (timer)
            clearTimeout(timer);
    }
}
//# sourceMappingURL=claude-stream.js.map