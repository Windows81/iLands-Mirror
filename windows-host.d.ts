import { type CapturedProcessResult } from "./captured-process.js";
import type { AgentHarnessKind } from "./types.js";
export type WindowsRuntimeTarget = "native-windows-user";
export type WindowsHostCapabilityState = "direct_runtime_ready" | "direct_runtime_permission_required" | "interactive_host_handoff_required" | "current_platform_runtime_required" | "unsupported_runtime_target";
export type WindowsHostCapability = {
    ready: boolean;
    state: WindowsHostCapabilityState;
    runtimeTarget: WindowsRuntimeTarget;
    selectedHarness?: AgentHarnessKind;
    executable?: string;
    reason?: string;
    hostProtocol?: number;
    minHostProtocol?: number;
    supportedHarnesses?: string[];
    activeRunnerVersion?: string;
    retryCommand?: string;
    message: string;
};
type WindowsHostProbeDependencies = {
    platform?: NodeJS.Platform;
    requireNativeWindows?: boolean;
    selectedHarness?: AgentHarnessKind;
    env?: NodeJS.ProcessEnv;
    userHome?: string;
    run?: (input: {
        command: string;
        args: string[];
        env: NodeJS.ProcessEnv;
        timeoutMs: number;
        maxOutputBytes: number;
    }) => Promise<CapturedProcessResult>;
};
export declare const RUNNER_WINDOWS_HOST_PROTOCOL = 1;
export declare const WINDOWS_NATIVE_CERTIFIED_HARNESSES: readonly ["claude-code", "codex"];
export declare function probeWindowsHost(dependencies?: WindowsHostProbeDependencies): Promise<WindowsHostCapability>;
export declare function assertWindowsHostReady(selectedHarness?: AgentHarnessKind): Promise<WindowsHostCapability>;
export {};
