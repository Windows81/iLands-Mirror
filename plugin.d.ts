import type { AgentHarnessKind } from "./types.js";
export type PluginTarget = AgentHarnessKind;
type CommandResult = {
    exitCode: number;
    stdout: string;
    stderr: string;
};
type PluginInstallDependencies = {
    home?: string;
    env?: NodeJS.ProcessEnv;
    platform?: NodeJS.Platform;
    runCommand?: (command: string, args: string[], env?: NodeJS.ProcessEnv) => Promise<CommandResult>;
};
type RunnerSkillOptions = {
    platform?: NodeJS.Platform;
    windowsHostExecutable?: string;
};
export type PluginInstallResult = {
    written: string[];
    activated: string[];
};
export declare function installAgentPlugin(input: {
    target: PluginTarget;
}, dependencies?: PluginInstallDependencies): Promise<PluginInstallResult>;
export declare function resolveHermesHome(home: string, env: NodeJS.ProcessEnv, platform?: NodeJS.Platform): string;
export declare function runnerSkill(options?: RunnerSkillOptions): string;
export {};
