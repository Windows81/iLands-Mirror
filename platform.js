import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
// The Windows helpers below always use win32 path semantics regardless of
// host so the full matrix stays unit-testable from any development platform.
import { join, win32 as windowsPath } from "node:path";
export const SUPPORTED_PLATFORM_KEYS = [
    "darwin-arm64",
    "darwin-x64",
    "linux-arm64",
    "linux-x64",
    "win32-x64"
];
export function runnerPlatformKey(platform = process.platform, arch = process.arch) {
    const key = `${platform}-${arch}`;
    if (SUPPORTED_PLATFORM_KEYS.includes(key)) {
        return key;
    }
    throw new Error(`iLands Runner does not support ${platform} ${arch} (supported: ${SUPPORTED_PLATFORM_KEYS.join(", ")})`);
}
export function isSupportedPlatform(platform = process.platform, arch = process.arch) {
    return SUPPORTED_PLATFORM_KEYS.includes(`${platform}-${arch}`);
}
/**
 * The managed install root on Windows. Single source of truth — service.ts
 * and update.ts both resolve through here so the Scheduled Task, the update
 * chain, and install.ps1 (which mirrors this expression) agree on one
 * directory.
 */
export function windowsInstallRoot(env, userHome) {
    const localAppData = env.LOCALAPPDATA?.trim();
    return windowsPath.join(localAppData || windowsPath.join(userHome, "AppData", "Local"), "ilands-runner");
}
export function runnerInstallRoot(env, userHome, platform = process.platform) {
    return platform === "win32"
        ? windowsInstallRoot(env, userHome)
        : join(userHome, ".local", "share", "ilands-runner");
}
const WINDOWS_SHELL_SCRIPT_EXTENSIONS = new Set([".cmd", ".bat"]);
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
export function resolveSpawnInvocation(command, args, options = {}) {
    const platform = options.platform ?? process.platform;
    if (platform !== "win32") {
        return { command, args };
    }
    const env = options.env ?? process.env;
    const fileExists = options.fileExists ?? existsSync;
    const resolved = resolveWindowsCommandPath(command, env, fileExists) ?? command;
    if (WINDOWS_SHELL_SCRIPT_EXTENSIONS.has(windowsPath.extname(resolved).toLowerCase())) {
        const shim = resolveNodeShimTarget(resolved, options);
        if (shim) {
            return { command: shim.nodeBinary, args: [shim.script, ...args] };
        }
        const comspec = env.COMSPEC?.trim() || "cmd.exe";
        // /d: skip AutoRun; /s: preserve the quoted command line as-is; /c: run and exit.
        return {
            command: comspec,
            args: ["/d", "/s", "/c", buildCmdCommandLine(resolved, args)],
            windowsVerbatimArguments: true
        };
    }
    return { command: resolved, args };
}
export function resolveWindowsCommandPath(command, env, fileExists) {
    const extensions = windowsPathExtensions(env);
    // Match CreateProcess/cmd.exe resolution: a name is only final when it
    // already carries a PATHEXT extension; otherwise extensions are appended in
    // PATHEXT order. The bare name is deliberately never probed — npm installs
    // write an extension-less POSIX sh script next to every `.cmd` shim, and
    // probing the exact name first would resolve to that unrunnable file.
    const candidatesFor = (base) => {
        const extension = windowsPath.extname(base).toLowerCase();
        return extension !== "" && extensions.includes(extension)
            ? [base]
            : extensions.map((suffix) => `${base}${suffix}`);
    };
    if (windowsPath.isAbsolute(command) || command.includes("/") || command.includes("\\")) {
        return candidatesFor(command).find((candidate) => fileExists(candidate));
    }
    const pathEntries = (env.PATH ?? "").split(windowsPath.delimiter).filter(Boolean);
    for (const entry of pathEntries) {
        const match = candidatesFor(windowsPath.join(entry, command)).find((candidate) => fileExists(candidate));
        if (match) {
            return match;
        }
    }
    return undefined;
}
function windowsPathExtensions(env) {
    const raw = env.PATHEXT?.trim() || ".COM;.EXE;.BAT;.CMD";
    return raw
        .split(";")
        .map((extension) => extension.trim().toLowerCase())
        .filter((extension) => extension.startsWith("."));
}
/**
 * npm's cmd-shim (and this repo's own release wrapper) are one-line
 * trampolines of the shape `"…" "%dp0%\<relative>.js" %*` / `"%~dp0…\cli.js" %*`.
 * Recognize that shape and return the direct node invocation so argv reaches
 * the script byte-for-byte, with no cmd.exe re-parsing in between.
 */
