import { spawn } from "node:child_process";
import { delimiter } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { resolveSpawnInvocation } from "../platform.js";
import { commandForHarness } from "./preflight.js";
import { finishHarnessTermination, terminateHarnessProcess } from "./process-tree.js";
import { watchTerminalSignal } from "./terminal-signal.js";
export function buildPiRpcInvocation(rendered, _existingSessionId, harnessCommand) {
    const args = ["--mode", "rpc", "--no-session"];
    if (rendered.systemPromptText) {
        args.push("--system-prompt", rendered.systemPromptText);
    }
    return {
        command: commandForHarness("pi", process.env, harnessCommand),
        args,
        cwd: rendered.workspacePath,
        env: buildHarnessEnv(rendered)
    };
}
export async function runPiRpc(input) {
    if (input.signal?.aborted) {
        throw new Error("pi heartbeat epoch cancelled before start");
    }
    const invocation = buildPiRpcInvocation(input.rendered, undefined, input.harnessCommand);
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
    const session = new PiRpcSession(child, input.rendered, input.onEpochReady);
    const stopWatching = watchTerminalSignal(input.rendered.terminalSignalPath, () => session.completeByTerminalTool());
    const abort = () => session.cancel();
    input.signal?.addEventListener("abort", abort, { once: true });
    if (input.signal?.aborted)
        abort();
    try {
        return await withTimeout(session.run(), input.timeoutMs, () => session.cancel());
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
class PiRpcSession {
    child;
    rendered;
    onEpochReady;
    requestNumber = 0;
    pending = new Map();
    stderr = "";
    sessionId;
    output = "";
    terminalFailure;
    settled = false;
    resolveResult;
    rejectResult;
    constructor(child, rendered, onEpochReady) {
        this.child = child;
        this.rendered = rendered;
        this.onEpochReady = onEpochReady;
        // Pi RPC requires strict LF-delimited JSONL. Node readline also treats
        // U+2028/U+2029 inside valid JSON strings as record delimiters, so use the
        // protocol's byte-safe framing algorithm instead.
        attachStrictJsonlReader(child.stdout, (line) => this.handleLine(line));
        child.stderr.on("data", (chunk) => {
            this.stderr += chunk.toString("utf8");
        });
        child.on("error", (error) => this.fail(error));
        child.on("close", (code) => {
            if (!this.settled) {
                this.fail(new Error(`pi RPC exited before agent_settled (${code ?? "signal"})`));
            }
        });
    }
    async run() {
        const result = new Promise((resolve, reject) => {
            this.resolveResult = resolve;
            this.rejectResult = reject;
        });
        const state = await this.request("get_state");
        this.sessionId =
            stringValue(recordValue(state.data)?.sessionId) ??
                stringValue(recordValue(state.state)?.sessionId);
        await this.request("prompt", { message: this.rendered.promptText });
        this.onEpochReady?.({ steer: (text) => this.steer(text) });
        return result;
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
            stdout: this.output,
            stderr: this.stderr.trim(),
            endedByHeartbeatTool: true,
            ...(this.sessionId ? { sessionId: this.sessionId } : {})
        });
        this.write({ type: "abort" });
    }
    cancel() {
        if (!this.child.stdin.destroyed)
            this.write({ type: "abort" });
        terminateHarnessProcess(this.child);
    }
    async steer(text) {
        if (this.settled || this.child.stdin.destroyed) {
            return { delivered: false, message: "pi heartbeat turn is not active" };
        }
        try {
            await this.request("steer", { message: text });
            return { delivered: true };
        }
        catch (error) {
            return {
                delivered: false,
                message: error instanceof Error ? error.message : String(error)
            };
        }
    }
    handleLine(line) {
        let message;
        try {
            message = JSON.parse(line);
        }
        catch {
            return;
        }
        const id = stringValue(message.id);
        if (id && this.pending.has(id)) {
            const pending = this.pending.get(id);
            this.pending.delete(id);
            if (message.success === false) {
                pending?.reject(new Error(stringValue(message.error) ?? `pi RPC request ${id} failed`));
            }
            else {
                pending?.resolve(message);
            }
            return;
        }
        const type = stringValue(message.type);
        if (type === "extension_ui_request") {
            this.cancelUnsupportedDialog(message);
            return;
        }
        if (type === "message_end") {
            this.captureAssistantTerminalState(message);
            return;
        }
        if (type === "auto_retry_end" && message.success === false) {
            this.terminalFailure =
                stringValue(message.finalError) ?? "Pi exhausted its automatic retries";
            return;
        }
        if (type !== "agent_settled" || this.settled)
            return;
        void this.finishAfterSettled();
    }
    cancelUnsupportedDialog(message) {
        const id = stringValue(message.id);
        const method = stringValue(message.method);
        if (!id || !method || !["select", "confirm", "input", "editor"].includes(method)) {
            return;
        }
        // Runner heartbeats are unattended. Pi documents these four methods as
        // blocking until the RPC client responds; cancellation prevents a user
        // extension from hanging the daemon while never granting a permission or
        // inventing an onboarding answer on the user's behalf.
        this.write({ type: "extension_ui_response", id, cancelled: true });
    }
    captureAssistantTerminalState(message) {
        const assistant = recordValue(message.message);
        if (stringValue(assistant?.role) !== "assistant")
            return;
        const stopReason = stringValue(assistant?.stopReason);
        if (stopReason === "error" || stopReason === "aborted") {
            this.terminalFailure =
                stringValue(assistant?.errorMessage) ?? `Pi assistant stopped with ${stopReason}`;
            return;
        }
        // A successful retry emits a later authoritative assistant message.
        this.terminalFailure = undefined;
    }
    async finishAfterSettled() {
        try {
            const response = await this.request("get_last_assistant_text");
            this.output =
                stringValue(response.data) ??
                    stringValue(recordValue(response.data)?.text) ??
                    stringValue(response.text) ??
                    "";
            if (this.settled)
                return;
            this.settled = true;
            this.resolveResult?.({
                exitCode: this.terminalFailure ? 1 : 0,
                stdout: this.output,
                stderr: [this.stderr.trim(), this.terminalFailure]
                    .filter((value) => Boolean(value))
                    .join("\n"),
                ...(this.sessionId ? { sessionId: this.sessionId } : {})
            });
        }
        catch (error) {
            this.fail(error instanceof Error ? error : new Error(String(error)));
        }
    }
    request(type, fields = {}) {
        const id = `ilands-${++this.requestNumber}`;
        return new Promise((resolve, reject) => {
            this.pending.set(id, { resolve, reject });
            this.write({ id, type, ...fields });
        });
    }
    write(message) {
        this.child.stdin.write(`${JSON.stringify(message)}\n`);
    }
    fail(error) {
        if (this.settled)
            return;
        this.settled = true;
        for (const pending of this.pending.values())
            pending.reject(error);
        this.pending.clear();
        this.rejectResult?.(error);
    }
}
function attachStrictJsonlReader(stream, onLine) {
    const decoder = new StringDecoder("utf8");
    let buffer = "";
    stream.on("data", (chunk) => {
        buffer += typeof chunk === "string" ? chunk : decoder.write(chunk);
        while (true) {
            const newlineIndex = buffer.indexOf("\n");
            if (newlineIndex === -1)
                break;
            let line = buffer.slice(0, newlineIndex);
            buffer = buffer.slice(newlineIndex + 1);
            if (line.endsWith("\r"))
                line = line.slice(0, -1);
            onLine(line);
        }
    });
    stream.on("end", () => {
        buffer += decoder.end();
        if (buffer.length > 0) {
            onLine(buffer.endsWith("\r") ? buffer.slice(0, -1) : buffer);
        }
    });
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
async function withTimeout(promise, timeoutMs, onTimeout) {
    let timer;
    const timeout = new Promise((_resolve, reject) => {
        timer = setTimeout(() => {
            onTimeout();
            reject(new Error(`pi RPC timed out after ${timeoutMs}ms`));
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
//# sourceMappingURL=pi-rpc.js.map