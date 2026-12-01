import { type InstalledManagedRuntime, type ManagedRuntimeInstallDependencies } from "../managed-runtime-install.js";
import type { AgentHarnessKind, HarnessAuthEnvironment, HarnessRuntimeSource, PreparedRuntimeSelection, RuntimeBinding } from "../types.js";
import { type CommandChecker, type HarnessReadinessResult } from "./preflight.js";
export type PreparedHarnessRuntime = {
    harness: AgentHarnessKind;
    runtimeSource: HarnessRuntimeSource;
    command: string;
    version?: string;
    environment?: HarnessAuthEnvironment;
    readiness: HarnessReadinessResult;
};
export type PrepareHarnessRuntimeDependencies = ManagedRuntimeInstallDependencies & {
    timeoutMs?: number;
    commandChecker?: CommandChecker;
    installManaged?: (harness: "claude-code" | "codex", dependencies: ManagedRuntimeInstallDependencies) => Promise<InstalledManagedRuntime>;
    preparedRuntime?: PreparedRuntimeSelection;
    refreshExternalSelection?: boolean;
};
/**
 * Resolve one Harness source exactly once. An existing binding is immutable:
 * it is checked in place and never auto-switched between external/managed.
 * A new Claude/Codex binding prefers a compatible external CLI and downloads
 * the managed component only when that command is genuinely absent.
 */
export declare function prepareHarnessRuntime(harness: AgentHarnessKind, binding: RuntimeBinding | undefined, dependencies?: PrepareHarnessRuntimeDependencies): Promise<PreparedHarnessRuntime>;
