import type { IlandsId, PreparedCliExecution, RunnerConfig } from "./types.js";
export type RunnerEdgeHealth = {
    status: string;
};
export declare function getRunnerEdgeHealth(input: {
    apiBaseUrl: string;
}): Promise<RunnerEdgeHealth>;
export declare function prepareCliExecution(config: RunnerConfig, input: {
    agentId: IlandsId;
    runId: IlandsId;
    idempotencyKey?: string;
    ttlSeconds?: number;
}): Promise<PreparedCliExecution>;
export declare function requireAccessToken(config?: RunnerConfig): Promise<string>;
