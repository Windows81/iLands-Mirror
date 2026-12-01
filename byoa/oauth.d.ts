import type { ByoaCredentials, ByoaUser } from "./store.js";
export declare class ByoaOauthError extends Error {
    readonly hint?: string;
    constructor(message: string, hint?: string);
}
export declare const DEFAULT_LOGIN_TIMEOUT_MS: number;
type TokenResponse = {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
    token_type?: string;
    scope?: string;
};
type FetchLike = typeof fetch;
export declare function generatePkce(): {
    verifier: string;
    challenge: string;
};
export declare function exchangeCode(args: {
    issuer: string;
    clientId: string;
    code: string;
    redirectUri: string;
    verifier: string;
    fetchImpl?: FetchLike;
}): Promise<TokenResponse>;
export declare function refreshAccessToken(args: {
    issuer: string;
    clientId: string;
    refreshToken: string;
    fetchImpl?: FetchLike;
}): Promise<TokenResponse>;
export declare function fetchUserinfo(args: {
    issuer: string;
    accessToken: string;
    fetchImpl?: FetchLike;
}): Promise<ByoaUser>;
export declare function buildAuthorizeUrl(args: {
    issuer: string;
    clientId: string;
    redirectUri: string;
    challenge: string;
    state: string;
}): string;
export declare function openBrowser(url: string, options?: {
    platform?: NodeJS.Platform;
    env?: NodeJS.ProcessEnv;
    confirmationMs?: number;
}): Promise<boolean>;
export declare function browserSessionAvailable(platform?: NodeJS.Platform, env?: NodeJS.ProcessEnv): boolean;
export declare function oauthLoopbackPort(authorizeUrl: string): number | undefined;
export declare function manualBrowserInstructions(authorizeUrl: string): string;
export declare function browserInvocation(url: string, platform?: NodeJS.Platform): {
    command: string;
    args: string[];
};
export declare function runLoginFlow(opts: {
    issuer: string;
    clientId: string;
    gatewayUrl?: string;
    timeoutMs?: number;
    fetchImpl?: FetchLike;
    onAuthorizeUrl?: (url: string) => void | Promise<void>;
}): Promise<ByoaCredentials>;
export {};
