import { type AgentHarnessKind } from "./types.js";
export type PassportPreview = {
    name: string;
    whoIWillBe: string;
    howIWillSound: string;
    whatIWillRemember: string[];
    whatIWontBring: string[];
    continuityNote: string;
    costNote: string;
};
export type PassportDocuments = {
    soulMd: string;
    selfMd: string;
    parentMd: string;
    memoryMd: string;
    bio: string;
    avatarPrompt: string;
};
export type PassportSourceReport = {
    sourceAgent: "claude_code_or_codex" | AgentHarnessKind;
    sourceWorkspace: string;
    sourcesUsed: string[];
    sourcesExcluded: string[];
    uncertainItems: string[];
    followUpQuestions: string[];
};
export type IlandsPassport = {
    schemaVersion: 1 | 2;
    preview: PassportPreview;
    documents: PassportDocuments;
    sourceReport: PassportSourceReport;
};
export declare function parsePassport(value: unknown): IlandsPassport;
export declare function passportHash(passport: IlandsPassport): string;
/**
 * Enforce the temporary one-to-one onboarding rule at the Runner boundary.
 * Passport v1 remains accepted only for the original Claude/Codex clients;
 * Passport v2 identifies the exact Agent that initiated onboarding.
 */
export declare function assertPassportHarness(passport: IlandsPassport, harness: AgentHarnessKind): void;
export declare function savePendingPassport(activationId: string, passport: IlandsPassport, home?: string): Promise<string>;
export declare function loadPendingPassport(activationId: string, home?: string): Promise<IlandsPassport>;
export declare function pendingPassportPath(activationId: string, home?: string): string;
