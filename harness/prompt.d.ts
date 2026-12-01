import type { AgentHarnessKind, IlandsId, JsonObject } from "../types.js";
import type { RenderedRunPrompt } from "./types.js";
export declare function renderRunPrompt(input: {
    agentId: IlandsId;
    runId: IlandsId;
    payload: JsonObject;
    harness?: AgentHarnessKind;
    runnerHome?: string;
}): Promise<RenderedRunPrompt>;
export declare function buildClaudeSettings(platform?: NodeJS.Platform): JsonObject;
export declare function buildCliProtocol(agentId: IlandsId, platform?: NodeJS.Platform, _harness?: AgentHarnessKind, runnerCommand?: string): JsonObject;
export declare function buildStableInstructions(agentId: IlandsId, platform?: NodeJS.Platform, harness?: AgentHarnessKind, runnerCommand?: string): string;
export declare function buildRuntimePrompt(input: {
    agentId: IlandsId;
    runId: IlandsId;
    payload: JsonObject;
}): string;
export declare function buildSystemPrompt(stableInstructions: string, payload: JsonObject): string;
