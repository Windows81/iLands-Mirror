import type { PendingDeviceActivation } from "./byoa/device-auth.js";
import type { RunnerServiceStatus, readRunnerServiceLogs } from "./service.js";
import type { AgentHarnessKind } from "./types.js";
type WriteLine = (line: string) => void;
export declare function windowsRunnerCommand(executable: string, args: string): string;
export declare function humanOutputRequested(output: string | undefined, platform?: NodeJS.Platform): boolean;
export declare function windowsReadyError(service: RunnerServiceStatus | undefined, expectedVersion: string, activeVersion: string | undefined): string | undefined;
export declare function renderWindowsServiceStatus(service: RunnerServiceStatus, version: string, executable: string): string;
export declare function renderWindowsServiceLogs(logs: Awaited<ReturnType<typeof readRunnerServiceLogs>>): string;
/** Opt-in presenter for the human-run Windows bootstrap; never used by Agent JSON callers. */
export declare class WindowsOnboardingPresenter {
    private readonly version;
    private readonly executable;
    private readonly write;
    private step;
    constructor(version: string, executable: string, write?: WriteLine);
    private progress;
    prepare(harness: AgentHarnessKind): void;
    login(harness: AgentHarnessKind): void;
    harnessReady(harness: AgentHarnessKind): void;
    authorize(activation: PendingDeviceActivation): void;
    approved(): void;
    complete(service: RunnerServiceStatus): void;
    failure(error: unknown): void;
    cleanupWarning(): void;
    private commands;
}
export {};
