import { spawn } from "node:child_process";
import { delimiter } from "node:path";
import { createInterface } from "node:readline";
import { resolveSpawnInvocation } from "../platform.js";
import { executeStructuredToolCall, listStructuredTools } from "../tool-registry.js";
import { commandForHarness } from "./preflight.js";
import { finishHarnessTermination, terminateHarnessProcess } from "./process-tree.js";
import { watchTerminalSignal } from "./terminal-signal.js";
export function buildCodexAppServerInvocation(rendered, harnessCommand) {
    return {
        command: commandForHarness("codex", process.env, harnessCommand),
        args: [
            "app-server",
            "-c",
            "sandbox_workspace_write.network_access=true"
        ],
        cwd: rendered.workspacePath,
        env: buildAppServerEnv(rendered)
    };
}
export async function runCodexAppServer(input) {
    if (input.signal?.aborted) {
        throw new Error("codex heartbeat epoch cancelled before start");
    }
    const invocation = buildCodexAppServerInvocation(input.rendered, input.harnessCommand);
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
    const client = new CodexAppServerClient(child, input.rendered, input.onEpochReady);
    const stopWatching = watchTerminalSignal(input.rendered.terminalSignalPath, () => client.completeByTerminalTool());
    const abort = () => {
        terminateHarnessProcess(child);
        // A concurrent app-server exit is the expected cancellation race. The
        // process close path rejects pending requests and owns the user-visible
        // result; do not leave the detached cancellation Promise unhandled.
        void client.cancel().catch(() => undefined);
    };
    input.signal?.addEventListener("abort", abort, { once: true });
    if (input.signal?.aborted)
        abort();
    try {
        return await withTimeout(client.run(), input.timeoutMs, async () => {
            // A completion can win while interrupt is pending. Register cleanup now
            // so the finally block still waits for the owned process group.
            terminateHarnessProcess(child);
            await Promise.race([client.interrupt(), delay(250)]);
        });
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
class CodexAppServerClient {
    child;
    rendered;
    onEpochReady;
    requestId = 0;
    pending = new Map();
    stderr = "";
    threadId;
    turnId;
    completion;
    completionWaiter;
    completionRejecter;
    closed = false;
    terminalToolSucceeded = false;
    constructor(child, rendered, onEpochReady) {
        this.child = child;
        this.rendered = rendered;
        this.onEpochReady = onEpochReady;
        const stdout = createInterface({ input: child.stdout, crlfDelay: Infinity });
        stdout.on("line", (line) => {
            void this.handleLine(line).catch((error) => {
                this.handleProtocolError(error);
            });
        });
        child.stderr.on("data", (chunk) => {
            this.stderr += chunk.toString("utf8");
        });
        // Writable stream failures such as EPIPE are emitted independently of the
        // child process `error` event. Treat them as protocol termination so a
        // cancellation race cannot escape as an uncaught process exception.
        child.stdin.on("error", (error) => this.handleProtocolError(error));
        child.on("error", (error) => this.rejectPending(error));
        child.on("close", (code) => {
            this.closed = true;
            if (!this.completion) {
                const error = new Error(`codex app-server exited before turn completion (${code ?? "signal"})`);
                this.rejectPending(error);
                this.completionRejecter?.(error);
            }
        });
    }
    async run() {
        await this.request("initialize", {
            clientInfo: {
                name: "ilands-runner",
                title: "iLands Runner",
                version: "1"
            },
            capabilities: {
                experimentalApi: true,
                requestAttestation: false
            }
        });
        this.notify("initialized", {});
        const threadResponse = recordValue(await this.request("thread/start", {
            cwd: this.rendered.workspacePath,
            baseInstructions: this.rendered.systemPromptText ?? null,
            developerInstructions: null,
            dynamicTools: listStructuredTools().map((tool) => ({
                type: "function",
                name: tool.name,
                description: tool.description,
                inputSchema: tool.inputSchema
            })),
            sandbox: "workspace-write",
            approvalPolicy: "never",
            runtimeWorkspaceRoots: [this.rendered.workspacePath],
            ephemeral: true
        }));
        this.threadId = stringValue(recordValue(threadResponse?.thread)?.id);
        if (!this.threadId) {
            throw new Error("codex app-server thread/start returned no thread id");
        }
        const turnResponse = recordValue(await this.request("turn/start", {
            threadId: this.threadId,
            input: [textInput(this.rendered.promptText)]
        }));
        this.turnId = stringValue(recordValue(turnResponse?.turn)?.id);
        if (!this.turnId) {
            throw new Error("codex app-server turn/start returned no turn id");
        }
        this.onEpochReady?.({ steer: (text) => this.steer(text) });
        const completion = await this.waitForCompletion();
        return {
            exitCode: this.terminalToolSucceeded || completion.status === "completed" ? 0 : 1,
            stdout: completion.output,
            stderr: [
                this.stderr.trim(),
                this.terminalToolSucceeded ? undefined : completion.error
            ].filter(Boolean).join("\n"),
            threadId: this.threadId,
            ...(this.terminalToolSucceeded ? { endedByHeartbeatTool: true } : {})
        };
    }
    completeByTerminalTool() {
        if (this.terminalToolSucceeded || this.completion)
            return;
        this.terminalToolSucceeded = true;
        const completion = {
            status: "completed",
            output: ""
        };
        this.completion = completion;
        this.completionWaiter?.(completion);
        void this.interrupt();
    }
    async interrupt() {
        if (!this.threadId || !this.turnId || this.closed)
            return;
        try {
            await this.request("turn/interrupt", {
                threadId: this.threadId,
                turnId: this.turnId
            });
        }
        catch {
            // Process termination below remains the bounded fallback.
        }
    }
    async cancel() {
        if (this.closed)
            return;
        await Promise.race([this.interrupt(), delay(250)]);
        if (!this.closed)
            terminateHarnessProcess(this.child);
    }
    async steer(text) {
        if (!this.threadId || !this.turnId || this.closed || this.completion) {
            return { delivered: false, message: "codex heartbeat turn is not active" };
        }
        try {
            await this.request("turn/steer", {
                threadId: this.threadId,
                expectedTurnId: this.turnId,
                input: [textInput(text)]
            });
            return { delivered: true };
        }
        catch (error) {
            return {
                delivered: false,
                message: error instanceof Error ? error.message : String(error)
            };
        }
    }
    async stop() {
        if (this.closed)
            return;
        this.child.stdin.end();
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
    async handleLine(line) {
        if (!line.trim())
            return;
        let message;
        try {
            message = JSON.parse(line);
        }
        catch {
            return;
        }
        const id = message.id;
        const method = stringValue(message.method);
        if (id !== undefined && method) {
            await this.handleServerRequest(id, method, message.params);
            return;
        }
        if (id !== undefined) {
            const pending = this.pending.get(String(id));
            if (!pending)
                return;
            this.pending.delete(String(id));
            const error = recordValue(message.error);
            if (error) {
                pending.reject(new Error(stringValue(error.message) ?? `codex app-server request ${id} failed`));
            }
            else {
                pending.resolve(message.result);
            }
            return;
        }
        if (method === "turn/completed") {
            if (this.terminalToolSucceeded)
                return;
            const params = recordValue(message.params);
            const turn = recordValue(params?.turn);
            const turnId = stringValue(turn?.id);
            if (this.turnId && turnId && turnId !== this.turnId)
                return;
            const completion = completionFromTurn(turn);
            this.completion = completion;
            this.completionWaiter?.(completion);
        }
    }
    async handleServerRequest(id, method, paramsValue) {
        if (method !== "item/tool/call") {
            this.respondError(id, -32601, `Unsupported app-server request: ${method}`);
            return;
        }
        const params = recordValue(paramsValue);
        const name = stringValue(params?.tool);
        const callId = stringValue(params?.callId);
        const argumentsValue = recordValue(params?.arguments) ?? {};
        if (!name || !callId || !this.rendered.agentId || !this.rendered.runId) {
            this.respond(id, {
                success: false,
                contentItems: [{ type: "inputText", text: "Invalid iLands tool call context" }]
            });
            return;
        }
        const result = await executeStructuredToolCall({
            name,
            arguments: argumentsValue,
            callId,
            agentId: this.rendered.agentId,
            runId: this.rendered.runId
        });
        if (this.closed)
            return;
        this.respond(id, {
            success: result.success,
            contentItems: [{ type: "inputText", text: result.text }]
        });
        if (result.endTurn)
            this.completeByTerminalTool();
    }
    handleProtocolError(error) {
        const normalized = error instanceof Error ? error : new Error(String(error));
        this.stderr += `${this.stderr ? "\n" : ""}${normalized.message}`;
        if (this.closed || this.completion)
            return;
        this.rejectPending(normalized);
        this.completionRejecter?.(normalized);
    }
    request(method, params) {
        const id = String(++this.requestId);
        return new Promise((resolve, reject) => {
            this.pending.set(id, { resolve, reject });
            this.write({ id, method, params });
        });
    }
    notify(method, params) {
        this.write({ method, params });
    }
    respond(id, result) {
        this.write({ id, result });
    }
    respondError(id, code, message) {
        this.write({ id, error: { code, message } });
    }
    write(value) {
        if (this.closed || this.child.stdin.destroyed) {
            throw new Error("codex app-server stdin is closed");
        }
        this.child.stdin.write(`${JSON.stringify(value)}\n`);
    }
    waitForCompletion() {
        if (this.completion)
            return Promise.resolve(this.completion);
        return new Promise((resolve, reject) => {
            this.completionWaiter = resolve;
            this.completionRejecter = reject;
        });
    }
    rejectPending(error) {
        for (const pending of this.pending.values())
            pending.reject(error);
        this.pending.clear();
    }
}
function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
function completionFromTurn(turn) {
    const status = stringValue(turn?.status) ?? "failed";
    const error = stringValue(recordValue(turn?.error)?.message);
    const items = Array.isArray(turn?.items) ? turn.items : [];
    const output = items
        .map((item) => recordValue(item))
        .filter((item) => item !== undefined)
        .filter((item) => item.type === "agentMessage")
        .map((item) => stringValue(item.text))
        .filter((text) => text !== undefined)
        .join("\n");
    return { status, ...(error ? { error } : {}), output };
}
function buildAppServerEnv(rendered) {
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
function textInput(text) {
    return { type: "text", text, text_elements: [] };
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
            void onTimeout().finally(() => {
                reject(new Error(`codex app-server timed out after ${timeoutMs}ms`));
            });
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
//# sourceMappingURL=codex-app-server.js.map