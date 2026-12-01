import { spawn } from "node:child_process";
import { killProcessTree as killTreeByPid, resolveSpawnInvocation } from "./platform.js";
const DEFAULT_MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
const FORCE_KILL_GRACE_MS = 5_000;
export async function runCapturedProcess(input) {
    if (!Number.isSafeInteger(input.timeoutMs) || input.timeoutMs <= 0) {
        throw new Error("process timeout must be a positive integer");
    }
    const maxOutputBytes = input.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
    if (!Number.isSafeInteger(maxOutputBytes) || maxOutputBytes <= 0) {
        throw new Error("process output limit must be a positive integer");
    }
    const invocation = resolveSpawnInvocation(input.command, input.args, {
        env: input.env
    });
    return new Promise((resolve, reject) => {
        const child = spawn(invocation.command, invocation.args, {
            cwd: input.cwd,
            env: input.env,
            detached: process.platform !== "win32",
            shell: false,
            windowsHide: true,
            windowsVerbatimArguments: invocation.windowsVerbatimArguments,
            stdio: ["ignore", "pipe", "pipe"]
        });
        const stdout = new BoundedOutput(maxOutputBytes);
        const stderr = new BoundedOutput(maxOutputBytes);
        let settled = false;
        let timedOut = false;
        let forceKillTimer;
        const timeout = setTimeout(() => {
            timedOut = true;
            killProcessTree(child, "SIGTERM");
            forceKillTimer = setTimeout(() => {
                if (!settled) {
                    killProcessTree(child, "SIGKILL");
                }
            }, FORCE_KILL_GRACE_MS);
        }, input.timeoutMs);
        child.stdout.on("data", (chunk) => stdout.append(chunk));
        child.stderr.on("data", (chunk) => stderr.append(chunk));
        child.on("error", (error) => {
            if (settled) {
                return;
            }
            settled = true;
            clearTimeout(timeout);
            if (forceKillTimer) {
                clearTimeout(forceKillTimer);
            }
            reject(error);
        });
        child.on("close", (code) => {
            if (settled) {
                return;
            }
            settled = true;
            clearTimeout(timeout);
            if (forceKillTimer) {
                clearTimeout(forceKillTimer);
            }
            const timeoutMessage = timedOut
                ? `Process timed out after ${input.timeoutMs}ms\n`
                : "";
            resolve({
                exitCode: timedOut ? 124 : (code ?? 1),
                stdout: stdout.value(),
                stderr: `${stderr.value()}${timeoutMessage}`
            });
        });
    });
}
function killProcessTree(child, signal) {
    killTreeByPid(child.pid, signal, (fallbackSignal) => child.kill(fallbackSignal));
}
class BoundedOutput {
    maxBytes;
    chunks = [];
    bytes = 0;
    truncated = false;
    constructor(maxBytes) {
        this.maxBytes = maxBytes;
    }
    append(chunk) {
        const remaining = this.maxBytes - this.bytes;
        if (remaining <= 0) {
            this.truncated = true;
            return;
        }
        const captured = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
        this.chunks.push(captured);
        this.bytes += captured.length;
        if (captured.length < chunk.length) {
            this.truncated = true;
        }
    }
    value() {
        const value = Buffer.concat(this.chunks).toString("utf8");
        return this.truncated ? `${value}\n[output truncated by ilands-runner]\n` : value;
    }
}
//# sourceMappingURL=captured-process.js.map