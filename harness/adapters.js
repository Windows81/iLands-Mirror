import { buildClaudeStreamInvocation, runClaudeStream } from "./claude-stream.js";
import { buildCodexAppServerInvocation, runCodexAppServer } from "./codex-app-server.js";
import { buildHermesAcpInvocation, runHermesAcp } from "./hermes-acp.js";
import { buildOpenClawAgentInvocation, runOpenClawAgent } from "./openclaw-agent.js";
import { buildPiRpcInvocation, runPiRpc } from "./pi-rpc.js";
import { renderRunPrompt } from "./prompt.js";
const HARNESS_ADAPTERS = {
    "claude-code": {
        buildInvocation: (rendered, _existingSessionId, harnessCommand) => buildClaudeStreamInvocation(rendered, harnessCommand),
        run: runClaudeStream
    },
    codex: {
        buildInvocation: (rendered, _existingSessionId, harnessCommand) => buildCodexAppServerInvocation(rendered, harnessCommand),
        run: runCodexAppServer
    },
    openclaw: {
        buildInvocation: (rendered, _existingSessionId, harnessCommand) => buildOpenClawAgentInvocation(rendered, harnessCommand),
        run: runOpenClawAgent
    },
    hermes: {
        buildInvocation: (rendered, _existingSessionId, harnessCommand) => buildHermesAcpInvocation(rendered, harnessCommand),
        run: runHermesAcp
    },
    pi: {
        buildInvocation: (rendered, _existingSessionId, harnessCommand) => buildPiRpcInvocation(rendered, undefined, harnessCommand),
        run: runPiRpc
    }
};
export async function invokeHarness(input) {
    const rendered = await renderRunPrompt({ ...input, harness: input.harness });
    return invokeRenderedHarness({
        harness: input.harness,
        rendered,
        existingSessionId: input.existingSessionId
    });
}
export async function invokeRenderedHarness(input) {
    throwIfAborted(input.signal);
    const adapter = HARNESS_ADAPTERS[input.harness];
    const invocation = buildHarnessInvocation(input.harness, input.rendered, input.existingSessionId, input.harnessCommand);
    const timeoutMs = input.timeoutMs ?? 10 * 60 * 1000;
    const processResult = await adapter.run({
        rendered: input.rendered,
        existingSessionId: input.existingSessionId,
        harnessCommand: input.harnessCommand,
        harnessEnvironment: input.harnessEnvironment,
        timeoutMs,
        signal: input.signal,
        onEpochReady: input.onEpochReady
    });
    const parsedSessionId = processResult.threadId ??
        processResult.sessionId ??
        extractSessionId(processResult.stdout) ??
        input.existingSessionId ??
        undefined;
    return {
        harness: input.harness,
        exitCode: processResult.exitCode,
        stdout: processResult.stdout,
        stderr: processResult.stderr,
        localAgentSessionId: parsedSessionId,
        ...(processResult.endedByHeartbeatTool
            ? { endedByHeartbeatTool: true }
            : {}),
        promptHash: input.rendered.promptHash,
        promptPath: input.rendered.promptPath,
        invocation
    };
}
function throwIfAborted(signal) {
    if (signal?.aborted) {
        throw new Error("heartbeat epoch cancelled before harness start");
    }
}
export function buildHarnessInvocation(harness, rendered, _existingSessionId, harnessCommand) {
    return HARNESS_ADAPTERS[harness].buildInvocation(rendered, _existingSessionId, harnessCommand);
}
export function extractSessionId(stdout) {
    const candidates = parseJsonCandidates(stdout);
    for (const value of candidates) {
        const sessionId = firstStringFieldDeep(value, [
            "session_id",
            "sessionId",
            "thread_id",
            "threadId",
            "conversation_id",
            "conversationId"
        ]);
        if (sessionId) {
            return sessionId;
        }
    }
    return undefined;
}
function parseJsonCandidates(stdout) {
    const trimmed = stdout.trim();
    const values = [];
    if (trimmed) {
        try {
            values.push(JSON.parse(trimmed));
        }
        catch {
            // Some CLIs emit JSON lines with progress records.
        }
    }
    for (const line of trimmed.split("\n")) {
        try {
            values.push(JSON.parse(line));
        }
        catch {
            // Ignore non-JSON progress output.
        }
    }
    return values;
}
function firstStringFieldDeep(value, keys, seen = new Set()) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
        return undefined;
    }
    if (seen.has(value)) {
        return undefined;
    }
    seen.add(value);
    const record = value;
    for (const key of keys) {
        const field = record[key];
        if (typeof field === "string" && field.trim()) {
            return field;
        }
    }
    for (const field of Object.values(record)) {
        const found = firstStringFieldDeep(field, keys, seen);
        if (found) {
            return found;
        }
    }
    return undefined;
}
//# sourceMappingURL=adapters.js.map