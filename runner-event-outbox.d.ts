import type { IlandsId } from "./types.js";
export type StoredRunnerDeviceEvent = {
    schemaVersion: 1;
    authorizationId: IlandsId;
    runnerId: string;
    gatewayUrl: string;
    eventId: string;
    eventType: "runner.device_auth_state";
    eventVersion: 1;
    occurredAt: number;
    payload: string;
};
export type RunnerDeviceEventOutbox = {
    schemaVersion: 1;
    events: StoredRunnerDeviceEvent[];
};
export type RunnerDeviceEventQuarantineReason = "AUTHORIZATION_NOT_REPORTABLE" | "INVALID_DEVICE_PROOF" | "RUNNER_EVENT_ID_CONFLICT" | "DEVICE_IDENTITY_MISMATCH";
export type QuarantinedRunnerDeviceEvent = {
    schemaVersion: 1;
    event: StoredRunnerDeviceEvent;
    reason: RunnerDeviceEventQuarantineReason;
    status: number;
    quarantinedAt: string;
};
export type RunnerDeviceEventQuarantine = {
    schemaVersion: 1;
    events: QuarantinedRunnerDeviceEvent[];
};
export declare function withRunnerEventOutboxLock<T>(runnerHome: string, work: () => Promise<T>): Promise<T>;
export declare function loadRunnerDeviceEventOutbox(runnerHome: string): Promise<RunnerDeviceEventOutbox>;
export declare function saveRunnerDeviceEventOutbox(runnerHome: string, outbox: RunnerDeviceEventOutbox): Promise<void>;
export declare function appendRunnerDeviceEvent(outbox: RunnerDeviceEventOutbox, event: StoredRunnerDeviceEvent): StoredRunnerDeviceEvent;
export declare function runnerDeviceEventOutboxPath(runnerHome: string): string;
export declare function quarantineRunnerDeviceEvent(input: {
    runnerHome: string;
    event: StoredRunnerDeviceEvent;
    reason: RunnerDeviceEventQuarantineReason;
    status: number;
    now?: () => Date;
}): Promise<QuarantinedRunnerDeviceEvent>;
export declare function loadRunnerDeviceEventQuarantine(runnerHome: string): Promise<RunnerDeviceEventQuarantine>;
export declare function runnerDeviceEventQuarantinePath(runnerHome: string): string;