export function resolveNodeShimTarget(shimPath, options = {}) {
    const env = options.env ?? process.env;
    const fileExists = options.fileExists ?? existsSync;
    const readFile = options.readFile ?? ((path) => readFileSync(path, "utf8"));
    let content;
    try {
        content = readFile(shimPath);
    }
    catch {
        return undefined;
    }
    // Managed Runner release wrapper: both the bundled node.exe and cli.js are
    // addressed relative to the shim. Resolve both rather than accidentally
    // probing a system Node from PATH during update validation.
    const bundledMatch = content.match(/"%(?:dp0%|~dp0)\\?([^"\r\n]*node\.exe)"\s+"%(?:dp0%|~dp0)\\?([^"\r\n]+\.(?:js|cjs|mjs))"\s+%\*/i);
    if (bundledMatch) {
        const shimDirectory = windowsPath.dirname(shimPath);
        const nodeBinary = windowsPath.normalize(windowsPath.join(shimDirectory, bundledMatch[1]));
        const script = windowsPath.normalize(windowsPath.join(shimDirectory, bundledMatch[2]));
        if (fileExists(nodeBinary) && fileExists(script)) {
            return { nodeBinary, script };
        }
    }
    // `%dp0%` / `%~dp0` both expand to the shim's directory (with a trailing
    // backslash); the relative part may start with `\` or `..`. The trailing
    // `%*` anchors the match to the argv-forwarding invocation line.
    const match = content.match(/"%(?:dp0%|~dp0)\\?([^"\r\n]+\.(?:js|cjs|mjs))"\s+%\*/i);
    if (!match) {
        return undefined;
    }
    const shimDirectory = windowsPath.dirname(shimPath);
    const script = windowsPath.normalize(windowsPath.join(shimDirectory, match[1]));
    if (!fileExists(script)) {
        return undefined;
    }
    // Same preference order as the shim itself: a sibling node.exe wins, then
    // PATH, then the Runner's own bundled runtime as a last resort.
    const sibling = windowsPath.join(shimDirectory, "node.exe");
    const nodeBinary = fileExists(sibling)
        ? sibling
        : resolveWindowsCommandPath("node", env, fileExists) ??
            options.nodeExecutable ??
            process.execPath;
    return { nodeBinary, script };
}
/**
 * cmd.exe command line for `/s /c` (fallback for non-shim batch files only —
 * spawn sites must pass the invocation's windowsVerbatimArguments through).
 * The whole command is wrapped in one outer quote pair, each argument is
 * double-quoted with embedded quotes doubled. Newlines and `%` are rejected
 * outright — batch argument forwarding cannot carry them safely, and every
 * argv that needs them takes the node-shim path instead.
 */
export function buildCmdCommandLine(command, args) {
    const quote = (value) => {
        if (/[\r\n\0]/.test(value)) {
            throw new Error("command arguments cannot contain newlines or NUL bytes");
        }
        if (value.includes("%")) {
            // cmd.exe expands %VAR% even inside double quotes; refuse rather than
            // silently letting environment contents leak into argv.
            throw new Error("command arguments cannot contain % when run through cmd.exe");
        }
        return `"${value.replaceAll('"', '""')}"`;
    };
    return `"${[command, ...args].map(quote).join(" ")}"`;
}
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
export function killProcessTree(pid, signal, fallbackKill, dependencies = {}) {
    const platform = dependencies.platform ?? process.platform;
    if (pid === undefined) {
        fallbackKill(signal);
        return;
    }
    if (platform === "win32") {
        const spawnImpl = dependencies.spawnImpl ?? spawn;
        try {
            const killer = spawnImpl("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
            killer.on("error", () => fallbackKill(signal));
            killer.on("exit", (code) => {
                if (code !== 0) {
                    fallbackKill(signal);
                }
            });
            killer.unref();
            return;
        }
        catch {
            fallbackKill(signal);
            return;
        }
    }
    const kill = dependencies.kill ?? process.kill;
    try {
        kill(-pid, signal);
        return;
    }
    catch {
        // The process group may already have exited.
    }
    fallbackKill(signal);
}
//# sourceMappingURL=platform.js.map