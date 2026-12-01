import { type ByoaCredentials } from "./store.js";
export declare const DEFAULT_BYOA_GATEWAY_URL = "https://staging-edge.ilands.ai";
export declare const DEFAULT_OAUTH_ISSUER = "https://clerk.ilands.ai";
export declare const DEFAULT_OAUTH_CLIENT_ID = "fIQZIN6q7FhwiF4z";
type FetchLike = typeof fetch;
/** Terminal credential state: the stored credential can no longer be
 *  refreshed automatically and a human must re-authorize. Deliberately a
 *  distinct type so the daemon can stop blind retrying and surface a
 *  precise remedy instead of the old misleading "run auth refresh" text
 *  (auth refresh fails identically in this state). */
export declare class CredentialReauthRequiredError extends Error {
    readonly reauthRequired = true;
    readonly reason: "credentials_missing_or_inaccessible" | "refresh_credential_missing_or_inaccessible";
    constructor(reason: "credentials_missing_or_inaccessible" | "refresh_credential_missing_or_inaccessible", message: string);
}
export declare class RunnerDeviceAuthRefreshError extends Error {
    readonly status: number;
    readonly body: unknown;
    readonly code: string | undefined;
    constructor(status: number, body: unknown);
}
export declare function byoaGatewayUrlFor(creds: ByoaCredentials | null, env?: NodeJS.ProcessEnv): string;
export declare function loadFreshCredentials(env?: NodeJS.ProcessEnv, fetchImpl?: FetchLike, options?: {
    refreshWithinSeconds?: number;
}): Promise<ByoaCredentials | null>;
export declare function byoaToolEnv(inheritedEnv?: NodeJS.ProcessEnv): Record<string, string>;
export {};
