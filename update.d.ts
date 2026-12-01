import { installManagedRuntime } from "./managed-runtime-install.js";
import { type RunnerPlatformKey } from "./platform.js";
import { type RuntimeBinding } from "./types.js";
export declare const DEFAULT_UPDATE_BASE_URL = "https://ilands.ai/runner";
export type ReleaseArtifact = {
    file: string;
    key: string;
    sha256: string;
    checksumFile: string;
    checksumKey: string;
    size: number;
    supportedHarnesses?: string[];
    hostProtocol?: number;
    minHostProtocol?: number;
    hostFile?: "host/ilands-runner.exe";
};
/**
 * Resolved single-platform view of a release. Wire formats:
 * - `releases/latest/manifest.json`: the single canonical release manifest;
 *   it has no schema/channel state and contains the complete platform matrix.
 * - `manifest.json` (schemaVersion 1): darwin-arm64 only; kept published so
 *   already-installed 0.1.x Runners keep updating.
 * - `manifest-v2.json` (schemaVersion 2): `artifacts` keyed by platform key
 *   (`darwin-arm64` / `darwin-x64` / `linux-arm64` / `linux-x64` /
 *   `win32-x64`).
 */
export type ReleaseManifest = {
    sourceFormat: "canonical" | "legacy-v1" | "legacy-v2";
    version: string;
    platformKey: RunnerPlatformKey;
    publishedAt: string;
    artifact: ReleaseArtifact;
    managedRuntimes?: unknown;
};
export type UpdateSettings = {
    schemaVersion: 1;
    autoUpdate: boolean;
};
export type ActiveReleasePointer = {
    schemaVersion: 1;
    version: string;
    updatedAt: string;
};
export type UpdateState = {
    schemaVersion: 1;
    status: "pending" | "healthy" | "rolled_back" | "failed";
    fromVersion: string;
    toVersion: string;
    previousTarget: string;
    newTarget: string;
    attempts: number;
    updatedAt: string;
    error?: string;
    previousRuntimeBinding?: RuntimeBinding;
    newRuntimeBinding?: RuntimeBinding;
};
export type UpdateCheckResult = {
    currentVersion: string;
    latestVersion: string;
    available: boolean;
    managedInstall: boolean;
    manifest: ReleaseManifest;
};
export type UpdateApplyResult = UpdateCheckResult & {
    activated: boolean;
    releasePath?: string;
    blockedReason?: "previously_failed";
};
export type PendingUpdateStartResult = {
    action: "none" | "starting" | "rolled_back";
    state?: UpdateState;
};
export type UpdateDependencies = {
    env?: NodeJS.ProcessEnv;
    fetchImpl?: typeof fetch;
    now?: () => Date;
    platform?: NodeJS.Platform;
    arch?: string;
    runnerVersion?: string;
    runnerHome?: string;
    userHome?: string;
    canActivate?: () => boolean;
    allowFailedVersionRetry?: boolean;
    installManagedRuntimeImpl?: typeof installManagedRuntime;
    windowsHostContract?: {
        hostProtocol: number;
        minHostProtocol: number;
        supportedHarnesses: string[];
    };
};
export declare function parseReleaseManifest(value: unknown, platformKey?: RunnerPlatformKey): ReleaseManifest | null;
export declare function compareSemver(left: string, right: string): number;
export declare function loadUpdateSettings(dependencies?: UpdateDependencies): Promise<UpdateSettings>;
export declare function setAutoUpdate(autoUpdate: boolean, dependencies?: UpdateDependencies): Promise<UpdateSettings>;
export declare function checkForUpdate(dependencies?: UpdateDependencies): Promise<UpdateCheckResult>;
export declare function applyUpdate(dependencies?: UpdateDependencies): Promise<UpdateApplyResult>;
export declare function loadUpdateState(dependencies?: UpdateDependencies): Promise<UpdateState | undefined>;
export declare function preparePendingDaemonUpdate(dependencies?: UpdateDependencies): Promise<PendingUpdateStartResult>;
export declare function confirmPendingUpdateHealthy(dependencies?: UpdateDependencies): Promise<UpdateState | undefined>;
export declare function rollbackPendingUpdate(reason: string, dependencies?: UpdateDependencies): Promise<UpdateState>;
export declare function updateStatus(dependencies?: UpdateDependencies): Promise<{
    currentVersion: string;
    autoUpdate: boolean;
    managedInstall: boolean;
    state?: UpdateState;
}>;
export declare function pruneOldReleases(dependencies?: UpdateDependencies): Promise<void>;
export declare function pruneOldManagedRuntimes(state: UpdateState, dependencies?: UpdateDependencies): Promise<void>;
export declare function isManagedInstall(version?: string, dependencies?: UpdateDependencies): Promise<boolean>;
export declare function parseActiveReleasePointer(value: unknown): ActiveReleasePointer | null;
export declare function readActiveReleasePointer(dependencies?: UpdateDependencies): Promise<ActiveReleasePointer | undefined>;
export declare function writeActiveReleasePointer(version: string, dependencies?: UpdateDependencies): Promise<ActiveReleasePointer>;
export declare function isSafeArchiveEntry(entry: string, expectedRoot: string): boolean;
