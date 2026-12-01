#!/usr/bin/env node
import type { IlandsId, RunnerConfig } from "./types.js";
type ParsedArgs = {
    command: string;
    flags: Map<string, string>;
    positionals: string[];
};
export declare function main(argv?: string[]): Promise<void>;
export declare function parseArgs(argv: string[]): ParsedArgs;
export declare function trustedWindowsHandoffGatewayUrl(raw: string, env?: NodeJS.ProcessEnv): string;
export declare function resolveToolRunContext(config: RunnerConfig, flags: Map<string, string>, env?: NodeJS.ProcessEnv): Promise<{
    agentId: IlandsId;
    runId: IlandsId;
}>;
export declare function isResolvedCliEntrypoint(entry: string, moduleUrl: string): boolean;
export {};
