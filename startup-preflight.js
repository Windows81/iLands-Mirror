import { toolInvocationFor } from "./tool-binaries.js";
import { checkCommandAvailable } from "./harness/preflight.js";
export const TOOL_PREFLIGHT_TIMEOUT_MS = 15_000;
export const STARTUP_PREFLIGHT_BUDGET_MS = 90_000;
export const STARTUP_CONNECTION_ALLOWANCE_MS = 30_000;
export const SERVICE_STARTUP_TIMEOUT_MS = STARTUP_PREFLIGHT_BUDGET_MS + STARTUP_CONNECTION_ALLOWANCE_MS;
const TOOL_ATTEMPTS = 2;
const TOOL_RETRY_DELAY_MS = 1_000;
/** Every sequential probe spends the remaining startup budget, not a fresh one. */
export function startupCommandChecker(checker = checkCommandAvailable, budgetMs = STARTUP_PREFLIGHT_BUDGET_MS, now = () => performance.now()) {
    const deadline = now() + budgetMs;
    return async (command, args, timeoutMs, env) => {
        const remaining = Math.floor(deadline - now());
        if (remaining <= 0) {
            return {
                ok: false,
                command,
                failureReason: "timeout",
                exitCode: 124,
                message: "Runner startup preflight budget exhausted"
            };
        }
        return checker(command, args, Math.min(timeoutMs, remaining), env);
    };
}
export async function checkBundledTool(kind, checker, timeoutMs = TOOL_PREFLIGHT_TIMEOUT_MS, options = {}) {
    const invocation = toolInvocationFor(kind);
    const now = options.now ?? (() => performance.now());
    const sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    for (let attempt = 1;; attempt++) {
        const started = now();
        const result = await checker(invocation.command, [...invocation.argsPrefix, "--version"], timeoutMs);
        options.onProbe?.({
            tool: kind,
            attempt,
            duration_ms: Math.round(now() - started),
            exit_code: result.exitCode,
            failure_reason: result.failureReason
        });
        // A timeout is transient. Missing/corrupt binaries and CLI errors are not.
        if (result.ok || result.failureReason !== "timeout" || attempt >= TOOL_ATTEMPTS) {
            return result;
        }
        await sleep(TOOL_RETRY_DELAY_MS);
    }
}
//# sourceMappingURL=startup-preflight.js.map