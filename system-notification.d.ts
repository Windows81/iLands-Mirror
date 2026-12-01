import { runCapturedProcess } from "./captured-process.js";
import type { SupportedHarnessKind } from "./harness/types.js";
type ProcessRunner = typeof runCapturedProcess;
export type SystemNotificationResult = {
    shown: true;
} | {
    shown: false;
    reason: string;
};
export declare function showHarnessAuthRequiredNotification(input: {
    harness: SupportedHarnessKind;
    platform?: NodeJS.Platform;
    env?: NodeJS.ProcessEnv;
    runProcess?: ProcessRunner;
}): Promise<SystemNotificationResult>;
export declare function harnessAuthNotificationInvocation(harness: SupportedHarnessKind, platform: NodeJS.Platform): {
    command: string;
    args: string[];
} | undefined;
export {};
