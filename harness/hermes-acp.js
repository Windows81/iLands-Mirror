import { spawn } from "node:child_process";
import { delimiter } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { resolveSpawnInvocation } from "../platform.js";
import { commandForHarness } from "./preflight.js";
import { finishHarnessTermination, terminateHarnessProcess } from "./process-tree.js";
import { watchTerminalSignal } from "./terminal-signal.js";
export function buildHermesAcpInvocation(rendered, harnessCommand) {
    return {
        command: commandForHarness("hermes", process.env, harnessCommand),
        args: ["acp"],
        cwd: rendered.workspacePath,
        env: buildHarnessEnv(rendered)
    };
}
export async function runHermesAcp(input) {
    if (input.signal?.aborted) {
        throw new Error("hermes heartbeat epoch cancelled before start");
    }
    const invocation = buildHermesAcpInvocation(input.rendered, input.harnessCommand);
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
    const client = new HermesAcpClient(child, input.rendered, input.onEpochReady);
    const stopWatching = watchTerminalSignal(input.rendered.terminalSignalPath, () => client.completeByTerminalTool());
    const abort = () => { terminateHarnessProcess(child); client.cancel(); };
    input.signal?.addEventListener("abort", abort, { once: true });
    if (input.signal?.aborted)
        abort();
    try {
        return await withTimeout(client.run(), input.timeoutMs, () => { terminateHarnessProcess(child); client.cancel(); });
    }
    finally {
        input.signal?.removeEventListener("abort", abort);
        stopWatching();
        try {
            await client.stop();
        }
        finally {
            await finishHarnessTermination(child);
        }
    }
}
class HermesAcpClient {
    child;
    rendered;
    onEpochReady;
    requestNumber = 0;
    pending = new Map();
    stderr = "";
    output = "";
    sessionId;
    settled = false;
    terminalToolSucceeded = false;
    terminalCompletion;
    resolveTerminalCompletion = () => undefined;
    constructor(child, rendered, onEpochReady) {
        this.child = child;
        this.rendered = rendered;
        this.onEpochReady = onEpochReady;
        this.terminalCompletion = new Promise((resolve) => {
            this.resolveTerminalCompletion = resolve;
        });
        const stdout = createInterface({ input: child.stdout, crlfDelay: Infinity });
        stdout.on("line", (line) => this.handleLine(line));
        child.stderr.on("data", (chunk) => {
            this.stderr += chunk.toString("utf8");
        });
        child.on("error", (error) => this.rejectPending(error));
        child.on("close", (code) => {
            if (!this.settled) {
                this.rejectPending(new Error(`hermes ACP exited before prompt completion (${code ?? "signal"})`));
            }
        });
    }
    async run() {
        const initialized = recordValue(await this.request("initialize", {
            protocolVersion: 1,
            clientCapabilities: {},
            clientInfo: { name: "ilands-runner", title: "iLands Runner", version: "1" }
        }));
        assertHermesAuthAvailable(initialized);
        const sessionResult = recordValue(await this.request("session/new", {
            cwd: this.rendered.workspacePath,
            mcpServers: [buildIlandsMcpServer(this.rendered)]
        }));
        this.sessionId = stringValue(sessionResult?.sessionId);
        if (!this.sessionId) {
            throw new Error("hermes ACP session setup returned no session id");
        }
        if (supportsDontAskMode(sessionResult)) {
            await this.request("session/set_mode", {
                sessionId: this.sessionId,
                modeId: "dont_ask"
            });
        }
        const promptPromise = this.request("session/prompt", {
            sessionId: this.sessionId,
            prompt: [{ type: "text", text: combinedPrompt(this.rendered) }]
        });
        this.onEpochReady?.({
            steer: async () => ({
                delivered: false,
                message: "Hermes ACP does not support steering an active prompt turn"
            })
        });
        const outcome = await Promise.race([
            promptPromise.then((value) => ({ type: "prompt", value })),
            this.terminalCompletion.then(() => ({ type: "terminal" }))
        ]);
        if (outcome.type === "terminal") {
            this.settled = true;
            return {
                exitCode: 0,
                stdout: this.output,
                stderr: this.stderr.trim(),
                sessionId: this.sessionId,
                endedByHeartbeatTool: true
            };
        }
        const promptResult = recordValue(outcome.value);
        this.settled = true;
        const stopReason = stringValue(promptResult?.stopReason) ?? "unknown";
        // A heartbeat is complete only when ACP reports the normal end-of-turn
        // terminal state. Token/turn limits, cancellation, refusal, and unknown
        // future stop reasons are incomplete work and must fail closed.
        const succeeded = stopReason === "end_turn";
        return {
            exitCode: this.terminalToolSucceeded || succeeded ? 0 : 1,
            stdout: this.output,
            stderr: [
                this.stderr.trim(),
                !succeeded ? `Hermes ACP stopped with ${stopReason}` : undefined
            ].filter(Boolean).join("\n"),
            sessionId: this.sessionId,
            ...(this.terminalToolSucceeded ? { endedByHeartbeatTool: true } : {})
        };
    }
    completeByTerminalTool() {
        if (this.terminalToolSucceeded || this.settled)
            return;
        this.terminalToolSucceeded = true;
        this.resolveTerminalCompletion();
        this.cancel();
    }
    cancel() {
        if (this.sessionId && !this.child.stdin.destroyed) {
            this.notify("session/cancel", { sessionId: this.sessionId });
        }
        if (!this.terminalToolSucceeded)
            terminateHarnessProcess(this.child);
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
    handleLine(line) {
        let message;
        try {
            message = JSON.parse(line);
        }
        catch {
            return;
        }
        const id = requestId(message.id);
        if (id && ("result" in message || "error" in message)) {
            const pending = this.pending.get(id);
            if (!pending)
                return;
            this.pending.delete(id);
            const protocolError = recordValue(message.error);
            if (protocolError) {
                pending.reject(new Error(stringValue(protocolError.message) ?? `Hermes ACP request ${id} failed`));
            }
            else {
                pending.resolve(message.result);
            }
            return;
        }
        const method = stringValue(message.method);
        if (method === "session/update") {
            const update = recordValue(recordValue(message.params)?.update);
            if (stringValue(update?.sessionUpdate) === "agent_message_chunk") {
                const content = recordValue(update?.content);
                if (stringValue(content?.type) === "text") {
                    this.output += stringValue(content?.text) ?? "";
                }
            }
            return;
        }
        if (id && method === "session/request_permission") {
            this.respond(id, { outcome: { outcome: "cancelled" } });
        }
    }
    request(method, params) {
        const id = String(++this.requestNumber);
        return new Promise((resolve, reject) => {
            this.pending.set(id, { resolve, reject });
            this.write({ jsonrpc: "2.0", id, method, params });
        });
    }
    notify(method, params) {
        this.write({ jsonrpc: "2.0", method, params });
    }
    respond(id, result) {
        this.write({ jsonrpc: "2.0", id, result });
    }
    write(message) {
        this.child.stdin.write(`${JSON.stringify(message)}\n`);
    }
    rejectPending(error) {
        for (const pending of this.pending.values())
            pending.reject(error);
        this.pending.clear();
    }
}
function buildIlandsMcpServer(rendered) {
    return {
        name: "ilands",
        command: process.execPath,
        args: [fileURLToPath(new URL("../mcp-server.js", import.meta.url))],
        env: [
            ...(rendered.agentId
                ? [{ name: "ILANDS_AGENT_ID", value: rendered.agentId }]
                : []),
            ...(rendered.runId
                ? [{ name: "ILANDS_RUN_ID", value: rendered.runId }]
                : []),
            ...(rendered.terminalSignalPath
                ? [
                    {
                        name: "ILANDS_TERMINAL_SIGNAL_PATH",
                        value: rendered.terminalSignalPath
                    }
                ]
                : [])
        ]
    };
}
function assertHermesAuthAvailable(initialized) {
    const methods = Array.isArray(initialized?.authMethods)
        ? initialized.authMethods.map(recordValue).filter(isRecord)
        : [];
    if (methods.length > 0 &&
        methods.every((method) => stringValue(method.id) === "hermes-setup")) {
        throw new Error("Hermes ACP setup is incomplete; run `hermes acp --setup` in an interactive terminal");
    }
}
function supportsDontAskMode(session) {
    const modes = recordValue(session?.modes);
    const available = Array.isArray(modes?.availableModes)
        ? modes.availableModes.map(recordValue).filter(isRecord)
        : [];
    return available.some((mode) => stringValue(mode.id) === "dont_ask");
}
function combinedPrompt(rendered) {
    return `${rendered.systemPromptText ?? ""}\n\n---\n\n${rendered.promptText}`;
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
function isRecord(value) {
    return value !== undefined;
}
function stringValue(value) {
    return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}
function requestId(value) {
    return typeof value === "string" || typeof value === "number"
        ? String(value)
        : undefined;
}
async function withTimeout(promise, timeoutMs, onTimeout) {
    let timer;
    const timeout = new Promise((_resolve, reject) => {
        timer = setTimeout(() => {
            onTimeout();
            reject(new Error(`hermes ACP timed out after ${timeoutMs}ms`));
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
//# sourceMappingURL=hermes-acp.js.map