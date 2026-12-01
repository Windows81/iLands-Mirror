import type { HarnessAuthEnvironment } from "../types.js";
import type { HarnessInvocation, HarnessRunInput, HarnessRunResult, RenderedRunPrompt, HarnessEpochController, SupportedHarnessKind } from "./types.js";
export declare function invokeHarness(input: HarnessRunInput): Promise<HarnessRunResult>;
export declare function invokeRenderedHarness(input: {
    harness: SupportedHarnessKind;
    rendered: RenderedRunPrompt;
    existingSessionId?: string;
    harnessCommand?: string;
    harnessEnvironment?: HarnessAuthEnvironment;
    timeoutMs?: number;
    signal?: AbortSignal;
    onEpochReady?: (controller: HarnessEpochController) => void;
}): Promise<HarnessRunResult>;
export declare function buildHarnessInvocation(harness: SupportedHarnessKind, rendered: RenderedRunPrompt, _existingSessionId?: string, harnessCommand?: string): HarnessInvocation;
export declare function extractSessionId(stdout: string): string | undefined;
