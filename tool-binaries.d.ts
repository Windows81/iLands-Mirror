export type ToolBinaryKind = "dl" | "ilands";
/**
 * How to start a bundled tool: `command` plus the argument prefix that must
 * precede the tool's own argv. JavaScript entrypoints are executed through the
 * current Node runtime explicitly — shebang execution does not exist on
 * Windows, and even on POSIX the bundled runtime is the correct interpreter,
 * not whatever `node` PATH resolves to.
 */
export type ToolInvocation = {
    command: string;
    argsPrefix: string[];
};
export declare function toolInvocationFor(kind: ToolBinaryKind, env?: NodeJS.ProcessEnv, moduleDirectory?: string): ToolInvocation;
export declare function toolBinaryFor(kind: ToolBinaryKind, env?: NodeJS.ProcessEnv, moduleDirectory?: string): string;
