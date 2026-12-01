import type { AgentHarnessKind, IlandsId } from "./types.js";
import type { SupportedHarnessKind } from "./harness/types.js";
import type { HarnessEpochController } from "./harness/types.js";
import { type PendingUpdateStartResult, type UpdateApplyResult } from "./update.js";
export type DaemonRunSummary = {
    agentId: IlandsId;
    polls: number;
    runsHandled: number;
    lastRunId?: IlandsId;
    lastError?: string;
    updateActivated?: boolean;
};
export type DaemonUpdateController = {
    prepareStart(): Promise<PendingUpdateStartResult>;
    confirmHealthy(harness: SupportedHarnessKind): Promise<boolean>;
    checkAndApply(canActivate: () => boolean): Promise<UpdateApplyResult | undefined>;
};
export declare function runDaemon(input: {
    agentId: IlandsId;
    harness?: AgentHarnessKind;
    once?: boolean;
    liveBaseUrl?: string;
    updateController?: DaemonUpdateController;
    updateInitialDelayMs?: number;
    updateIntervalMs?: number;
    updateHealthTimeoutMs?: number;
    reconnectInitialDelayMs?: number;
    reconnectMaxDelayMs?: number;
    harnessAuthRetryDelayMs?: number;
    signal?: AbortSignal;
}): Promise<DaemonRunSummary>;
export declare function deliverEpochSteer(controller: HarnessEpochController, text: string, timeoutMs?: number): Promise<{
    delivered: boolean;
    message?: string;
}>;
