import type { IlandsId } from "./types.js";
import type { SupportedHarnessKind } from "./harness/types.js";
import { type HarnessRuntimeIssueCode } from "./runtime-issues.js";
import type { RunnerDeviceAuthReason } from "./runner-events.js";
export type DaemonLifecycleState = "starting" | "connected" | "disconnected" | "heartbeat_running"
/** Local iLands Device Auth state. It is intentionally separate from
 *  Harness runtime states and is projected through the device-signed event
 *  channel without relying on the missing access/refresh credential. */
 | "auth_required" | HarnessRuntimeIssueCode | "failed";
export type DaemonStatus = {
    schemaVersion: 1;
    agentId: IlandsId;
    harness: SupportedHarnessKind;
    runnerVersion?: string;
    pid: number;
    state: DaemonLifecycleState;
    startedAt: string;
    updatedAt: string;
    connectedAt?: string;
    lastHeartbeatAt?: string;
    lastRunId?: IlandsId;
    lastRunStatus?: "completed" | "failed";
    lastError?: string;
    /** Persisted notification dedupe bit. It stays open until a real harness
     *  turn proves that credentials are usable again. */
    harnessAuthIncidentOpen?: boolean;
    /** Persisted Device Auth incident dedupe bit. Recovery requires a new
     *  authenticated Runner connection, not merely a local file change. */
    runnerAuthIncidentOpen?: boolean;
    /** Safe structured reason for the local auth_required state. Raw credential
     *  store errors and paths never enter the signed Runner event channel. */
    runnerAuthReason?: Extract<RunnerDeviceAuthReason, "credentials_missing_or_inaccessible" | "refresh_credential_missing_or_inaccessible" | "refresh_rejected" | "refresh_token_expired" | "refresh_state_diverged" | "signed_refresh_proof_required" | "device_proof_rejected">;
};
type DaemonStatusUpdate = {
    state: DaemonLifecycleState;
    connectedAt?: string;
    lastHeartbeatAt?: string;
    lastRunId?: IlandsId;
    lastRunStatus?: "completed" | "failed";
    lastError?: string;
    runnerAuthReason?: DaemonStatus["runnerAuthReason"];
};
export type DaemonStatusTransition = {
    previous: DaemonStatus;
    current: DaemonStatus;
    harnessAuthIncidentStarted: boolean;
    harnessAuthIncidentRecovered: boolean;
    runnerAuthIncidentStarted: boolean;
    runnerAuthIncidentRecovered: boolean;
};
export declare function daemonStatusPathForAgent(agentId: IlandsId, runnerHome?: string): string;
export declare function loadDaemonStatus(agentId: IlandsId, runnerHome?: string): Promise<DaemonStatus | undefined>;
export declare function clearDaemonStatus(agentId: IlandsId, runnerHome?: string): Promise<void>;
export declare function createDaemonStatusTracker(input: {
    agentId: IlandsId;
    harness: SupportedHarnessKind;
    runnerHome?: string;
    pid?: number;
    now?: () => Date;
    previousStatus?: DaemonStatus;
    runnerVersion?: string;
    onTransition?: (transition: DaemonStatusTransition) => Promise<void>;
}): {
    update(update: DaemonStatusUpdate): Promise<DaemonStatus>;
};
export {};
