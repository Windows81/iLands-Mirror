import { type JsonWebKey } from "node:crypto";
import { type IlandsPassport } from "../passport.js";
import type { AgentHarnessKind } from "../types.js";
export type WindowsHandoffHarness = Extract<AgentHarnessKind, "claude-code" | "codex">;
export type WindowsHandoffAad = {
    schemaVersion: 1;
    handoffRef: string;
    runtimeTarget: "native-windows-user";
    harness: WindowsHandoffHarness;
    passportHash: string;
    expiresAt: string;
};
export type WindowsHandoffEnvelope = {
    keyId: string;
    algorithm: "RSA-OAEP-256+A256GCM";
    wrappedKey: string;
    nonce: string;
    ciphertext: string;
    aad: WindowsHandoffAad;
};
export type EncryptedWindowsHandoff = {
    handoffRef: string;
    claimToken: string;
    expiresAt: string;
    passportHash: string;
    envelope: WindowsHandoffEnvelope;
};
export declare function encryptWindowsHandoff(input: {
    passport: IlandsPassport;
    harness: WindowsHandoffHarness;
    keyId: string;
    publicKeyJwk: JsonWebKey;
    nowMilliseconds?: number;
    handoffRef?: string;
    claimToken?: string;
}): Promise<EncryptedWindowsHandoff>;
export declare function windowsHandoffToken(handoffRef: string, claimToken: string): string;
