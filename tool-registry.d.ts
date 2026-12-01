import { runDlCommand, runIlandsCommand, runIlandsStructuredTool } from "./tool-wrapper.js";
import type { IlandsId, JsonObject, RunnerConfig } from "./types.js";
export type StructuredToolSpec = {
    name: string;
    description: string;
    inputSchema: JsonObject;
};
export type StructuredToolCall = {
    name: string;
    arguments: JsonObject;
    callId: string;
    agentId: IlandsId;
    runId: IlandsId;
};
export type StructuredToolResult = {
    success: boolean;
    text: string;
    endTurn: boolean;
};
type ToolRegistryDependencies = {
    loadConfig?: () => Promise<RunnerConfig>;
    execute?: typeof runIlandsStructuredTool;
    executeIlandsCli?: typeof runIlandsCommand;
    executeDlCli?: typeof runDlCommand;
};
/**
 * ⚠️ 广告面用 `modelVisibleReactiveToolSpecs()`（滤掉 deprecated），
 * 而下面的 `executeStructuredToolCall` 仍按名查 **全量** `REACTIVE_TOOL_SPECS` ——
 * 这个不对称是刻意的，理由见 ilands-reactive-tools.ts 的同名注释。
 */
export declare function listStructuredTools(): StructuredToolSpec[];
export declare function executeStructuredToolCall(call: StructuredToolCall, dependencies?: ToolRegistryDependencies): Promise<StructuredToolResult>;
export {};
