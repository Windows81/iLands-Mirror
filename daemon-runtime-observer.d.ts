import type { DaemonStatusTransition } from "./daemon-status.js";
import { reportRunnerRuntimeState } from "./runtime-status.js";
import { showHarnessAuthRequiredNotification } from "./system-notification.js";
import { reportConfiguredRunnerDeviceAuthState } from "./runner-events.js";
import type { SupportedHarnessKind } from "./harness/types.js";
type ObserverLog = (event: string, fields: Record<string, string | number>) => void;
export declare function createDaemonRuntimeObserver(input: {
    agentId: string;
    harness: SupportedHarnessKind;
    env?: NodeJS.ProcessEnv;
    platform?: NodeJS.Platform;
    reportRuntimeState?: typeof reportRunnerRuntimeState;
    reportDeviceAuthState?: typeof reportConfiguredRunnerDeviceAuthState;
    showNotification?: typeof showHarnessAuthRequiredNotification;
    log?: ObserverLog;
}): (transition: DaemonStatusTransition) => Promise<void>;
export {};
