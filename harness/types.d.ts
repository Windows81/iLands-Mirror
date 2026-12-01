import type { AgentHarnessKind, IlandsId, JsonObject } from "../types.js";
export type SupportedHarnessKind = AgentHarnessKind;
export type RenderedRunPrompt = {
    agentId?: IlandsId;
    runId?: IlandsId;
    workspacePath: string;
    instructionsPath: string;
    cliProtocolPath: string;
    promptPath: string;
    transportPromptPath: string;
    promptHash: string;
    runtimeBinPath?: string;
    skillsPath?: string;
    systemPromptPath?: string;
    systemPromptText?: string;
    mcpConfigPath?: string;
    claudeSettingsPath?: string;
    terminalSignalPath?: string;
    promptText: string;
};
export type HarnessInvocation = {
    command: string;
    args: string[];
    cwd: string;
    env: Record<string, string>;
};
export type HarnessRunInput = {
    harness: SupportedHarnessKind;
    agentId: IlandsId;
    runId: IlandsId;
    payload: JsonObject;
    existingSessionId?: string;
};
export type HarnessEpochController = {
    steer(text: string): Promise<{
        delivered: boolean;
        message?: string;
    }>;
};
export type HarnessRunResult = {
    harness: SupportedHarnessKind;
    exitCode: number;
    stdout: string;
    stderr: string;
    localAgentSessionId?: string;
    endedByHeartbeatTool?: boolean;
    promptHash: string;
    promptPath: string;
    invocation: HarnessInvocation;
};
