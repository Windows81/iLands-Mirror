export type CapturedProcessResult = {
    exitCode: number;
    stdout: string;
    stderr: string;
};
export declare function runCapturedProcess(input: {
    command: string;
    args: string[];
    cwd?: string;
    env: NodeJS.ProcessEnv;
    timeoutMs: number;
    maxOutputBytes?: number;
}): Promise<CapturedProcessResult>;
