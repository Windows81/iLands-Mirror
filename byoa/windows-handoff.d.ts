import { type IlandsPassport } from "../passport.js";
import type { AgentHarnessKind } from "../types.js";
export type WindowsHandoffHarness = Extract<AgentHarnessKind, "claude-code" | "codex">;
export type WindowsHandoffCreationResult = {
    state: "interactive_host_handoff_required";
    handoffRef: string;
    expiresAt: string;
    bootstrapCommand: string;
};
export declare function requireWindowsHandoffHarness(harness: AgentHarnessKind): WindowsHandoffHarness;
export declare function createWindowsOnboardingHandoff(input: {
    passport: IlandsPassport;
    harness: AgentHarnessKind;
    gatewayUrl: string;
}): Promise<WindowsHandoffCreationResult>;
export declare function windowsHandoffToken(handoffRef: string, claimSecret: string): string;
