import type { HarnessAuthEnvironment } from "../types.js";
import type { HarnessEpochController, HarnessInvocation, RenderedRunPrompt } from "./types.js";
export type OpenClawAgentResult = {
    exitCode: number;
    stdout: string;
    stderr: string;
    endedByHeartbeatTool?: boolean;
};
export declare function buildOpenClawAgentInvocation(rendered: RenderedRunPrompt, harnessCommand?: string): HarnessInvocation;
export declare function runOpenClawAgent(input: {
    rendered: RenderedRunPrompt;
    harnessCommand?: string;
    harnessEnvironment?: HarnessAuthEnvironment;
    timeoutMs: number;
    signal?: AbortSignal;
    onEpochReady?: (controller: HarnessEpochController) => void;
}): Promise<OpenClawAgentResult>;
