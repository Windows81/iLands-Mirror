export type RunnerDeviceRefreshAttempt = {
    version: 1;
    authorizationId: string;
    runnerId: string;
    requestId: string;
    refreshTokenHash: string;
    createdAt: string;
};
export declare function loadOrCreateDeviceRefreshAttempt(input: {
    runnerHome: string;
    authorizationId: string;
    runnerId: string;
    refreshToken: string;
    now?: () => Date;
    requestId?: string;
}): Promise<RunnerDeviceRefreshAttempt>;
export declare function clearDeviceRefreshAttempt(runnerHome: string, requestId: string): Promise<void>;
export declare function loadDeviceRefreshAttempt(runnerHome: string): Promise<RunnerDeviceRefreshAttempt | null>;
export declare function deviceRefreshAttemptPath(runnerHome: string): string;
