import { homedir } from "node:os";
import { win32 as windowsPath } from "node:path";
import { runCapturedProcess, } from "./captured-process.js";
import { windowsInstallRoot } from "./platform.js";
export const RUNNER_WINDOWS_HOST_PROTOCOL = 1;
export const WINDOWS_NATIVE_CERTIFIED_HARNESSES = [
    "claude-code",
    "codex",
];
export async function probeWindowsHost(dependencies = {}) {
    const platform = dependencies.platform ?? process.platform;
    const env = dependencies.env ?? process.env;
    const selectedHarness = dependencies.selectedHarness;
    const base = {
        runtimeTarget: "native-windows-user",
        ...(selectedHarness ? { selectedHarness } : {}),
    };
    if ((platform === "win32" || dependencies.requireNativeWindows) &&
        selectedHarness &&
        !WINDOWS_NATIVE_CERTIFIED_HARNESSES.includes(selectedHarness)) {
        return {
            ...base,
            ready: false,
            state: "unsupported_runtime_target",
            reason: "harness_not_certified_for_native_windows",
            message: `${selectedHarness} is not certified for native Windows onboarding in this release; Passport onboarding has not started`,
        };
    }
    if (platform !== "win32") {
        if (!dependencies.requireNativeWindows) {
            return {
                ...base,
                ready: true,
                state: "direct_runtime_ready",
                reason: "windows_target_not_requested",
                message: "the native Windows context gate is not required on this platform",
            };
        }
        if (isWsl(env)) {
            return {
                ...base,
                ready: false,
                state: "current_platform_runtime_required",
                reason: "wsl_is_linux_runtime",
                message: "this Harness is running in WSL/Linux; use the existing Linux Runner in that environment instead of installing into Windows",
            };
        }
        return {
            ...base,
            ready: false,
            state: "interactive_host_handoff_required",
            reason: "native_windows_process_unavailable",
            message: "this Agent cannot attest the target native Windows user; create a Windows handoff and show its single PowerShell command for the human to run outside the Agent environment",
        };
    }
    const userHome = dependencies.userHome ?? env.USERPROFILE?.trim() ?? homedir();
    // Environment values locate only a candidate Host. The candidate must then
    // attest its actual interactive user and return a Known Folder-derived root
    // matching its canonical on-disk path before it is trusted.
    const defaultRoot = windowsInstallRoot(env, userHome);
    const inheritedRoot = env.ILANDS_RUNNER_INSTALL_ROOT?.trim();
    const inheritedExecutable = env.ILANDS_RUNNER_HOST_EXECUTABLE?.trim();
    const inheritedLocation = inheritedRoot || inheritedExecutable;
    if (inheritedLocation &&
        (!inheritedRoot ||
            !inheritedExecutable ||
            !windowsPath.isAbsolute(inheritedRoot) ||
            !windowsPath.isAbsolute(inheritedExecutable) ||
            !sameWindowsPath(inheritedExecutable, windowsPath.join(inheritedRoot, "bin", "ilands-runner.exe")))) {
        return handoffRequired(base, windowsPath.join(defaultRoot, "bin", "ilands-runner.exe"), "inherited_host_location_invalid");
    }
    const candidateRoot = inheritedRoot ?? defaultRoot;
    const executable = inheritedExecutable ??
        windowsPath.join(candidateRoot, "bin", "ilands-runner.exe");
    const retryCommand = `& ${powershellLiteral(executable)} host status --require-native-windows${selectedHarness ? ` --harness ${selectedHarness}` : ""}`;
    try {
        const contextResult = await (dependencies.run ?? runCapturedProcess)({
            command: executable,
            args: ["__host", "context", "--json"],
            env,
            timeoutMs: 10_000,
            maxOutputBytes: 16 * 1024,
        });
        if (contextResult.exitCode !== 0) {
            return handoffRequired(base, executable, "native_attestation_failed");
        }
        const context = parseWindowsContext(contextResult.stdout);
        if (!context) {
            return handoffRequired(base, executable, "invalid_attestation_response");
        }
        if (context.state !== "direct_runtime_ready") {
            return handoffRequired(base, executable, context.reason);
        }
        if (!context.installRoot ||
            !sameWindowsPath(context.installRoot, candidateRoot) ||
            !sameWindowsPath(executable, windowsPath.join(context.installRoot, "bin", "ilands-runner.exe"))) {
            return handoffRequired(base, executable, "canonical_install_root_mismatch");
        }
        const statusResult = await (dependencies.run ?? runCapturedProcess)({
            command: executable,
            args: ["__host", "status", "--json"],
            env,
            timeoutMs: 10_000,
            maxOutputBytes: 16 * 1024,
        });
        const version = statusResult.exitCode === 0
            ? parseHostVersion(statusResult.stdout)
            : undefined;
        if (!version) {
            return handoffRequired(base, executable, "host_release_unavailable");
        }
        if (selectedHarness &&
            !version.supportedHarnesses.includes(selectedHarness)) {
            return {
                ...base,
                ready: false,
                state: "unsupported_runtime_target",
                executable,
                reason: "host_release_does_not_support_harness",
                message: `${selectedHarness} is not supported by the installed native Windows Host; Passport onboarding has not started`,
            };
        }
        return {
            ...base,
            ready: true,
            state: "direct_runtime_ready",
            executable,
            reason: context.reason,
            hostProtocol: version.hostProtocol,
            minHostProtocol: version.minHostProtocol,
            supportedHarnesses: version.supportedHarnesses,
            activeRunnerVersion: version.activeRunnerVersion,
            retryCommand,
            message: "the installed Host attested the same visible interactive Windows user and is ready for direct onboarding",
        };
    }
    catch (error) {
        const code = nodeErrorCode(error);
        if (code === "EACCES" || code === "EPERM") {
            return {
                ...base,
                ready: false,
                state: "direct_runtime_permission_required",
                executable,
                retryCommand,
                reason: "host_probe_permission_denied",
                message: "a narrow process-execution permission may reach the canonical Host; rerun only the reported command and require fresh native attestation",
            };
        }
        return handoffRequired(base, executable, code === "ENOENT" ? "native_host_not_installed" : "native_host_unavailable");
    }
}
export async function assertWindowsHostReady(selectedHarness) {
    const capability = await probeWindowsHost({ selectedHarness });
    if (capability.ready)
        return capability;
    throw new Error(`${capability.state}: ${capability.message}${capability.retryCommand
        ? `; retry command: ${capability.retryCommand}`
        : ""}. Passport onboarding has not started.`);
}
function handoffRequired(base, executable, reason) {
    return {
        ...base,
        ready: false,
        state: "interactive_host_handoff_required",
        executable,
        reason,
        message: "the current Agent context cannot prove the real interactive Windows user; use the Windows handoff path before any installation or Passport activation",
    };
}
function parseWindowsContext(raw) {
    const value = parseJsonObject(raw);
    if (!value ||
        value.schemaVersion !== 1 ||
        (value.state !== "direct_runtime_ready" &&
            value.state !== "interactive_host_handoff_required") ||
        value.runtimeTarget !== "native-windows-user" ||
        typeof value.reason !== "string" ||
        value.reason.length === 0 ||
        (value.installRoot !== null &&
            value.installRoot !== undefined &&
            typeof value.installRoot !== "string")) {
        return undefined;
    }
    return {
        state: value.state,
        runtimeTarget: value.runtimeTarget,
        reason: value.reason,
        ...(typeof value.installRoot === "string"
            ? { installRoot: value.installRoot }
            : {}),
    };
}
function parseHostVersion(raw) {
    const record = parseJsonObject(raw);
    if (!record ||
        record.schemaVersion !== 1 ||
        record.state !== "dispatch_ready" ||
        typeof record.activeRunnerVersion !== "string" ||
        !/^\d+\.\d+\.\d+$/.test(record.activeRunnerVersion) ||
        !Number.isSafeInteger(record.hostProtocol) ||
        !Number.isSafeInteger(record.minHostProtocol) ||
        !Array.isArray(record.supportedHarnesses) ||
        record.supportedHarnesses.length === 0 ||
        new Set(record.supportedHarnesses).size !== record.supportedHarnesses.length ||
        !record.supportedHarnesses.every((harness) => typeof harness === "string" &&
            /^[a-z0-9][a-z0-9-]{0,63}$/.test(harness)) ||
        record.hostProtocol < 1 ||
        record.minHostProtocol < 1 ||
        record.minHostProtocol > RUNNER_WINDOWS_HOST_PROTOCOL ||
        record.hostProtocol < RUNNER_WINDOWS_HOST_PROTOCOL) {
        return undefined;
    }
    return {
        hostProtocol: record.hostProtocol,
        minHostProtocol: record.minHostProtocol,
        supportedHarnesses: record.supportedHarnesses,
        activeRunnerVersion: record.activeRunnerVersion,
    };
}
function parseJsonObject(raw) {
    let value;
    try {
        value = JSON.parse(raw);
    }
    catch {
        return undefined;
    }
    return value !== null && typeof value === "object" && !Array.isArray(value)
        ? value
        : undefined;
}
function isWsl(env) {
    return Boolean(env.WSL_DISTRO_NAME?.trim() || env.WSL_INTEROP?.trim());
}
function sameWindowsPath(left, right) {
    return (windowsPath.normalize(left).replace(/[\\/]+$/, "").toLowerCase() ===
        windowsPath.normalize(right).replace(/[\\/]+$/, "").toLowerCase());
}
function nodeErrorCode(error) {
    if (error === null || typeof error !== "object")
        return undefined;
    const code = error.code;
    return typeof code === "string" ? code : undefined;
}
function powershellLiteral(value) {
    return `'${value.replaceAll("'", "''")}'`;
}
//# sourceMappingURL=windows-host.js.map