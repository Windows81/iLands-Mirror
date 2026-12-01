import { type AgentHarnessKind } from "../types.js";
export type ByoaUser = {
    id: string;
    name?: string;
    email?: string;
};
export type ByoaCredentials = {
    version: 1;
    authMode?: "oauth" | "device";
    issuer: string;
    clientId: string;
    accessToken: string;
    refreshToken?: string;
    expiresAt: number;
    user: ByoaUser;
    gatewayUrl?: string;
    authorizationId?: string;
    runnerId?: string;
    agentId?: string;
    harness?: AgentHarnessKind;
};
export declare function ilandsConfigDir(env?: NodeJS.ProcessEnv): string;
export declare function credentialsFilePath(env?: NodeJS.ProcessEnv): string;
export declare function credentialsFallbackFilePath(env?: NodeJS.ProcessEnv): string;
/** Change presentation only within an explicit human command; daemon JSON stays intact. */
export declare function withCredentialStoreReporter<T>(report: (event: string) => void, run: () => T): T;
export declare function saveAgentAccessCredentialsMirror(creds: ByoaCredentials, env?: NodeJS.ProcessEnv): void;
export declare function syncAgentAccessCredentials(creds: ByoaCredentials, env?: NodeJS.ProcessEnv): void;
export declare function dpapiCredentialsFilePath(env?: NodeJS.ProcessEnv): string;
export declare function loadCredentials(env?: NodeJS.ProcessEnv): ByoaCredentials | null;
export declare function saveCredentials(creds: ByoaCredentials, env?: NodeJS.ProcessEnv): void;
export declare function clearCredentials(env?: NodeJS.ProcessEnv): void;
