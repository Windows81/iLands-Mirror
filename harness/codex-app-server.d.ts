import type { HarnessAuthEnvironment } from "../types.js";
import type { HarnessEpochController, HarnessInvocation, RenderedRunPrompt } from "./types.js";
export type CodexAppServerResult = {
    exitCode: number;
    stdout: string;
    stderr: string;
    threadId?: string;
    endedByHeartbeatTool?: boolean;
};
export declare function buildCodexAppServerInvocation(rendered: RenderedRunPrompt, harnessCommand?: string): HarnessInvocation;
export declare function runCodexAppServer(input: {
    rendered: RenderedRunPrompt;
    harnessCommand?: string;
    harnessEnvironment?: HarnessAuthEnvironment;
    timeoutMs: number;
    signal?: AbortSignal;
    onEpochReady?: (controller: HarnessEpochController) => void;
}): Promise<CodexAppServerResult>;
