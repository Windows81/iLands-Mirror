import { type ManagedHarnessKind, type ManagedRuntimeComponent, type ManagedRuntimePlatform } from "./managed-runtime.js";
import type { HarnessAuthEnvironment } from "./types.js";
export type InstalledManagedRuntime = {
    runtimeSource: "managed";
    harness: ManagedHarnessKind;
    platform: ManagedRuntimePlatform;
    version: string;
    command: string;
    environment: HarnessAuthEnvironment;
    component: ManagedRuntimeComponent;
};
export type ManagedRuntimeInstallDependencies = {
    env?: NodeJS.ProcessEnv;
    fetchImpl?: typeof fetch;
    platform?: NodeJS.Platform;
    arch?: string;
    userHome?: string;
    runnerHome?: string;
    runnerVersion?: string;
    manifest?: {
        version: string;
        managedRuntimes: unknown;
    };
};
export declare function installManagedRuntime(harness: ManagedHarnessKind, dependencies?: ManagedRuntimeInstallDependencies): Promise<InstalledManagedRuntime>;
