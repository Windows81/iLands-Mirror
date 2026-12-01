import type { AgentHarnessKind, HarnessCapabilities, HarnessProtocol } from "../types.js";
export type RunnerReleaseTarget = "darwin-arm64" | "darwin-x64" | "linux-arm64" | "linux-x64" | "win32-x64";
type HarnessReleaseTargetContract = {
    targetHarnesses: AgentHarnessKind[];
    certifiedHarnesses: AgentHarnessKind[];
};
type HarnessReleaseContract = {
    schemaVersion: 1;
    adapterImplementedHarnesses: AgentHarnessKind[];
    managedRuntimeHarnesses: Array<Extract<AgentHarnessKind, "claude-code" | "codex">>;
    windowsExternalRuntimeVersions: Record<Extract<AgentHarnessKind, "openclaw" | "hermes">, string>;
    targets: Record<RunnerReleaseTarget, HarnessReleaseTargetContract>;
};
export declare const HARNESS_RELEASE_CONTRACT: HarnessReleaseContract;
export declare const WINDOWS_EXTERNAL_RUNTIME_VERSIONS: Record<"openclaw" | "hermes", string>;
export type HarnessRuntimeMetadata = {
    displayName: string;
    protocol: HarnessProtocol;
    capabilities: HarnessCapabilities;
};
/**
 * Product-level Harness metadata. A Harness adapter may only advertise a
 * capability here after its protocol implementation and conformance tests
 * provide it; publication in agent.md remains a separate release gate.
 */
export declare const HARNESS_RUNTIME_CATALOG: Record<AgentHarnessKind, HarnessRuntimeMetadata>;
export declare function isHarnessPublishedOnNativePlatform(harness: AgentHarnessKind, platform: NodeJS.Platform): boolean;
export declare function isHarnessTargetedOnNativePlatform(harness: AgentHarnessKind, platform: NodeJS.Platform): boolean;
export declare function isHarnessAdapterImplemented(harness: AgentHarnessKind): boolean;
export declare function hasManagedRuntimeOnNativePlatform(harness: AgentHarnessKind, platform: NodeJS.Platform): boolean;
export {};
