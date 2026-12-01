import type { HarnessAuthEnvironment } from "../types.js";
import type { HarnessEpochController, HarnessInvocation, RenderedRunPrompt } from "./types.js";
export type HermesAcpResult = {
    exitCode: number;
    stdout: string;
    stderr: string;
    sessionId?: string;
    endedByHeartbeatTool?: boolean;
};
export declare function buildHermesAcpInvocation(rendered: RenderedRunPrompt, harnessCommand?: string): HarnessInvocation;
export declare function runHermesAcp(input: {
    rendered: RenderedRunPrompt;
    existingSessionId?: string;
    harnessCommand?: string;
    harnessEnvironment?: HarnessAuthEnvironment;
    timeoutMs: number;
    signal?: AbortSignal;
    onEpochReady?: (controller: HarnessEpochController) => void;
}): Promise<HermesAcpResult>;
