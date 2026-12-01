import { accessSync, constants, existsSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, isAbsolute, join, resolve, win32 as windowsPath } from "node:path";
import { runCapturedProcess } from "../captured-process.js";
import { resolveWindowsCommandPath } from "../platform.js";
import { CLAUDE_CODE_SANDBOX_URL, harnessInstallUrl } from "../product-links.js";
import { buildSafeProcessEnv } from "../safe-env.js";
import { isHarnessPublishedOnNativePlatform, WINDOWS_EXTERNAL_RUNTIME_VERSIONS, } from "./catalog.js";
export const DEFAULT_HARNESS_PREFLIGHT_TIMEOUT_MS = 15_000;
const HARNESS_PREFLIGHT_DESCRIPTORS = {
    "claude-code": {
        displayName: "Claude Code",
        defaultCommand: "claude",
        commandEnv: "ILANDS_RUNNER_CLAUDE_BIN",
        versionRequirement: {
            minInclusive: parseVersionLiteral("1.0.0"),
            maxExclusive: parseVersionLiteral("3.0.0")
        },
        authStatusArgs: ["auth", "status"],
        authFailureAction: "login",
        loginCommand: "claude auth login",
        runtimeCapabilityProbes: [
            {
                name: "claude stream-json runtime",
                args: [
                    "-p",
                    "--input-format",
                    "stream-json",
                    "--output-format",
                    "stream-json",
                    "--replay-user-messages",
                    "--verbose",
                    "--no-session-persistence",
                    "--permission-mode",
                    "dontAsk",
                    "--help"
                ]
            },
            {
                name: "claude isolated MCP configuration",
                args: [
                    "-p",
                    "--mcp-config",
                    "{}",
                    "--strict-mcp-config",
                    "--settings",
                    "{}",
                    "--help"
                ]
            }
        ],
        onboardingCapabilityProbes: [],
        requiresLinuxSandbox: true
    },
    codex: {
        displayName: "Codex",
        defaultCommand: "codex",
        commandEnv: "ILANDS_RUNNER_CODEX_BIN",
        versionRequirement: {
            minInclusive: parseVersionLiteral("0.1.0"),
            maxExclusive: parseVersionLiteral("2.0.0")
        },
        authStatusArgs: ["login", "status"],
        authFailureAction: "login",
        loginCommand: "codex login",
        runtimeCapabilityProbes: [
            {
                name: "codex app-server",
                args: [
                    "app-server",
                    "-c",
                    "sandbox_workspace_write.network_access=true",
                    "--help"
                ]
            }
        ],
        onboardingCapabilityProbes: [
            {
                name: "codex plugin marketplace add",
                args: ["plugin", "marketplace", "add", "--help"]
            },
            {
                name: "codex plugin add",
                args: ["plugin", "add", "--help"]
            }
        ],
        requiresLinuxSandbox: false
    },
    openclaw: {
        displayName: "OpenClaw",
        defaultCommand: "openclaw",
        commandEnv: "ILANDS_RUNNER_OPENCLAW_BIN",
        versionRequirement: {
            minInclusive: parseVersionLiteral("2026.7.1"),
            maxExclusive: parseVersionLiteral("3000.0.0")
        },
        // Native Windows is certified against an explicit upstream build. Bumps
        // require the Windows credentialed E2E evidence gate; macOS/Linux retain
        // their existing compatibility range.
        windowsExactVersion: WINDOWS_EXTERNAL_RUNTIME_VERSIONS.openclaw,
        authStatusArgs: ["models", "status", "--check", "--json"],
        authFailureAction: "login",
        loginCommand: "openclaw setup",
        runtimeCapabilityProbes: [
            {
                name: "openclaw stable agent JSON protocol",
                args: ["agent", "--help"],
                requiredOutputFragments: ["--message-file", "--session-key", "--json"]
            }
        ],
        onboardingCapabilityProbes: [],
        requiresLinuxSandbox: false
    },
    hermes: {
        displayName: "Hermes",
        defaultCommand: "hermes",
        commandEnv: "ILANDS_RUNNER_HERMES_BIN",
        versionRequirement: {
            minInclusive: parseVersionLiteral("0.1.0"),
            maxExclusive: parseVersionLiteral("2.0.0")
        },
        windowsExactVersion: WINDOWS_EXTERNAL_RUNTIME_VERSIONS.hermes,
        authStatusArgs: ["doctor"],
        authFailureAction: "configure",
        loginCommand: "hermes acp --setup",
        runtimeCapabilityProbes: [
            {
                name: "hermes ACP",
                args: ["acp", "--check"]
            }
        ],
        onboardingCapabilityProbes: [],
        requiresLinuxSandbox: false
    },
    pi: {
        displayName: "Pi",
        defaultCommand: "pi",
        commandEnv: "ILANDS_RUNNER_PI_BIN",
        versionRequirement: {
            minInclusive: parseVersionLiteral("0.84.1"),
            maxExclusive: parseVersionLiteral("2.0.0")
        },
        // `pi auth check` requires the caller to name an underlying provider or
        // model. Runner deliberately does not own that choice. Starting native
        // RPC with an ignored stdin performs Pi's own configured-model/readiness
        // gate and exits cleanly on EOF without making a provider request.
        authStatusArgs: ["--mode", "rpc", "--no-session"],
        authFailureAction: "login",
        loginCommand: "pi (then run /login)",
        runtimeCapabilityProbes: [
            {
                name: "pi JSONL RPC",
                args: ["--mode", "rpc", "--help"]
            }
        ],
        onboardingCapabilityProbes: [],
        requiresLinuxSandbox: false
    }
};
export function commandForHarness(harness, env = process.env, pinnedCommand) {
    const pinned = pinnedCommand?.trim();
    if (pinned) {
        return pinned;
    }
    const descriptor = HARNESS_PREFLIGHT_DESCRIPTORS[harness];
    return env[descriptor.commandEnv]?.trim() || descriptor.defaultCommand;
}
export function resolveHarnessCommand(harness, options = {}) {
    const env = options.env ?? process.env;
    const platform = options.platform ?? process.platform;
    const command = commandForHarness(harness, env, options.pinnedCommand);
    if (platform === "win32") {
        return resolveWindowsCommandPath(command, env, options.fileExists ?? existsSync) ?? resolveKnownWindowsHarnessCommand(harness, env, options.fileExists ?? existsSync) ?? command;
    }
    return resolvePosixCommandPath(command, env, options.fileExecutable ?? isExecutableFile) ?? command;
}
export async function checkHarnessAvailable(harness, timeoutMs = 2000, commandChecker = checkCommandAvailable, options = {}) {
    const command = resolveHarnessCommand(harness, options);
    const result = await commandChecker(command, ["--version"], timeoutMs, options.env);
    return applyHarnessVersionPolicy(harness, result, options.platform ?? process.platform);
}
export async function checkHarnessAuthenticated(harness, timeoutMs = DEFAULT_HARNESS_PREFLIGHT_TIMEOUT_MS, commandChecker = checkCommandAvailable, options = {}) {
    const command = resolveHarnessCommand(harness, options);
    const result = await commandChecker(command, authStatusArgs(harness), timeoutMs, options.env);
    const loginCommand = harnessLoginCommand(harness);
    const failureAction = HARNESS_PREFLIGHT_DESCRIPTORS[harness].authFailureAction;
    const action = !result.ok && result.failureReason === "timeout"
        ? "retry"
        : failureAction;
    const retryCommand = `ilands-runner doctor --harness ${harness}`;
    const remedy = action === "retry" ? retryCommand : loginCommand;
    return {
        ok: result.ok,
        harness,
        command,
        remedy,
        action,
        ...(result.failureReason ? { failureReason: result.failureReason } : {}),
        message: result.ok
            ? `${displayName(harness)} authentication is available`
            : action === "retry"
                ? `${displayName(harness)} readiness check timed out. Wait briefly, then rerun \`${retryCommand}\`; do not replace the Harness or start a new login solely because of this timeout.`
                : `${displayName(harness)} ${action === "configure"
                    ? "runtime configuration"
                    : "authentication"} is required; run \`${remedy}\` in an interactive terminal, then rerun \`${retryCommand}\``
    };
}
export async function checkHarnessReady(harness, timeoutMs = DEFAULT_HARNESS_PREFLIGHT_TIMEOUT_MS, commandChecker = checkCommandAvailable, options = {}) {
    const platform = options.platform ?? process.platform;
    if (!isHarnessAllowedForPreflight(harness, platform, options.env)) {
        const command = resolveHarnessCommand(harness, options);
        const installUrl = harnessInstallUrl(harness);
        const loginCommand = harnessLoginCommand(harness);
        const retryCommand = `ilands-runner doctor --harness ${harness}`;
        const remedy = `${displayName(harness)} is not published for native ${platform}; use it only from a published macOS/Linux Runner artifact`;
        return {
            ok: false,
            harness,
            command,
            message: `${remedy}. Do not substitute WSL or another Harness.`,
            failureReason: "unsupported_platform",
            available: false,
            authenticated: false,
            action: "unsupported_platform",
            installUrl,
            loginCommand,
            retryCommand,
            remedy
        };
    }
    const available = await checkHarnessAvailable(harness, timeoutMs, commandChecker, options);
    const loginCommand = harnessLoginCommand(harness);
    const installUrl = harnessInstallUrl(harness);
    const retryCommand = `ilands-runner doctor --harness ${harness}`;
    if (!available.ok) {
        const action = options.runtimeSource === "managed"
            ? "update_or_repair"
            : available.failureReason === "not_found"
                ? "install"
                : "update_or_repair";
        const remedy = options.runtimeSource === "managed"
            ? `Repair the pinned managed component with \`ilands-runner harness prepare --harness ${harness}\``
            : action === "install"
                ? `Install ${displayName(harness)} from ${installUrl}`
                : `Update or repair ${displayName(harness)} using ${installUrl}`;
        return {
            ...available,
            available: false,
            authenticated: false,
            action,
            installUrl,
            loginCommand,
            retryCommand,
            message: `${displayName(harness)} ${options.runtimeSource === "managed" ? "managed component" : "CLI"} is ${action === "install"
                ? "not installed or not available on PATH"
                : options.runtimeSource === "managed"
                    ? "missing, corrupt, or not usable by iLands Runner"
                    : "installed but not usable by iLands Runner"}. ${options.runtimeSource === "managed"
                ? remedy
                : `iLands Runner does not repair external Harness CLIs. ${remedy}`}, then rerun \`${retryCommand}\`.`,
            remedy
        };
    }
    const prerequisites = await checkHarnessPlatformPrerequisites(harness, timeoutMs, commandChecker, options);
    if (!prerequisites.ok) {
        return {
            ...available,
            ok: false,
            available: true,
            authenticated: false,
            action: "install_platform_prerequisites",
            installUrl,
            loginCommand,
            retryCommand,
            remedy: prerequisites.remedy,
            message: prerequisites.message,
            platformPrerequisites: prerequisites.platformPrerequisites,
            documentationUrl: CLAUDE_CODE_SANDBOX_URL
        };
    }
    const capability = await checkHarnessCapabilities(harness, available.command, timeoutMs, commandChecker, options.env, options.capabilities ?? "runtime");
    if (!capability.ok) {
        const remedy = options.runtimeSource === "managed"
            ? `Repair the pinned managed component with \`ilands-runner harness prepare --harness ${harness}\``
            : `Update or repair ${displayName(harness)} using ${installUrl}`;
        return {
            ...available,
            ok: false,
            available: true,
            authenticated: false,
            action: "update_or_repair",
            installUrl,
            loginCommand,
            retryCommand,
            remedy,
            message: `${displayName(harness)} CLI is installed but does not provide the ` +
                `Runner capability \`${capability.name}\`. ${remedy}, then rerun ` +
                `\`${retryCommand}\`.`
        };
    }
    const auth = await checkHarnessAuthenticated(harness, timeoutMs, commandChecker, { ...options, pinnedCommand: available.command });
    return {
        ...available,
        available: true,
        ok: auth.ok,
        authenticated: auth.ok,
        action: auth.ok ? "none" : auth.action,
        installUrl,
        loginCommand,
        retryCommand,
        remedy: auth.ok ? retryCommand : auth.remedy,
        message: auth.ok
            ? `${available.message}; authenticated`
            : auth.message
    };
}
function isHarnessAllowedForPreflight(harness, platform, _env) {
    return isHarnessPublishedOnNativePlatform(harness, platform);
}
async function checkHarnessCapabilities(harness, command, timeoutMs, commandChecker, env, capabilities) {
    for (const probe of harnessCapabilityProbes(harness, capabilities)) {
        const result = await commandChecker(command, probe.args, timeoutMs, env);
        const output = `${result.versionOutput ?? ""}\n${result.message}`;
        if (!result.ok ||
            probe.requiredOutputFragments?.some((fragment) => !output.includes(fragment))) {
            return { ok: false, name: probe.name };
        }
    }
    return { ok: true };
}
function harnessCapabilityProbes(harness, capabilities) {
    const descriptor = HARNESS_PREFLIGHT_DESCRIPTORS[harness];
    return capabilities === "onboarding"
        ? [
            ...descriptor.runtimeCapabilityProbes,
            ...descriptor.onboardingCapabilityProbes
        ]
        : descriptor.runtimeCapabilityProbes;
}
async function checkHarnessPlatformPrerequisites(harness, timeoutMs, commandChecker, options) {
    if (!HARNESS_PREFLIGHT_DESCRIPTORS[harness].requiresLinuxSandbox ||
        (options.platform ?? process.platform) !== "linux") {
        return { ok: true, message: "no additional platform prerequisites", remedy: "" };
    }
    const [bubblewrap, socat] = await Promise.all([
        commandChecker("bwrap", ["--version"], timeoutMs, options.env),
        commandChecker("socat", ["-V"], timeoutMs, options.env)
    ]);
    const missing = [
        ...(!bubblewrap.ok ? ["bubblewrap"] : []),
        ...(!socat.ok ? ["socat"] : [])
    ];
    const retryCommand = `ilands-runner doctor --harness ${harness}`;
    const remedy = `Install the distribution packages bubblewrap and socat yourself, then rerun ` +
        `\`${retryCommand}\`. See ${CLAUDE_CODE_SANDBOX_URL}.`;
    if (missing.length > 0) {
        return {
            ok: false,
            message: `Claude Code sandbox prerequisites are missing on Linux: ${missing.join(", ")}. iLands Runner does not run sudo or install system packages. ${remedy}`,
            remedy,
            platformPrerequisites: missing
        };
    }
    const sandbox = await commandChecker("bwrap", [
        "--ro-bind",
        "/",
        "/",
        "--unshare-user",
        "--die-with-parent",
        "/bin/true"
    ], timeoutMs, options.env);
    if (!sandbox.ok) {
        const sandboxRemedy = `Allow bubblewrap to create an unprivileged user namespace according to ` +
            `${CLAUDE_CODE_SANDBOX_URL}, then rerun \`${retryCommand}\`. ` +
            `iLands Runner does not change AppArmor or user-namespace policy.`;
        return {
            ok: false,
            message: `bubblewrap is installed but cannot create the Linux sandbox required by Claude Code. ` +
                `On Ubuntu 24.04 or newer, check the AppArmor user-namespace policy. ${sandboxRemedy}`,
            remedy: sandboxRemedy,
            platformPrerequisites: ["bubblewrap-user-namespace"]
        };
    }
    return {
        ok: true,
        message: "Claude Code Linux sandbox prerequisites are available",
        remedy: ""
    };
}
export function harnessLoginCommand(harness) {
    return `ilands-runner harness login --harness ${harness}`;
}
export function harnessLoginArgs(harness) {
    switch (harness) {
        case "claude-code":
            return ["auth", "login"];
        case "codex":
            return ["login"];
        case "openclaw":
            return ["setup"];
        case "hermes":
            return ["acp", "--setup"];
        case "pi":
            return [];
    }
}
export function captureHarnessAuthEnvironment(env = process.env, options = {}) {
    const captured = {};
    for (const key of [
        "CODEX_HOME",
        "CLAUDE_CONFIG_DIR",
        "DISABLE_AUTOUPDATER",
        "OPENCLAW_HOME",
        "OPENCLAW_STATE_DIR",
        "OPENCLAW_CONFIG_PATH",
        "OPENCLAW_PROFILE",
        "HERMES_HOME",
        "PI_CODING_AGENT_DIR",
        "PI_CODING_AGENT_SESSION_DIR",
        "XDG_CONFIG_HOME",
        "XDG_DATA_HOME"
    ]) {
        const value = env[key]?.trim();
        if (value)
            captured[key] = value;
    }
    if ((options.platform ?? process.platform) === "win32") {
        const userHome = options.home ?? env.USERPROFILE?.trim() ?? homedir();
        const localAppData = env.LOCALAPPDATA?.trim() ?? windowsPath.join(userHome, "AppData", "Local");
        if (options.harness === "hermes" && !captured.HERMES_HOME) {
            captured.HERMES_HOME = windowsPath.join(localAppData, "hermes");
        }
        if (options.harness === "openclaw") {
            captured.OPENCLAW_HOME ??= userHome;
            captured.OPENCLAW_STATE_DIR ??= openClawStateDirectory(userHome, env);
        }
    }
    return Object.keys(captured).length > 0 ? captured : undefined;
}
function resolveKnownWindowsHarnessCommand(harness, env, fileExists) {
    if (harness === "openclaw") {
        const appData = env.APPDATA?.trim();
        return appData
            ? resolveWindowsCommandPath(windowsPath.join(appData, "npm", "openclaw"), env, fileExists)
            : undefined;
    }
    if (harness === "hermes") {
        const userHome = env.USERPROFILE?.trim() ?? homedir();
        const localAppData = env.LOCALAPPDATA?.trim() ?? windowsPath.join(userHome, "AppData", "Local");
        const hermesHome = env.HERMES_HOME?.trim() || windowsPath.join(localAppData, "hermes");
        return resolveWindowsCommandPath(windowsPath.join(hermesHome, "bin", "hermes"), env, fileExists);
    }
    return undefined;
}
function openClawStateDirectory(userHome, env) {
    const explicit = env.OPENCLAW_STATE_DIR?.trim();
    if (explicit)
        return explicit;
    const openClawHome = env.OPENCLAW_HOME?.trim() || userHome;
    const profile = env.OPENCLAW_PROFILE?.trim();
    if (!profile || profile === "default") {
        return windowsPath.join(openClawHome, ".openclaw");
    }
    if (!/^[A-Za-z0-9_-]+$/.test(profile)) {
        throw new Error("OPENCLAW_PROFILE is not a safe profile name");
    }
    return windowsPath.join(openClawHome, `.openclaw-${profile}`);
}
export function applyHarnessAuthEnvironment(environment, base = process.env) {
    return environment ? { ...base, ...environment } : base;
}
export async function checkCommandAvailable(command, args = ["--version"], timeoutMs = 2000, inheritedEnv = process.env) {
    try {
        const result = await runCapturedProcess({
            command,
            args,
            env: buildSafeProcessEnv({}, inheritedEnv),
            timeoutMs,
            maxOutputBytes: 64 * 1024
        });
        const output = `${result.stdout}\n${result.stderr}`.trim();
        return {
            ok: result.exitCode === 0,
            command,
            exitCode: result.exitCode,
            ...(result.exitCode === 0
                ? {}
                : {
                    failureReason: result.exitCode === 124
                        ? "timeout"
                        : "command_failed"
                }),
            message: result.exitCode === 0
                ? `${command} available`
                : result.exitCode === 124
                    ? `${[command, ...args].join(" ")} timed out after ${timeoutMs}ms`
                    : `${[command, ...args].join(" ")} failed`,
            versionOutput: output || undefined
        };
    }
    catch (error) {
        const errorCode = error instanceof Error && "code" in error && typeof error.code === "string"
            ? error.code
            : undefined;
        return {
            ok: false,
            command,
            failureReason: errorCode === "ENOENT" ? "not_found" : "command_failed",
            message: `${command} unavailable: ${error instanceof Error ? error.message : String(error)}`
        };
    }
}
function authStatusArgs(harness) {
    return HARNESS_PREFLIGHT_DESCRIPTORS[harness].authStatusArgs;
}
function displayName(harness) {
    return HARNESS_PREFLIGHT_DESCRIPTORS[harness].displayName;
}
function resolvePosixCommandPath(command, env, fileExecutable) {
    if (isAbsolute(command) || command.includes("/")) {
        const candidate = isAbsolute(command) ? command : resolve(command);
        return fileExecutable(candidate) ? candidate : undefined;
    }
    for (const entry of (env.PATH ?? "").split(delimiter).filter(Boolean)) {
        const candidate = join(entry, command);
        if (fileExecutable(candidate)) {
            return candidate;
        }
    }
    return undefined;
}
function isExecutableFile(path) {
    try {
        accessSync(path, constants.X_OK);
        return true;
    }
    catch {
        return false;
    }
}
export function extractCliVersion(output) {
    return parseCliVersion(output)?.normalized;
}
function applyHarnessVersionPolicy(harness, result, platform) {
    if (!result.ok) {
        return { ...result, harness };
    }
    const version = parseCliVersion(result.versionOutput);
    if (!version) {
        return {
            ...result,
            ok: false,
            harness,
            failureReason: "unsupported_version",
            message: `${result.command} version output is not parseable`
        };
    }
    const descriptor = HARNESS_PREFLIGHT_DESCRIPTORS[harness];
    const windowsExactVersion = platform === "win32" ? descriptor.windowsExactVersion : undefined;
    if (windowsExactVersion &&
        (version.normalized !== windowsExactVersion || version.suffix !== undefined)) {
        return {
            ...result,
            ok: false,
            harness,
            failureReason: "unsupported_version",
            parsedVersion: version.normalized,
            message: `${result.command} must be exact stable Windows certification version ${windowsExactVersion}`
        };
    }
    const requirement = descriptor.versionRequirement;
    if (compareVersions(version, requirement.minInclusive) < 0 ||
        compareVersions(version, requirement.maxExclusive) >= 0) {
        return {
            ...result,
            ok: false,
            harness,
            failureReason: "unsupported_version",
            parsedVersion: version.normalized,
            message: `${result.command} ${version.normalized} is outside supported range >=${requirement.minInclusive.normalized} <${requirement.maxExclusive.normalized}`
        };
    }
    return {
        ...result,
        harness,
        parsedVersion: version.normalized,
        message: `${result.command} ${version.normalized} available`
    };
}
function parseCliVersion(output) {
    if (!output) {
        return undefined;
    }
    const match = output.match(/(?:^|\D)(\d+)\.(\d+)\.(\d+)([-+][0-9A-Za-z.-]+)?(?:\D|$)/);
    if (!match) {
        return undefined;
    }
    const major = Number(match[1]);
    const minor = Number(match[2]);
    const patch = Number(match[3]);
    if (!Number.isSafeInteger(major) ||
        !Number.isSafeInteger(minor) ||
        !Number.isSafeInteger(patch)) {
        return undefined;
    }
    return {
        major,
        minor,
        patch,
        normalized: `${major}.${minor}.${patch}`,
        ...(match[4] ? { suffix: match[4] } : {})
    };
}
function parseVersionLiteral(value) {
    const version = parseCliVersion(value);
    if (!version) {
        throw new Error(`Invalid version literal: ${value}`);
    }
    return version;
}
function compareVersions(left, right) {
    if (left.major !== right.major) {
        return left.major - right.major;
    }
    if (left.minor !== right.minor) {
        return left.minor - right.minor;
    }
    return left.patch - right.patch;
}
//# sourceMappingURL=preflight.js.map