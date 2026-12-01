import type { AgentHarnessKind, IlandsId, JsonObject } from "../types.js";
import type { HarnessRunResult, SupportedHarnessKind } from "./types.js";
import type { HarnessEpochController } from "./types.js";
export type RunOnceResult = {
    agentId: IlandsId;
    runId: IlandsId;
    harness: SupportedHarnessKind;
    status: "completed" | "failed";
    harnessResult: HarnessRunResult;
};
export declare function runDirectPayload(input: {
    agentId: IlandsId;
    runId: IlandsId;
    harness?: AgentHarnessKind;
    payload: JsonObject;
    signal?: AbortSignal;
    onEpochReady?: (controller: HarnessEpochController) => void;
}): Promise<RunOnceResult>;
