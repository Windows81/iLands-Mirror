type PublicDeviceJwk = {
    kty?: string;
    crv?: string;
    x?: string;
    y?: string;
};
export type RunnerDeviceIdentity = {
    version: 1;
    runnerId: string;
    privateKeyPem: string;
    publicKey: PublicDeviceJwk;
    createdAt: string;
};
export declare function loadDeviceIdentity(home?: string): Promise<RunnerDeviceIdentity | null>;
export declare function loadOrCreateDeviceIdentity(home?: string): Promise<RunnerDeviceIdentity>;
export declare function signDevicePayload(identity: RunnerDeviceIdentity, payload: string): string;
export declare function createDeviceProof(identity: RunnerDeviceIdentity, activationId: string, nowSeconds?: number): {
    nonce: string;
    timestamp: number;
    signature: string;
};
export declare function runnerDeviceRefreshProofPayload(input: {
    authorizationId: string;
    runnerId: string;
    requestId: string;
    nonce: string;
    timestamp: number;
    refreshToken: string;
}): string;
export declare function createDeviceRefreshProof(identity: RunnerDeviceIdentity, authorizationId: string, requestId: string, refreshToken: string, nowSeconds?: number): {
    runnerId: string;
    requestId: string;
    nonce: string;
    timestamp: number;
    signature: string;
};
export declare function publicDeviceJwk(identity: RunnerDeviceIdentity): string;
export {};
