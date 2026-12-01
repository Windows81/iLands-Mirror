import type { AgentHarnessKind } from "./types.js";
export declare const MAX_MANAGED_RUNTIME_COMPONENT_BYTES: number;
export type ManagedHarnessKind = Extract<AgentHarnessKind, "claude-code" | "codex">;
export type ManagedRuntimePlatform = "darwin-arm64" | "darwin-x64" | "linux-arm64" | "linux-x64" | "win32-x64";
export type ManagedRuntimeComponent = {
    schemaVersion: 1;
    harness: ManagedHarnessKind;
    platform: ManagedRuntimePlatform;
    version: string;
    file: string;
    key: string;
    sha256: string;
    checksumFile: string;
    checksumKey: string;
    size: number;
    entrypoint: string;
};
/**
 * Managed Harnesses are an on-demand fallback for onboarding and service
 * execution when an external Claude Code/Codex command is genuinely absent.
 * OpenClaw/Hermes/Pi are deliberately excluded because each already is the
 * user-owned runtime. Published components are selected only after strict
 * manifest validation.
 */
export declare function selectManagedRuntimeComponent(input: {
    managedRuntimes: unknown;
    harness: AgentHarnessKind;
    platform: ManagedRuntimePlatform;
}): ManagedRuntimeComponent | undefined;
export declare function parseManagedRuntimeComponent(value: unknown): ManagedRuntimeComponent | undefined;
