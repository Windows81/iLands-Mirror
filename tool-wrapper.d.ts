import type { IlandsId, JsonObject, PreparedCliExecution, RunnerConfig } from "./types.js";
export type ToolExecutionContextInput = {
    agentId: IlandsId;
    runId: IlandsId;
    idempotencyKey?: string;
    ttlSeconds?: number;
};
export type LocalProcessResult = {
    exitCode: number;
    stdout: string;
    stderr: string;
    prepared?: Pick<PreparedCliExecution, "expiresAt" | "context">;
    mode: "run";
};
export type IlandsCompatRpc = {
    endpoint: string;
    body: JsonObject;
};
export declare function runDlCommand(config: RunnerConfig, input: Partial<ToolExecutionContextInput> & {
    argv: string[];
}): Promise<LocalProcessResult>;
export declare function runIlandsCommand(config: RunnerConfig, input: ToolExecutionContextInput & {
    argv: string[];
    signalTerminal?: boolean;
}): Promise<LocalProcessResult>;
export declare function runIlandsStructuredTool(config: RunnerConfig, input: ToolExecutionContextInput & {
    endpoint: string;
    body: JsonObject;
}): Promise<LocalProcessResult>;
export declare function buildIlandsCompatRpc(argv: string[]): IlandsCompatRpc | undefined;
export declare function normalizeIlandsCommandArgv(argv: string[]): string[];
export declare function buildToolProcessEnv(injectedEnv: Record<string, string>, inheritedEnv?: NodeJS.ProcessEnv): Record<string, string>;
