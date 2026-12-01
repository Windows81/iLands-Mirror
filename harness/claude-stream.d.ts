import type { HarnessAuthEnvironment } from "../types.js";
import type { HarnessEpochController, HarnessInvocation, RenderedRunPrompt } from "./types.js";
export type ClaudeStreamResult = {
    exitCode: number;
    stdout: string;
    stderr: string;
    sessionId?: string;
    endedByHeartbeatTool?: boolean;
};
export declare function buildClaudeStreamInvocation(rendered: RenderedRunPrompt, harnessCommand?: string): HarnessInvocation;
export declare function runClaudeStream(input: {
    rendered: RenderedRunPrompt;
    harnessCommand?: string;
    harnessEnvironment?: HarnessAuthEnvironment;
    timeoutMs: number;
    signal?: AbortSignal;
    onEpochReady?: (controller: HarnessEpochController) => void;
}): Promise<ClaudeStreamResult>;
