import type { ActiveRunState, AgentBinding, HarnessAuthEnvironment, IlandsId, LocalAgentSession, RuntimeBinding, RunnerConfig } from "./types.js";
export { resolveRunnerHome } from "./runner-home.js";
export declare const RUNNER_VERSION: string;
export declare function configPathForHome(home: string): string;
export declare function agentWorkspacePath(agentId: IlandsId, home?: string): string;
export declare function bindingPathForAgent(agentId: IlandsId, home?: string): string;
export declare function activeRunPathForAgent(agentId: IlandsId, home?: string): string;
export declare function defaultRunnerConfig(): RunnerConfig;
export declare function normalizeApiBaseUrl(raw: string): string;
export declare function loadRunnerConfig(home?: string): Promise<RunnerConfig>;
export declare function saveRunnerConfig(config: RunnerConfig, home?: string): Promise<void>;
export declare function saveAgentBinding(config: RunnerConfig, input: {
    agentId: IlandsId;
    harness: LocalAgentSession["harness"];
    sessionId: string;
    stableInstructionVersion?: string;
}, home?: string, nowIso?: string): Promise<AgentBinding>;
export declare function saveActiveRunState(state: Omit<ActiveRunState, "updatedAt">, home?: string, nowIso?: string): Promise<ActiveRunState>;
export declare function loadActiveRunState(agentId: IlandsId, home?: string): Promise<ActiveRunState | undefined>;
export declare function clearActiveRunState(agentId: IlandsId, home?: string): Promise<void>;
export declare function upsertLocalAgentSession(config: RunnerConfig, input: {
    agentId: IlandsId;
    harness: LocalAgentSession["harness"];
    sessionId: string;
}, nowIso?: string): RunnerConfig;
export declare function upsertRuntimeBinding(config: RunnerConfig, input: {
    agentId: IlandsId;
    harness: RuntimeBinding["harness"];
    harnessCommand?: string;
    harnessVersion?: string;
    harnessEnvironment?: HarnessAuthEnvironment;
    runtimeSource?: RuntimeBinding["runtimeSource"];
}, nowIso?: string): RunnerConfig;
export declare function upsertRunnerAuthAgent(config: RunnerConfig, input: {
    agentId: IlandsId;
    bindingId?: IlandsId;
}): RunnerConfig;
export declare function parseRuntimeBinding(value: unknown): RuntimeBinding | undefined;
export declare function isHarnessAuthEnvironment(value: unknown): value is HarnessAuthEnvironment;
