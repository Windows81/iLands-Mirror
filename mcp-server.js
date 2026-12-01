#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { executeStructuredToolCall, listStructuredTools } from "./tool-registry.js";
import { writePrivateFile } from "./private-files.js";
export async function runMcpServer(env = process.env) {
    const agentId = requiredId(env.ILANDS_AGENT_ID, "ILANDS_AGENT_ID");
    const runId = requiredId(env.ILANDS_RUN_ID, "ILANDS_RUN_ID");
    const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
    for await (const line of lines) {
        if (!line.trim())
            continue;
        let request;
        try {
            request = JSON.parse(line);
        }
        catch {
            writeJson({
                jsonrpc: "2.0",
                id: null,
                error: { code: -32700, message: "Parse error" }
            });
            continue;
        }
        await handleRequest(request, agentId, runId);
    }
}
async function handleRequest(request, agentId, runId) {
    if (request.id === undefined)
        return;
    if (request.method === "initialize") {
        writeResult(request.id, {
            protocolVersion: "2024-11-05",
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: "ilands-runner", version: "1" }
        });
        return;
    }
    if (request.method === "ping") {
        writeResult(request.id, {});
        return;
    }
    if (request.method === "tools/list") {
        writeResult(request.id, {
            tools: listStructuredTools().map((tool) => ({
                name: tool.name,
                description: tool.description,
                inputSchema: tool.inputSchema
            }))
        });
        return;
    }
    if (request.method === "tools/call") {
        const params = recordValue(request.params);
        const name = stringValue(params?.name);
        const args = recordValue(params?.arguments) ?? {};
        if (!name) {
            writeResult(request.id, {
                content: [{ type: "text", text: "tools/call requires a tool name" }],
                isError: true
            });
            return;
        }
        const result = await executeStructuredToolCall({
            name,
            arguments: args,
            callId: `mcp:${String(request.id)}`,
            agentId,
            runId
        });
        writeResult(request.id, {
            content: [{ type: "text", text: result.text }],
            isError: !result.success
        });
        if (result.endTurn) {
            await flushStdout();
            const signalPath = process.env.ILANDS_TERMINAL_SIGNAL_PATH?.trim();
            if (signalPath) {
                await writePrivateFile(signalPath, `${JSON.stringify({ agentId, runId, tool: "end_heartbeat" })}\n`);
            }
        }
        return;
    }
    writeJson({
        jsonrpc: "2.0",
        id: request.id,
        error: { code: -32601, message: `Method not found: ${request.method ?? ""}` }
    });
}
function requiredId(value, name) {
    const normalized = value?.trim();
    if (!normalized || !/^\d+$/.test(normalized)) {
        throw new Error(`${name} must be a decimal iLands id`);
    }
    return normalized;
}
function recordValue(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value)
        ? value
        : undefined;
}
function stringValue(value) {
    return typeof value === "string" && value.trim() ? value : undefined;
}
function writeResult(id, result) {
    writeJson({ jsonrpc: "2.0", id, result });
}
function writeJson(value) {
    process.stdout.write(`${JSON.stringify(value)}\n`);
}
function flushStdout() {
    return new Promise((resolve, reject) => {
        process.stdout.write("", (error) => {
            if (error)
                reject(error);
            else
                resolve();
        });
    });
}
function isEntrypoint() {
    const entry = process.argv[1];
    if (!entry)
        return false;
    try {
        return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
    }
    catch {
        return false;
    }
}
if (isEntrypoint()) {
    runMcpServer().catch((error) => {
        process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
        process.exitCode = 1;
    });
}
//# sourceMappingURL=mcp-server.js.map