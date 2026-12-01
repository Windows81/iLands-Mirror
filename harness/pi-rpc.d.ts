import type { HarnessAuthEnvironment } from "../types.js";
import type { HarnessEpochController, HarnessInvocation, RenderedRunPrompt } from "./types.js";
export type PiRpcResult = {
    exitCode: number;
    stdout: string;
    stderr: string;
    sessionId?: string;
    endedByHeartbeatTool?: boolean;
};
export declare function buildPiRpcInvocation(rendered: RenderedRunPrompt, _existingSessionId?: string, harnessCommand?: string): HarnessInvocation;
export declare function runPiRpc(input: {
    rendered: RenderedRunPrompt;
    existingSessionId?: string;
    harnessCommand?: string;
    harnessEnvironment?: HarnessAuthEnvironment;
    timeoutMs: number;
    signal?: AbortSignal;
    onEpochReady?: (controller: HarnessEpochController) => void;
}): Promise<PiRpcResult>;
