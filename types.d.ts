export declare const AGENT_HARNESS_KINDS: readonly ["claude-code", "codex", "openclaw", "hermes", "pi"];
export type AgentHarnessKind = (typeof AGENT_HARNESS_KINDS)[number];
export declare function isAgentHarnessKind(value: unknown): value is AgentHarnessKind;
export type HarnessRuntimeSource = "external" | "managed";
export type HarnessProtocol = "claude-stream-json" | "codex-app-server" | "openclaw-agent" | "hermes-acp" | "pi-jsonl-rpc";
export type HarnessCapabilities = {
    streaming: boolean;
    steer: boolean;
    abort: boolean;
    sessionPersistence: boolean;
    healthProbe: boolean;
};
export type IlandsId = string;
export type HarnessAuthEnvironment = {
    CODEX_HOME?: string;
    CLAUDE_CONFIG_DIR?: string;
    DISABLE_AUTOUPDATER?: string;
    OPENCLAW_HOME?: string;
    OPENCLAW_STATE_DIR?: string;
    OPENCLAW_CONFIG_PATH?: string;
    OPENCLAW_PROFILE?: string;
    HERMES_HOME?: string;
    PI_CODING_AGENT_DIR?: string;
    PI_CODING_AGENT_SESSION_DIR?: string;
    XDG_CONFIG_HOME?: string;
    XDG_DATA_HOME?: string;
};
export type RunnerAuth = {
    userId: string;
    status: string;
    authorizationId?: IlandsId;
    runnerId?: string;
    agentId?: IlandsId;
    bindingId?: IlandsId;
    onboardingCompletedAt?: string;
};
export type RuntimeBinding = {
    schemaVersion: 2;
    agentId: IlandsId;
    harness: AgentHarnessKind;
    runtimeSource: HarnessRuntimeSource;
    protocol: HarnessProtocol;
    capabilities: HarnessCapabilities;
    harnessCommand?: string;
    harnessVersion?: string;
    harnessEnvironment?: HarnessAuthEnvironment;
    createdAt: string;
    updatedAt: string;
};
export type PreparedRuntimeSelection = {
    schemaVersion: 1;
    harness: AgentHarnessKind;
    runtimeSource: HarnessRuntimeSource;
    command: string;
    version?: string;
    environment?: HarnessAuthEnvironment;
    preparedAt: string;
};
export type LocalAgentSession = {
    agentId: IlandsId;
    harness: AgentHarnessKind;
    sessionId: string;
    createdAt: string;
    updatedAt: string;
};
export type RunnerConfig = {
    apiBaseUrl: string;
    runnerVersion: string;
    auth?: RunnerAuth;
    runtimeBinding?: RuntimeBinding;
    localAgentSession?: LocalAgentSession;
};
export type AgentBinding = {
    agentId: IlandsId;
    userId: string;
    harness: AgentHarnessKind;
    workspacePath: string;
    localAgentSessionId: string;
    stableInstructionVersion?: string;
    updatedAt: string;
};
export type ActiveRunState = {
    agentId: IlandsId;
    runId: IlandsId;
    localAgentSessionId?: string;
    promptPath: string;
    promptHash: string;
    status: "running";
    updatedAt: string;
};
export type RunnerHealth = {
    configured: boolean;
    apiBaseUrl: string;
    userId?: string;
    agentId?: IlandsId;
    localAgentSession?: LocalAgentSession;
    remote?: {
        status: string;
    };
};
export type JsonObject = Record<string, unknown>;
export type PreparedCliExecution = {
    expiresAt: string;
    env: Record<string, string>;
    context: Record<string, string>;
};
