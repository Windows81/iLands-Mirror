export type HeartbeatWorkspace = {
    runtimeBinPath: string;
    skillsPath: string;
};
export declare function prepareHeartbeatWorkspace(workspacePath: string): Promise<HeartbeatWorkspace>;
export declare function materializeHeartbeatSkillBundle(targetPath: string): Promise<string>;
