import type { HarnessAuthEnvironment, HarnessRuntimeSource } from "../types.js";
import type { SupportedHarnessKind } from "./types.js";
export declare const DEFAULT_HARNESS_PREFLIGHT_TIMEOUT_MS = 15000;
export type HarnessPreflightResult = {
    ok: boolean;
    harness: SupportedHarnessKind;
    command: string;
    message: string;
    versionOutput?: string;
    parsedVersion?: string;
    failureReason?: CommandFailureReason;
};
export type HarnessAuthPreflightResult = {
    ok: boolean;
    harness: SupportedHarnessKind;
    command: string;
    message: string;
    remedy: string;
    action: "login" | "configure" | "retry";
    failureReason?: CommandFailureReason;
};
export type HarnessReadinessResult = HarnessPreflightResult & {
    available: boolean;
    authenticated: boolean;
    action: "none" | "install" | "install_platform_prerequisites" | "unsupported_platform" | "update_or_repair" | "retry" | "configure" | "login";
    installUrl: string;
    loginCommand: string;
    retryCommand: string;
    remedy: string;
    platformPrerequisites?: string[];
    documentationUrl?: string;
};
export type CommandPreflightResult = {
    ok: boolean;
    command: string;
    message: string;
    versionOutput?: string;
    exitCode?: number;
    failureReason?: CommandFailureReason;
};
type CommandFailureReason = "not_found" | "command_failed" | "timeout" | "unsupported_version" | "unsupported_platform";
export type CommandChecker = (command: string, args: string[], timeoutMs: number, env?: NodeJS.ProcessEnv) => Promise<CommandPreflightResult>;
type HarnessCheckOptions = {
    env?: NodeJS.ProcessEnv;
    platform?: NodeJS.Platform;
    pinnedCommand?: string;
    runtimeSource?: HarnessRuntimeSource;
    capabilities?: "runtime" | "onboarding";
};
export declare function commandForHarness(harness: SupportedHarnessKind, env?: NodeJS.ProcessEnv, pinnedCommand?: string): string;
export declare function resolveHarnessCommand(harness: SupportedHarnessKind, options?: {
    env?: NodeJS.ProcessEnv;
    platform?: NodeJS.Platform;
    pinnedCommand?: string;
    fileExists?: (path: string) => boolean;
    fileExecutable?: (path: string) => boolean;
}): string;
export declare function checkHarnessAvailable(harness: SupportedHarnessKind, timeoutMs?: number, commandChecker?: CommandChecker, options?: HarnessCheckOptions): Promise<HarnessPreflightResult>;
export declare function checkHarnessAuthenticated(harness: SupportedHarnessKind, timeoutMs?: number, commandChecker?: CommandChecker, options?: HarnessCheckOptions): Promise<HarnessAuthPreflightResult>;
export declare function checkHarnessReady(harness: SupportedHarnessKind, timeoutMs?: number, commandChecker?: CommandChecker, options?: HarnessCheckOptions): Promise<HarnessReadinessResult>;
export declare function harnessLoginCommand(harness: SupportedHarnessKind): string;
export declare function harnessLoginArgs(harness: SupportedHarnessKind): string[];
export declare function captureHarnessAuthEnvironment(env?: NodeJS.ProcessEnv, options?: {
    harness?: SupportedHarnessKind;
    platform?: NodeJS.Platform;
    home?: string;
}): HarnessAuthEnvironment | undefined;
export declare function applyHarnessAuthEnvironment(environment: HarnessAuthEnvironment | undefined, base?: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
export declare function checkCommandAvailable(command: string, args?: string[], timeoutMs?: number, inheritedEnv?: NodeJS.ProcessEnv): Promise<CommandPreflightResult>;
export declare function extractCliVersion(output: string | undefined): string | undefined;
export {};
