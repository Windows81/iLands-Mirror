import { loadDeviceIdentity } from "./byoa/device-identity.js";
import type { IlandsId, RunnerConfig } from "./types.js";
import { type QuarantinedRunnerDeviceEvent, type RunnerDeviceEventQuarantineReason } from "./runner-event-outbox.js";
declare const RUNNER_DEVICE_AUTH_EVENT_TYPE = "runner.device_auth_state";
export type RunnerDeviceAuthState = "ready" | "credential_unavailable" | "reauthorization_required";
export type RunnerDeviceAuthReason = "credentials_missing_or_inaccessible" | "refresh_credential_missing_or_inaccessible" | "refresh_rejected" | "refresh_token_expired" | "refresh_state_diverged" | "signed_refresh_proof_required" | "device_proof_rejected" | "credential_restored";
export type RunnerDeviceAuthEventPayload = {
    state: RunnerDeviceAuthState;
    reason: RunnerDeviceAuthReason;
};
export type RunnerDeviceEvent = {
    type: typeof RUNNER_DEVICE_AUTH_EVENT_TYPE;
    version: 1;
    payload: RunnerDeviceAuthEventPayload;
};
export type RunnerDeviceEventReceipt = {
    schemaVersion: 1;
    eventId: string;
    eventType: string;
    receivedAt: string;
    duplicate: boolean;
};
export type RunnerDeviceEventReportResult = (RunnerDeviceEventReceipt & {
    disposition: "delivered";
}) | {
    disposition: "quarantined";
    eventId: string;
    eventType: string;
    duplicate: false;
    quarantineReason: RunnerDeviceEventQuarantineReason;
};
export type RunnerDeviceEventFlushResult = {
    receipts: RunnerDeviceEventReceipt[];
    quarantined: QuarantinedRunnerDeviceEvent[];
};
type FetchLike = typeof fetch;
type DeviceIdentityLoader = typeof loadDeviceIdentity;
export declare function reportConfiguredRunnerDeviceAuthState(input: {
    agentId: IlandsId;
    state: RunnerDeviceAuthState;
    reason: RunnerDeviceAuthReason;
    env?: NodeJS.ProcessEnv;
    fetchImpl?: FetchLike;
    loadIdentity?: DeviceIdentityLoader;
    nowSeconds?: number;
    eventId?: string;
    timeoutMs?: number;
}): Promise<RunnerDeviceEventReportResult | undefined>;
export declare function reportRunnerDeviceAuthStateFromConfig(input: {
    config: RunnerConfig;
    agentId: IlandsId;
    state: RunnerDeviceAuthState;
    reason: RunnerDeviceAuthReason;
    env?: NodeJS.ProcessEnv;
    fetchImpl?: FetchLike;
    loadIdentity?: DeviceIdentityLoader;
    nowSeconds?: number;
    eventId?: string;
    timeoutMs?: number;
    runnerHome?: string;
}): Promise<RunnerDeviceEventReportResult | undefined>;
export declare function reportRunnerDeviceEvent(input: {
    authorizationId: IlandsId;
    runnerId: string;
    gatewayUrl: string;
    event: RunnerDeviceEvent;
    fetchImpl?: FetchLike;
    loadIdentity?: DeviceIdentityLoader;
    nowSeconds?: number;
    eventId?: string;
    timeoutMs?: number;
    runnerHome?: string;
}): Promise<RunnerDeviceEventReceipt>;
export declare function flushConfiguredRunnerDeviceEventOutbox(input?: {
    env?: NodeJS.ProcessEnv;
    fetchImpl?: FetchLike;
    loadIdentity?: DeviceIdentityLoader;
    nowSeconds?: number;
    timeoutMs?: number;
}): Promise<RunnerDeviceEventFlushResult>;
export declare function flushRunnerDeviceEventOutbox(input: {
    runnerHome: string;
    fetchImpl?: FetchLike;
    loadIdentity?: DeviceIdentityLoader;
    nowSeconds?: number;
    timeoutMs?: number;
}): Promise<RunnerDeviceEventFlushResult>;
export declare function runnerDeviceEventContentPayload(input: {
    authorizationId: string;
    runnerId: string;
    eventId: string;
    eventType: string;
    eventVersion: number;
    occurredAt: number;
    payload: string;
}): string;
export declare function runnerDeviceEventProofPayload(input: {
    authorizationId: string;
    runnerId: string;
    eventId: string;
    eventType: string;
    eventVersion: number;
    occurredAt: number;
    signedAt: number;
    payload: string;
}): string;
export {};
