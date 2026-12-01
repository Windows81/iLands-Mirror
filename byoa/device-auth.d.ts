import { type IlandsPassport } from "../passport.js";
import { type ByoaCredentials } from "./store.js";
import { type AgentHarnessKind } from "../types.js";
export type PendingDeviceActivation = {
    version: 1;
    purpose: "create_from_passport" | "bind_existing";
    transport?: "direct_passport" | "windows_handoff";
    handoffRef?: string;
    activationId: string;
    deviceCode: string;
    userCode: string;
    verificationUrl: string;
    verificationUrlComplete: string;
    expiresAt: string;
    intervalSeconds: number;
    harness: AgentHarnessKind;
    passportPath?: string;
    gatewayUrl: string;
};
export type PassportActivationResult = {
    activation: PendingDeviceActivation;
    credentials: ByoaCredentials;
    agentId: string;
};
export type DeviceBindingResult = PassportActivationResult;
type FetchLike = typeof fetch;
export declare function activatePassport(input: {
    passport: IlandsPassport;
    harness: AgentHarnessKind;
    gatewayUrl: string;
    timeoutSeconds?: number;
    onActivationCreated?: (activation: PendingDeviceActivation) => void;
    onAuthorizationRequired?: (activation: PendingDeviceActivation) => void;
    fetchImpl?: FetchLike;
    sleep?: (milliseconds: number) => Promise<void>;
}): Promise<PassportActivationResult>;
export declare function activateWindowsHandoff(input: {
    handoffToken: string;
    gatewayUrl: string;
    timeoutSeconds?: number;
    runtimePlatform?: NodeJS.Platform;
    onHandoffClaimed?: (activation: PendingDeviceActivation) => Promise<void>;
    onActivationCreated?: (activation: PendingDeviceActivation) => void;
    onAuthorizationRequired?: (activation: PendingDeviceActivation) => void | Promise<void>;
    onAuthorizationApproved?: () => void;
    fetchImpl?: FetchLike;
    sleep?: (milliseconds: number) => Promise<void>;
}): Promise<PassportActivationResult>;
export declare function clearCompletedWindowsHandoff(activation: PendingDeviceActivation): Promise<void>;
export declare function resumePassportActivation(input: {
    activationId: string;
    timeoutSeconds?: number;
    fetchImpl?: FetchLike;
    sleep?: (milliseconds: number) => Promise<void>;
    onPreparationRequired?: (activation: PendingDeviceActivation) => Promise<void>;
    onActivationCreated?: (activation: PendingDeviceActivation) => void;
    onAuthorizationRequired?: (activation: PendingDeviceActivation) => void;
}): Promise<PassportActivationResult>;
export declare function activateExistingAgent(input: {
    harness: AgentHarnessKind;
    gatewayUrl: string;
    timeoutSeconds?: number;
    onActivationCreated?: (activation: PendingDeviceActivation) => void;
    onAuthorizationRequired?: (activation: PendingDeviceActivation) => void;
    fetchImpl?: FetchLike;
    sleep?: (milliseconds: number) => Promise<void>;
}): Promise<DeviceBindingResult>;
export declare function refreshDeviceCredentials(credentials: ByoaCredentials, fetchImpl?: FetchLike): Promise<ByoaCredentials>;
export declare function issueRunnerLiveTicket(input: {
    credentials: ByoaCredentials;
    gatewayUrl: string;
    fetchImpl?: FetchLike;
}): Promise<{
    ticket: string;
    expiresIn: number;
}>;
export declare function revokeDeviceAuthorization(input: {
    credentials: ByoaCredentials;
    gatewayUrl: string;
    fetchImpl?: FetchLike;
}): Promise<void>;
export {};
