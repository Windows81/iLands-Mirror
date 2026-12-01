import { type ToolBinaryKind } from "./tool-binaries.js";
import { type CommandChecker, type CommandPreflightResult } from "./harness/preflight.js";
export declare const TOOL_PREFLIGHT_TIMEOUT_MS = 15000;
export declare const STARTUP_PREFLIGHT_BUDGET_MS = 90000;
export declare const STARTUP_CONNECTION_ALLOWANCE_MS = 30000;
export declare const SERVICE_STARTUP_TIMEOUT_MS: number;
/** Every sequential probe spends the remaining startup budget, not a fresh one. */
export declare function startupCommandChecker(checker?: CommandChecker, budgetMs?: number, now?: () => number): CommandChecker;
export type ToolPreflightProbe = {
    tool: ToolBinaryKind;
    attempt: number;
    duration_ms: number;
    exit_code?: number;
    failure_reason?: string;
};
export declare function checkBundledTool(kind: ToolBinaryKind, checker: CommandChecker, timeoutMs?: number, options?: {
    sleep?: (ms: number) => Promise<void>;
    now?: () => number;
    onProbe?: (probe: ToolPreflightProbe) => void;
}): Promise<CommandPreflightResult>;
