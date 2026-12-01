import { type CommandChecker } from "./harness/preflight.js";
import type { SupportedHarnessKind } from "./harness/types.js";
import { type ByoaCredentials } from "./byoa/store.js";
export type DoctorCheckSeverity = "info" | "warning" | "error";
export type DoctorCheck = {
    name: string;
    ok: boolean;
    severity: DoctorCheckSeverity;
    message: string;
    details?: Record<string, unknown>;
};
export type DoctorReport = {
    ok: boolean;
    runnerHome: string;
    configPath: string;
    apiBaseUrl: string;
    readyForDaemon: boolean;
    selectedHarness?: SupportedHarnessKind;
    checks: DoctorCheck[];
};
export declare function buildDoctorReport(input?: {
    home?: string;
    commandChecker?: CommandChecker;
    credentialLoader?: () => ByoaCredentials | null;
    nowEpochSeconds?: number;
    timeoutMs?: number;
    platform?: NodeJS.Platform;
    harness?: SupportedHarnessKind;
}): Promise<DoctorReport>;
