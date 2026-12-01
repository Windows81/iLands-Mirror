import { type DaemonStatus } from "./daemon-status.js";
import type { RunnerConfig } from "./types.js";
import type { SupportedHarnessKind } from "./harness/types.js";
import { type HarnessRuntimeIssueCode } from "./runtime-issues.js";
export declare const RUNNER_SERVICE_LABEL = "ai.ilands.runner";
type CommandResult = {
    exitCode: number;
    stdout: string;
    stderr: string;
};
export type RunnerServiceStatus = {
    supported: boolean;
    installed: boolean;
    loaded: boolean;
    process: "running" | "stopped";
    connection: "connected" | "connecting" | "disconnected" | "auth_required" | HarnessRuntimeIssueCode | "unknown";
    label: string;
    backend?: "task_scheduler" | "hkcu_run";
    agentId?: string;
    harness?: SupportedHarnessKind;
    pid?: number;
    daemonPid?: number;
    daemonVersion?: string;
    daemonState?: DaemonStatus["state"];
    runnerAuthReason?: DaemonStatus["runnerAuthReason"];
    updatedAt?: string;
    lastHeartbeatAt?: string;
    lastRunId?: string;
    lastRunStatus?: "completed" | "failed";
    lastError?: string;
    plistPath: string;
    logPath: string;
    stdoutLogPath: string;
    statusPath?: string;
};
type ServiceDependencies = {
    platform?: NodeJS.Platform;
    userHome?: string;
    runnerHome?: string;
    uid?: number;
    runnerExecutable?: string;
    windowsServiceExecutable?: string;
    windowsUserId?: string;
    runCommand?: (command: string, args: string[]) => Promise<CommandResult>;
    sleep?: (ms: number) => Promise<void>;
    beforeWindowsRestart?: () => Promise<void>;
    waitTimeoutMs?: number;
    pollIntervalMs?: number;
};
type ServiceInstallOptions = {
    preserveDisabled?: boolean;
};
export declare function installRunnerService(config: RunnerConfig, dependencies?: ServiceDependencies, options?: ServiceInstallOptions): Promise<RunnerServiceStatus>;
export declare function getRunnerServiceStatus(config: RunnerConfig, dependencies?: ServiceDependencies): Promise<RunnerServiceStatus>;
export declare function restartRunnerService(config: RunnerConfig, dependencies?: ServiceDependencies): Promise<RunnerServiceStatus>;
export declare function uninstallRunnerService(config: RunnerConfig, dependencies?: ServiceDependencies): Promise<RunnerServiceStatus>;
export declare function disableRunnerServiceRestart(runnerHome?: string): Promise<void>;
export declare function readRunnerServiceLogs(dependencies?: ServiceDependencies, lines?: number): Promise<{
    logPath: string;
    stdoutLogPath: string;
    daemon: string[];
    stdout: string[];
}>;
export declare function renderLaunchAgentPlist(input: {
    executable: string;
    agentId: string;
    harness: SupportedHarnessKind;
    userHome: string;
    runnerHome: string;
    logPath: string;
    stdoutLogPath: string;
    enabledPath?: string;
}): string;
export declare function parseLaunchctlPrint(output: string): {
    state?: string;
    pid?: number;
};
export declare function renderSystemdUserUnit(input: {
    supervisor: string;
    userHome: string;
    runnerHome: string;
    enabledPath?: string;
}): string;
export declare function renderLinuxServiceSupervisor(input: {
    executable: string;
    agentId: string;
    harness: SupportedHarnessKind;
    logPath: string;
    stdoutLogPath: string;
}): string;
export declare function parseSystemctlShow(output: string): {
    loadState?: string;
    activeState?: string;
    subState?: string;
    mainPid?: number;
};
export declare function windowsTaskName(userId: string | undefined): string;
export declare function renderScheduledTaskXml(input: {
    executable: string;
    agentId: string;
    harness: SupportedHarnessKind;
    runnerHome: string;
    userId: string;
}): string;
export declare function renderWindowsRunCommandLine(input: {
    executable: string;
    agentId: string;
    harness: SupportedHarnessKind;
    runnerHome: string;
}): string;
export {};
