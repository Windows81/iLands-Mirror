import { readFile, rm } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
export const WINDOWS_HOST_START_BARRIER_ENV = "ILANDS_RUNNER_HOST_START_BARRIER";
export const WINDOWS_HOST_SHUTDOWN_REQUEST_ENV = "ILANDS_RUNNER_HOST_SHUTDOWN_REQUEST";
/**
 * The Windows Host starts the daemon before it can assign that process to a
 * kill-on-close Job Object. The daemon must not enter runtime logic (and thus
 * cannot spawn a Harness) until the Host creates this marker after successful
 * assignment. A Host crash leaves the child bounded by this timeout instead
 * of allowing it to run unsupervised.
 */
export async function releaseWindowsHostStartBarrier(dependencies = {}) {
    const env = dependencies.env ?? process.env;
    const rawPath = env[WINDOWS_HOST_START_BARRIER_ENV]?.trim();
    if (!rawPath)
        return;
    const path = validateControlPath(env, rawPath, /^\.host-start-\d+-\d+\.ready$/, "start barrier");
    const timeoutMs = dependencies.timeoutMs ?? 15_000;
    const pollIntervalMs = dependencies.pollIntervalMs ?? 25;
    if (timeoutMs < 1 || pollIntervalMs < 1 || pollIntervalMs > timeoutMs) {
        throw new Error("Windows Host start barrier timing is invalid");
    }
    const deadline = Date.now() + timeoutMs;
    while (Date.now() <= deadline) {
        try {
            const value = await readFile(path, "utf8");
            if (value !== "ready\n") {
                throw new Error("Windows Host start barrier has invalid contents");
            }
            await rm(path, { force: true });
            delete env[WINDOWS_HOST_START_BARRIER_ENV];
            return;
        }
        catch (error) {
            if (nodeErrorCode(error) !== "ENOENT")
                throw error;
        }
        await delay(pollIntervalMs);
    }
    throw new Error("Windows Host did not release the supervised daemon start barrier");
}
/**
 * Convert the native Host's private shutdown request into the AbortSignal used
 * by the daemon and every active Harness epoch. The Host waits a bounded grace
 * period after writing this marker, then closes its kill-on-close Job Object as
 * a last resort. The marker path is restricted to Runner home/service so a
 * caller cannot use the environment variable as an arbitrary file reader or
 * remover.
 */
export function monitorWindowsHostShutdownRequest(dependencies = {}) {
    const env = dependencies.env ?? process.env;
    const rawPath = env[WINDOWS_HOST_SHUTDOWN_REQUEST_ENV]?.trim();
    if (!rawPath)
        return undefined;
    const path = validateControlPath(env, rawPath, /^\.host-shutdown-\d+-\d+\.request$/, "shutdown request");
    const pollIntervalMs = dependencies.pollIntervalMs ?? 50;
    if (!Number.isSafeInteger(pollIntervalMs) || pollIntervalMs < 1) {
        throw new Error("Windows Host shutdown request timing is invalid");
    }
    const controller = new AbortController();
    let closed = false;
    let currentCheck;
    const check = async () => {
        try {
            const value = await readFile(path, "utf8");
            if (value !== "shutdown\n") {
                controller.abort(new Error("Windows Host shutdown request has invalid contents"));
                return;
            }
            await rm(path, { force: true });
            delete env[WINDOWS_HOST_SHUTDOWN_REQUEST_ENV];
            controller.abort();
        }
        catch (error) {
            if (nodeErrorCode(error) !== "ENOENT")
                controller.abort(error);
        }
    };
    const scheduleCheck = () => {
        if (closed || controller.signal.aborted || currentCheck)
            return;
        currentCheck = check().finally(() => {
            currentCheck = undefined;
        });
    };
    const timer = setInterval(scheduleCheck, pollIntervalMs);
    timer.unref();
    scheduleCheck();
    return {
        signal: controller.signal,
        close: async () => {
            if (closed)
                return;
            closed = true;
            clearInterval(timer);
            await currentCheck;
            await rm(path, { force: true });
            delete env[WINDOWS_HOST_SHUTDOWN_REQUEST_ENV];
        }
    };
}
function validateControlPath(env, rawPath, filePattern, label) {
    const runnerHome = env.ILANDS_RUNNER_HOME?.trim();
    if (!runnerHome ||
        rawPath.length > 4_096 ||
        runnerHome.length > 4_096 ||
        rawPath.includes("\0") ||
        runnerHome.includes("\0")) {
        throw new Error(`Windows Host ${label} path is invalid`);
    }
    const path = resolve(rawPath);
    const serviceDirectory = resolve(runnerHome, "service");
    const comparable = (value) => process.platform === "win32" ? value.toLowerCase() : value;
    if (comparable(dirname(path)) !== comparable(serviceDirectory) ||
        !filePattern.test(basename(path))) {
        throw new Error(`Windows Host ${label} path is outside Runner service home`);
    }
    return path;
}
function nodeErrorCode(error) {
    if (error === null || typeof error !== "object")
        return undefined;
    const code = error.code;
    return typeof code === "string" ? code : undefined;
}
function delay(milliseconds) {
    return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
//# sourceMappingURL=windows-start-barrier.js.map