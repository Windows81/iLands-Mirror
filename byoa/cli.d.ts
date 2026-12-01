export type AuthCommandResult = {
    exitCode: number;
    stdout?: string;
    stderr?: string;
};
export declare function runLoginCommand(argv: readonly string[], env?: NodeJS.ProcessEnv): Promise<AuthCommandResult>;
export declare function runLogoutCommand(env?: NodeJS.ProcessEnv): AuthCommandResult;
export declare function runWhoamiCommand(env?: NodeJS.ProcessEnv): Promise<AuthCommandResult>;
