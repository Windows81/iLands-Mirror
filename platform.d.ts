import { spawn } from "node:child_process";
/**
 * Platform plumbing for the Runner's managed distribution matrix.
 *
 * Everything here is dependency-injected so the full matrix is unit-testable
 * from any host platform; production callers use the zero-argument defaults.
 */
export type RunnerPlatformKey = "darwin-arm64" | "darwin-x64" | "linux-arm64" | "linux-x64" | "win32-x64";
export declare const SUPPORTED_PLATFORM_KEYS: readonly RunnerPlatformKey[];
export declare function runnerPlatformKey(platform?: NodeJS.Platform, arch?: string): RunnerPlatformKey;
export declare function isSupportedPlatform(platform?: NodeJS.Platform, arch?: string): boolean;
/**
 * The managed install root on Windows. Single source of truth — service.ts
 * and update.ts both resolve through here so the Scheduled Task, the update
 * chain, and install.ps1 (which mirrors this expression) agree on one
 * directory.
 */
export declare function windowsInstallRoot(env: NodeJS.ProcessEnv, userHome: string): string;
export declare function runnerInstallRoot(env: NodeJS.ProcessEnv, userHome: string, platform?: NodeJS.Platform): string;
export type SpawnInvocation = {
    command: string;
    args: string[];
    /**
     * Set when `args` carry a pre-built cmd.exe command line. Spawn sites must
     * forward this to spawn()/execFile(): without it libuv re-quotes the
     * argument with backslash escapes cmd.exe does not understand, and the
     * invocation fails on every run.
     */
    windowsVerbatimArguments?: boolean;
};
export type ResolveSpawnOptions = {
    platform?: NodeJS.Platform;
    env?: NodeJS.ProcessEnv;
    fileExists?: (path: string) => boolean;
    readFile?: (path: string) => string;
    nodeExecutable?: string;
};
/**
 * Node's spawn(shell:false) cannot start `.cmd`/`.bat` shims directly on
 * Windows (npm global installs — `claude`, `codex`, `dl` — are exactly such
 * shims), and bare command names are not resolved through PATHEXT. Resolve
 * the command ourselves; for npm-style cmd shims, resolve straight through to
 * the underlying `node <script.js>` invocation — batch `%*` forwarding cannot
 * carry newlines or `%` (both occur in ordinary Runner argv, e.g. multi-line
 * `--system-prompt` values and percent-encoded URLs), so bypassing cmd.exe is
 * the only lossless path. Only non-shim batch files fall back to a
 * `cmd.exe /d /s /c` wrapper (with verbatim args, see SpawnInvocation).
 *
 * On POSIX platforms this is the identity function.
 */
export declare function resolveSpawnInvocation(command: string, args: string[], options?: ResolveSpawnOptions): SpawnInvocation;
export declare function resolveWindowsCommandPath(command: string, env: NodeJS.ProcessEnv, fileExists: (path: string) => boolean): string | undefined;
/**
 * npm's cmd-shim (and this repo's own release wrapper) are one-line
 * trampolines of the shape `"…" "%dp0%\<relative>.js" %*` / `"%~dp0…\cli.js" %*`.
 * Recognize that shape and return the direct node invocation so argv reaches
 * the script byte-for-byte, with no cmd.exe re-parsing in between.
 */
export declare function resolveNodeShimTarget(shimPath: string, options?: ResolveSpawnOptions): {
    nodeBinary: string;
    script: string;
} | undefined;
/**
 * cmd.exe command line for `/s /c` (fallback for non-shim batch files only —
 * spawn sites must pass the invocation's windowsVerbatimArguments through).
 * The whole command is wrapped in one outer quote pair, each argument is
 * double-quoted with embedded quotes doubled. Newlines and `%` are rejected
 * outright — batch argument forwarding cannot carry them safely, and every
 * argv that needs them takes the node-shim path instead.
 */
export declare function buildCmdCommandLine(command: string, args: string[]): string;
export type KillTreeDependencies = {
    platform?: NodeJS.Platform;
    kill?: (pid: number, signal: NodeJS.Signals) => void;
    spawnImpl?: typeof spawn;
};
/**
 * Terminate a spawned child and everything under it.
 *
 * POSIX: the child is spawned detached (its own process group), so signal the
 * group; fall back to the single pid if the group is already gone.
 * Windows: `taskkill /T /F` walks the child tree; if it cannot (spawn error
 * or non-zero exit, e.g. access denied on an elevated child), fall back to
 * killing the direct child so the caller's close event still fires. There is
 * no graceful signal on Windows — SIGTERM and SIGKILL both map to forced
 * termination.
 */
export declare function killProcessTree(pid: number | undefined, signal: NodeJS.Signals, fallbackKill: (signal: NodeJS.Signals) => void, dependencies?: KillTreeDependencies): void;
