import { loadFreshCredentials } from "./byoa/resolve.js";
import { type RunnerRuntimeState } from "./runtime-issues.js";
export type { RunnerRuntimeState } from "./runtime-issues.js";
export type RunnerRuntimeStatusReport = {
    schemaVersion: 1;
    authorizationId: string;
    agentId: string;
    state: RunnerRuntimeState;
    statusVersion: number;
    changedAt: string | null;
    reportedAt: string;
    changed: boolean;
};
type FetchLike = typeof fetch;
type FreshCredentialLoader = typeof loadFreshCredentials;
export declare function reportRunnerRuntimeState(input: {
    agentId: string;
    state: RunnerRuntimeState;
    env?: NodeJS.ProcessEnv;
    fetchImpl?: FetchLike;
    loadCredentials?: FreshCredentialLoader;
    timeoutMs?: number;
}): Promise<RunnerRuntimeStatusReport | undefined>;
