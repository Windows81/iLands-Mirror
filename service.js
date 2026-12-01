import { access, chmod, mkdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve as resolvePath } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { resolveRunnerHome, RUNNER_VERSION } from "./config.js";
import { windowsInstallRoot } from "./platform.js";
import { SERVICE_STARTUP_TIMEOUT_MS } from "./startup-preflight.js";
import { clearDaemonStatus, daemonStatusPathForAgent, loadDaemonStatus, } from "./daemon-status.js";
import { HARNESS_RUNTIME_ISSUE_DESCRIPTORS, isHarnessRuntimeIssueCode } from "./runtime-issues.js";
export const RUNNER_SERVICE_LABEL = "ai.ilands.runner";
const SERVICE_ENABLED_FILE = "service-enabled";
const LAUNCHCTL = "/bin/launchctl";
const SCHTASKS = "schtasks.exe";
const REG = "reg.exe";
const WINDOWS_RUN_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const WINDOWS_RUN_VALUE = "iLandsRunner";
const SYSTEMCTL = "systemctl";
const SYSTEMD_UNIT = `${RUNNER_SERVICE_LABEL}.service`;
const DEFAULT_WAIT_TIMEOUT_MS = SERVICE_STARTUP_TIMEOUT_MS;
const DEFAULT_POLL_INTERVAL_MS = 250;
const DEFAULT_LOG_LINES = 100;
export async function installRunnerService(config, dependencies = {}, options = {}) {
    const context = await serviceContext(config, dependencies, options.preserveDisabled === true);
    await mkdir(dirname(context.paths.plistPath), { recursive: true, mode: 0o755 });
    await mkdir(context.paths.logDirectory, { recursive: true, mode: 0o700 });
    await chmod(context.paths.logDirectory, 0o700);
    if (context.platform === "win32") {
        return installWindowsService(config, context, options);
    }
    if (options.preserveDisabled) {
        throw new Error("Preserving a disabled service registration is only supported on Windows");
    }
    await writeFile(context.paths.enabledPath, "enabled\n", { mode: 0o600 });
    await chmod(context.paths.enabledPath, 0o600);
    await clearDaemonStatus(context.agentId, context.runnerHome);
    if (context.platform === "linux") {
        return installLinuxService(config, context);
    }
    await bootoutIfLoaded(context);
    await writePlistAtomic(context.paths.plistPath, renderLaunchAgentPlist({
        executable: context.runnerExecutable,
        agentId: context.agentId,
        harness: context.harness,
        userHome: context.userHome,
        runnerHome: context.runnerHome,
        logPath: context.paths.logPath,
        stdoutLogPath: context.paths.stdoutLogPath,
        enabledPath: context.paths.enabledPath,
    }));
    await requireCommandSuccess(context, ["bootstrap", context.domainTarget, context.paths.plistPath], "Could not install the iLands Runner background service");
    await requireCommandSuccess(context, ["kickstart", "-k", context.serviceTarget], "Could not start the iLands Runner background service");
    return waitForConnected(config, context);
}
export async function getRunnerServiceStatus(config, dependencies = {}) {
    const base = basicContext(dependencies);
    const configured = configuredServiceIdentity(config);
    const installed = await fileExists(base.paths.plistPath);
    if (base.platform === "win32") {
        return getWindowsServiceStatus(base, configured, installed);
    }
    if (base.platform === "linux") {
        return getLinuxServiceStatus(base, configured, installed);
    }
    if (base.platform !== "darwin") {
        return baseStatus(base, { supported: false, installed });
    }
    const printResult = await base.runCommand(LAUNCHCTL, ["print", base.serviceTarget]);
    const launchd = printResult.exitCode === 0 ? parseLaunchctlPrint(printResult.stdout) : {};
    const loaded = printResult.exitCode === 0;
    const processState = loaded && launchd.state === "running" ? "running" : "stopped";
    const daemon = configured
        ? await loadDaemonStatus(configured.agentId, base.runnerHome)
        : undefined;
    const pidMatches = launchd.pid !== undefined && daemon?.pid !== undefined && launchd.pid === daemon.pid;
    const versionMatches = daemon?.runnerVersion === RUNNER_VERSION;
    return {
        ...baseStatus(base, {
            supported: true,
            installed,
            loaded,
            process: processState,
        }),
        ...(configured
            ? {
                agentId: configured.agentId,
                harness: configured.harness,
                statusPath: daemonStatusPathForAgent(configured.agentId, base.runnerHome),
            }
            : {}),
        ...(launchd.pid !== undefined ? { pid: launchd.pid } : {}),
        ...(daemon
            ? {
                daemonPid: daemon.pid,
                ...(daemon.runnerVersion ? { daemonVersion: daemon.runnerVersion } : {}),
                daemonState: daemon.state,
                ...(daemon.runnerAuthReason
                    ? { runnerAuthReason: daemon.runnerAuthReason }
                    : {}),
                updatedAt: daemon.updatedAt,
                ...(daemon.lastHeartbeatAt ? { lastHeartbeatAt: daemon.lastHeartbeatAt } : {}),
                ...(daemon.lastRunId ? { lastRunId: daemon.lastRunId } : {}),
                ...(daemon.lastRunStatus ? { lastRunStatus: daemon.lastRunStatus } : {}),
                ...(serviceDaemonError(daemon)
                    ? { lastError: serviceDaemonError(daemon) }
                    : {}),
            }
            : {}),
        connection: connectionState(processState, daemon, pidMatches && versionMatches),
    };
}
export async function restartRunnerService(config, dependencies = {}) {
    const context = await serviceContext(config, dependencies);
    if (!(await fileExists(context.paths.plistPath))) {
        throw new Error("iLands Runner service is not installed; run `ilands-runner service install`");
    }
    const previous = await getRunnerServiceStatus(config, dependencies);
    if (context.platform === "win32") {
        if (!(await fileExists(context.paths.enabledPath))) {
            throw new Error("iLands Runner service is disabled; run `ilands-runner service install` to re-enable it");
        }
        const install = await loadWindowsServiceInstall(context.paths.installRecordPath);
        if (install?.backend === "hkcu_run") {
            await unlinkIfExists(context.paths.enabledPath);
            await waitForWindowsHostStop(context);
            await waitForPidExit(context, previous.daemonPid ?? previous.pid);
            await dependencies.beforeWindowsRestart?.();
            await writeFile(context.paths.enabledPath, "enabled\n", { mode: 0o600 });
            try {
                await requireWindowsHostStart(context);
            }
            catch (error) {
                await unlinkIfExists(context.paths.enabledPath);
                throw error;
            }
        }
        else {
            await stopWindowsScheduledTaskInstance(context, previous.daemonPid ?? previous.pid);
            await dependencies.beforeWindowsRestart?.();
            await writeFile(context.paths.enabledPath, "enabled\n", { mode: 0o600 });
            try {
                await requireSchtasksSuccess(context, ["/Run", "/TN", context.taskName], "Could not restart the iLands Runner background service");
            }
            catch (error) {
                await unlinkIfExists(context.paths.enabledPath);
                throw error;
            }
        }
        return waitForConnected(config, context, previous.pid);
    }
    if (context.platform === "linux") {
        await requireSystemctlSuccess(context, ["--user", "restart", SYSTEMD_UNIT], "Could not restart the iLands Runner background service");
        return waitForConnected(config, context, previous.pid);
    }
    await requireCommandSuccess(context, ["kickstart", "-k", context.serviceTarget], "Could not restart the iLands Runner background service");
    return waitForConnected(config, context, previous.pid);
}
export async function uninstallRunnerService(config, dependencies = {}) {
    const base = basicContext(dependencies);
    ensureServicePlatform(base.platform);
    if (base.platform === "win32") {
        const install = await loadWindowsServiceInstall(base.paths.installRecordPath);
        const configured = configuredServiceIdentity(config);
        let daemonPid;
        if (configured) {
            try {
                daemonPid = (await loadDaemonStatus(configured.agentId, base.runnerHome))?.pid;
            }
            catch {
                // Uninstall is also the recovery path for corrupt local status. The
                // native Host marker and registered backend remain authoritative, so a
                // malformed advisory daemon snapshot must not make removal impossible.
            }
        }
        await unlinkIfExists(base.paths.enabledPath);
        if (install?.backend === "hkcu_run") {
            await removeWindowsRunFallback(base, true);
            await waitForWindowsHostStop(base);
            await waitForPidExit(base, daemonPid);
        }
        else {
            const query = await base.runCommand(SCHTASKS, ["/Query", "/TN", base.taskName]);
            if (query.exitCode === 0) {
                await stopWindowsScheduledTaskInstance(base, daemonPid);
                await requireSchtasksSuccess(base, ["/Delete", "/TN", base.taskName, "/F"], "Could not remove the iLands Runner background service");
            }
        }
    }
    else if (base.platform === "linux") {
        const show = await base.runCommand(SYSTEMCTL, [
            "--user",
            "show",
            "--property=LoadState",
            "--no-pager",
            SYSTEMD_UNIT,
        ]);
        if ((await fileExists(base.paths.plistPath)) || !isMissingSystemdUnit(show)) {
            const disable = await base.runCommand(SYSTEMCTL, [
                "--user",
                "disable",
                "--now",
                SYSTEMD_UNIT,
            ]);
            if (disable.exitCode !== 0 && !isMissingSystemdUnit(disable)) {
                throw commandError("Could not remove the iLands Runner background service", disable);
            }
        }
    }
    else {
        await bootoutIfLoaded(base);
    }
    await unlinkIfExists(base.paths.plistPath);
    await unlinkIfExists(base.paths.supervisorPath);
    await unlinkIfExists(base.paths.enabledPath);
    await unlinkIfExists(base.paths.installRecordPath);
    if (base.platform === "linux") {
        await requireSystemctlSuccess(base, ["--user", "daemon-reload"], "Could not reload the per-user systemd manager");
        await base.runCommand(SYSTEMCTL, ["--user", "reset-failed", SYSTEMD_UNIT]);
    }
    const configured = configuredServiceIdentity(config);
    if (configured) {
        await clearDaemonStatus(configured.agentId, base.runnerHome);
    }
    return getRunnerServiceStatus(config, dependencies);
}
export async function disableRunnerServiceRestart(runnerHome = resolveRunnerHome()) {
    await unlinkIfExists(join(runnerHome, SERVICE_ENABLED_FILE));
}
export async function readRunnerServiceLogs(dependencies = {}, lines = DEFAULT_LOG_LINES) {
    if (!Number.isSafeInteger(lines) || lines <= 0 || lines > 2_000) {
        throw new Error("service log lines must be an integer between 1 and 2000");
    }
    const base = basicContext(dependencies);
    return {
        logPath: base.paths.logPath,
        stdoutLogPath: base.paths.stdoutLogPath,
        daemon: await readLastLines(base.paths.logPath, lines),
        stdout: await readLastLines(base.paths.stdoutLogPath, lines),
    };
}
export function renderLaunchAgentPlist(input) {
    const path = [
        join(input.userHome, ".local/bin"),
        "/opt/homebrew/bin",
        "/usr/local/bin",
        "/usr/bin",
        "/bin",
        "/usr/sbin",
        "/sbin",
    ].join(":");
    const strings = {
        label: xmlEscape(RUNNER_SERVICE_LABEL),
        executable: xmlEscape(input.executable),
        agentId: xmlEscape(input.agentId),
        harness: xmlEscape(input.harness),
        userHome: xmlEscape(input.userHome),
        runnerHome: xmlEscape(input.runnerHome),
        path: xmlEscape(path),
        logPath: xmlEscape(input.logPath),
        stdoutLogPath: xmlEscape(input.stdoutLogPath),
        enabledPath: xmlEscape(input.enabledPath ?? join(input.runnerHome, SERVICE_ENABLED_FILE)),
    };
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${strings.label}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${strings.executable}</string>
    <string>daemon</string>
    <string>--agent-id</string>
    <string>${strings.agentId}</string>
    <string>--harness</string>
    <string>${strings.harness}</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>HOME</key>
    <string>${strings.userHome}</string>
    <key>ILANDS_RUNNER_HOME</key>
    <string>${strings.runnerHome}</string>
    <key>PATH</key>
    <string>${strings.path}</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <dict>
    <key>PathState</key>
    <dict>
      <key>${strings.enabledPath}</key>
      <true/>
    </dict>
  </dict>
  <key>ThrottleInterval</key>
  <integer>30</integer>
  <key>ProcessType</key>
  <string>Background</string>
  <key>StandardErrorPath</key>
  <string>${strings.logPath}</string>
  <key>StandardOutPath</key>
  <string>${strings.stdoutLogPath}</string>
</dict>
</plist>
`;
}
export function parseLaunchctlPrint(output) {
    const state = /^\s*state\s*=\s*(\S+)\s*$/m.exec(output)?.[1];
    const rawPid = /^\s*pid\s*=\s*(\d+)\s*$/m.exec(output)?.[1];
    const pid = rawPid ? Number.parseInt(rawPid, 10) : undefined;
    return {
        ...(state ? { state } : {}),
        ...(pid !== undefined && Number.isSafeInteger(pid) ? { pid } : {}),
    };
}
export function renderSystemdUserUnit(input) {
    const path = [
        join(input.userHome, ".local", "bin"),
        "/home/linuxbrew/.linuxbrew/bin",
        "/usr/local/bin",
        "/usr/bin",
        "/bin",
    ].join(":");
    const enabledPath = input.enabledPath ?? join(input.runnerHome, SERVICE_ENABLED_FILE);
    return `[Unit]
Description=iLands Runner background service
ConditionPathExists=${systemdQuote(enabledPath)}

[Service]
Type=simple
ExecStart=${systemdQuote(input.supervisor)}
Environment=${systemdQuote(`HOME=${input.userHome}`)}
Environment=${systemdQuote(`ILANDS_RUNNER_HOME=${input.runnerHome}`)}
Environment=${systemdQuote(`PATH=${path}`)}
Restart=always
RestartSec=30
KillMode=control-group
TimeoutStopSec=20
UMask=0077

[Install]
WantedBy=default.target
`;
}
export function renderLinuxServiceSupervisor(input) {
    const command = [
        input.executable,
        "daemon",
        "--agent-id",
        input.agentId,
        "--harness",
        input.harness,
    ].map(posixShellQuote).join(" ");
    return `#!/bin/sh
set -eu
exec ${command} >>${posixShellQuote(input.stdoutLogPath)} 2>>${posixShellQuote(input.logPath)}
`;
}
export function parseSystemctlShow(output) {
    const fields = new Map();
    for (const line of output.split("\n")) {
        const separator = line.indexOf("=");
        if (separator <= 0)
            continue;
        fields.set(line.slice(0, separator), line.slice(separator + 1));
    }
    const rawPid = fields.get("MainPID");
    const mainPid = rawPid ? Number.parseInt(rawPid, 10) : undefined;
    const loadState = fields.get("LoadState");
    const activeState = fields.get("ActiveState");
    const subState = fields.get("SubState");
    return {
        ...(loadState ? { loadState } : {}),
        ...(activeState ? { activeState } : {}),
        ...(subState ? { subState } : {}),
        ...(mainPid !== undefined && Number.isSafeInteger(mainPid) && mainPid > 0
            ? { mainPid }
            : {}),
    };
}
async function serviceContext(config, dependencies, allowDisabled = false) {
    const base = basicContext(dependencies);
    ensureServicePlatform(base.platform);
    const configured = requireConfiguredServiceIdentity(config, allowDisabled);
    const runnerExecutable = dependencies.runnerExecutable ?? (await resolveStableRunnerExecutable(base.platform, base.userHome));
    const windowsServiceExecutable = base.platform === "win32"
        ? dependencies.windowsServiceExecutable ??
            join(dirname(runnerExecutable), "ilands-runner-service.exe")
        : undefined;
    return {
        ...base,
        ...configured,
        runnerExecutable,
        windowsServiceExecutable,
    };
}
function basicContext(dependencies) {
    const platform = dependencies.platform ?? process.platform;
    const userHome = dependencies.userHome ?? homedir();
    const runnerHome = resolvePath(dependencies.runnerHome ?? resolveRunnerHome());
    const uid = dependencies.uid ?? process.getuid?.();
    if (uid === undefined && platform !== "win32") {
        throw new Error("Cannot manage the iLands Runner service without a local user id");
    }
    const paths = servicePaths(platform, userHome, runnerHome);
    const userId = platform === "win32"
        ? dependencies.windowsUserId ?? windowsUserId(process.env)
        : undefined;
    const taskName = windowsTaskName(userId);
    const domainTarget = `gui/${uid ?? 0}`;
    return {
        platform,
        userHome,
        runnerHome,
        uid,
        paths,
        taskName,
        windowsUserId: userId,
        domainTarget,
        serviceTarget: `${domainTarget}/${RUNNER_SERVICE_LABEL}`,
        runCommand: dependencies.runCommand ?? runCommand,
        sleep: dependencies.sleep ?? delay,
        waitTimeoutMs: dependencies.waitTimeoutMs ?? DEFAULT_WAIT_TIMEOUT_MS,
        pollIntervalMs: dependencies.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS,
    };
}
function servicePaths(platform, userHome, runnerHome) {
    const logDirectory = join(runnerHome, "logs");
    return {
        // On Windows this is the Scheduled Task definition XML; on Linux it is the
        // per-user systemd unit. The field name is part of the service status wire
        // shape, so it stays `plistPath` on every platform.
        plistPath: platform === "win32"
            ? join(runnerHome, "service", `${RUNNER_SERVICE_LABEL}.xml`)
            : platform === "linux"
                ? join(userHome, ".config", "systemd", "user", SYSTEMD_UNIT)
                : join(userHome, "Library", "LaunchAgents", `${RUNNER_SERVICE_LABEL}.plist`),
        supervisorPath: join(runnerHome, "service", platform === "linux" ? "runner-supervisor.sh" : "runner-supervisor.ps1"),
        installRecordPath: join(runnerHome, "service", "service-install.json"),
        hostStatusPath: join(runnerHome, "service", "host-status.json"),
        logDirectory,
        logPath: join(logDirectory, "daemon.log"),
        stdoutLogPath: join(logDirectory, "daemon.stdout.log"),
        enabledPath: join(runnerHome, SERVICE_ENABLED_FILE),
    };
}
function configuredServiceIdentity(config) {
    const agentId = config.auth?.agentId;
    const session = config.localAgentSession;
    const runtimeBinding = config.runtimeBinding;
    const harness = agentId && runtimeBinding?.agentId === agentId
        ? runtimeBinding.harness
        : agentId && session?.agentId === agentId
            ? session.harness
            : undefined;
    if (!agentId || !harness) {
        return undefined;
    }
    return { agentId, harness };
}
function requireConfiguredServiceIdentity(config, allowDisabled = false) {
    if (!allowDisabled &&
        config.auth?.status !== "active" &&
        config.auth?.status !== "provisioning") {
        throw new Error("Runner must be authenticated before installing the background service");
    }
    if (!config.auth?.onboardingCompletedAt) {
        throw new Error("Complete iLands onboarding before installing the background service");
    }
    const configured = configuredServiceIdentity(config);
    if (!configured) {
        throw new Error("Runner needs a matching Harness runtime binding before service install");
    }
    return configured;
}
async function resolveStableRunnerExecutable(platform, userHome) {
    const override = process.env.ILANDS_RUNNER_SERVICE_EXECUTABLE?.trim();
    const path = override ||
        (platform === "win32"
            ? join(windowsInstallRoot(process.env, userHome), "bin", "ilands-runner.exe")
            : join(userHome, ".local", "bin", "ilands-runner"));
    try {
        await access(path, constants.X_OK);
        return path;
    }
    catch {
        const remedy = platform === "win32"
            ? 'irm https://ilands.ai/runner/install.ps1 | iex'
            : "curl -fsSL https://ilands.ai/runner/install.sh | sh";
        throw new Error(`Runner service requires an executable at ${path}; reinstall with: ${remedy}`);
    }
}
const STOP_WAIT_CAP_MS = 10_000;
async function waitForPidExit(context, pid) {
    if (pid === undefined) {
        return;
    }
    const deadline = Date.now() + Math.min(context.waitTimeoutMs, STOP_WAIT_CAP_MS);
    while (isPidAlive(pid) && Date.now() < deadline) {
        await context.sleep(context.pollIntervalMs);
    }
    if (isPidAlive(pid)) {
        throw new Error(`iLands Runner daemon ${pid} did not stop; refusing to start a duplicate Windows service instance`);
    }
}
async function waitForConnected(config, context, previousPid) {
    const deadline = Date.now() + context.waitTimeoutMs;
    let latest = await getRunnerServiceStatus(config, context);
    while (Date.now() < deadline) {
        if (latest.process === "running" &&
            latest.connection === "connected" &&
            (previousPid === undefined || latest.pid !== previousPid)) {
            return latest;
        }
        if (latest.connection === "auth_required") {
            // The daemon deliberately parks between slow retries in this state, so
            // waiting the full timeout only buries the actual remedy.
            throw new Error(`iLands Runner Device Auth requires attention${latest.runnerAuthReason ? ` (${latest.runnerAuthReason})` : ""}${latest.lastError
                ? `: ${latest.lastError}`
                : `; ${runnerAuthRecoveryAction(latest.runnerAuthReason)}`}`);
        }
        if (latest.connection === "harness_auth_required") {
            throw new Error(`The selected harness requires authentication${latest.lastError ? `: ${latest.lastError}` : ""}`);
        }
        if (isHarnessRuntimeIssueCode(latest.connection) &&
            !HARNESS_RUNTIME_ISSUE_DESCRIPTORS[latest.connection].autoRetry) {
            throw new Error(`The selected Harness requires attention (${latest.connection})${latest.lastError
                ? `: ${latest.lastError}`
                : `: ${HARNESS_RUNTIME_ISSUE_DESCRIPTORS[latest.connection].userAction}`}`);
        }
        await context.sleep(context.pollIntervalMs);
        latest = await getRunnerServiceStatus(config, context);
    }
    const logs = await readRunnerServiceLogs(context, 30);
    const detail = [...logs.daemon, ...logs.stdout].slice(-30).join("\n").trim();
    const failure = detail || latest.lastError;
    throw new Error(`iLands Runner service did not connect within ${context.waitTimeoutMs}ms${failure ? `:\n${failure}` : ""}`);
}
function runnerAuthRecoveryAction(reason) {
    if (reason === "credentials_missing_or_inaccessible" ||
        reason === "refresh_credential_missing_or_inaccessible") {
        return ("unlock the OS credential store and retry; if the credential is gone, run " +
            "ilands-runner auth reauthorize --harness <selected-harness>");
    }
    if (reason === "signed_refresh_proof_required") {
        return "update iLands Runner, then restart the service";
    }
    if (reason === "refresh_rejected") {
        return ("retry after connectivity recovers; if the rejection persists, run " +
            "ilands-runner auth reauthorize --harness <selected-harness>");
    }
    if (reason === "refresh_token_expired" ||
        reason === "refresh_state_diverged" ||
        reason === "device_proof_rejected") {
        return "run ilands-runner auth reauthorize --harness <selected-harness>";
    }
    return "inspect ilands-runner service status and retry";
}
async function installWindowsService(config, context, options) {
    if (!context.windowsUserId) {
        throw new Error("Could not determine the current Windows user for the Runner service");
    }
    const previousInstall = await loadWindowsServiceInstall(context.paths.installRecordPath);
    const enableService = options.preserveDisabled !== true;
    // A native supervisor resolves the active release only between daemon
    // processes. Stop the previous backend before rewriting either registration
    // so same-protocol upgrades cannot remain pinned to the old release and an
    // HKCU-launched service cannot keep the windowless Host executable locked.
    await unlinkIfExists(context.paths.enabledPath);
    await removeWindowsRunFallback(context, previousInstall?.backend === "hkcu_run");
    await context.runCommand(SCHTASKS, ["/End", "/TN", context.taskName]);
    await waitForWindowsHostStop(context);
    await clearDaemonStatus(context.agentId, context.runnerHome);
    if (enableService) {
        await writeFile(context.paths.enabledPath, "enabled\n", { mode: 0o600 });
        await chmod(context.paths.enabledPath, 0o600);
    }
    const xml = renderScheduledTaskXml({
        executable: requireWindowsServiceExecutable(context),
        agentId: context.agentId,
        harness: context.harness,
        runnerHome: context.runnerHome,
        userId: context.windowsUserId,
    });
    // Task Scheduler expects task definition XML as UTF-16.
    await writeServiceDefinitionAtomic(context.paths.plistPath, xml, "utf16le");
    const create = await context.runCommand(SCHTASKS, [
        "/Create",
        "/TN",
        context.taskName,
        "/XML",
        context.paths.plistPath,
        "/F",
    ]);
    let installedBackend;
    if (create.exitCode === 0) {
        try {
            await saveWindowsServiceInstall(context.paths.installRecordPath, {
                schemaVersion: 1,
                backend: "task_scheduler",
                taskName: context.taskName,
            });
            if (enableService) {
                await requireSchtasksSuccess(context, ["/Run", "/TN", context.taskName], "Could not start the iLands Runner background service");
            }
            installedBackend = "task_scheduler";
        }
        catch (error) {
            await context.runCommand(SCHTASKS, ["/End", "/TN", context.taskName]);
            await context.runCommand(SCHTASKS, [
                "/Delete",
                "/TN",
                context.taskName,
                "/F",
            ]);
            await cleanupFailedWindowsServiceInstall(context);
            throw error;
        }
    }
    else {
        await context.runCommand(SCHTASKS, ["/Delete", "/TN", context.taskName, "/F"]);
        const commandLine = windowsSupervisorCommandLine(requireWindowsServiceExecutable(context), context.agentId, context.harness, context.runnerHome);
        const registered = await context.runCommand(REG, [
            "ADD",
            WINDOWS_RUN_KEY,
            "/v",
            WINDOWS_RUN_VALUE,
            "/t",
            "REG_SZ",
            "/d",
            commandLine,
            "/f",
        ]);
        if (registered.exitCode !== 0) {
            throw new Error(`Could not install the iLands Runner background service with Task Scheduler (${commandDetail(create)}) or HKCU Run (${commandDetail(registered)})`);
        }
        try {
            await saveWindowsServiceInstall(context.paths.installRecordPath, {
                schemaVersion: 1,
                backend: "hkcu_run",
                registryValue: WINDOWS_RUN_VALUE,
            });
            if (enableService) {
                await requireWindowsHostStart(context);
            }
            installedBackend = "hkcu_run";
        }
        catch (error) {
            await removeWindowsRunFallback(context, false);
            await cleanupFailedWindowsServiceInstall(context);
            throw error;
        }
    }
    if (!enableService) {
        return getWindowsServiceStatus(context, { agentId: context.agentId, harness: context.harness }, true);
    }
    try {
        return await waitForConnected(config, context);
    }
    catch (error) {
        await unlinkIfExists(context.paths.enabledPath);
        if (installedBackend === "task_scheduler") {
            await context.runCommand(SCHTASKS, ["/End", "/TN", context.taskName]);
            await waitForWindowsHostStop(context).catch(() => undefined);
            await context.runCommand(SCHTASKS, [
                "/Delete",
                "/TN",
                context.taskName,
                "/F",
            ]);
        }
        else {
            await removeWindowsRunFallback(context, false);
            await waitForWindowsHostStop(context).catch(() => undefined);
        }
        await cleanupFailedWindowsServiceInstall(context);
        throw error;
    }
}
async function installLinuxService(config, context) {
    await writeServiceDefinitionAtomic(context.paths.supervisorPath, renderLinuxServiceSupervisor({
        executable: context.runnerExecutable,
        agentId: context.agentId,
        harness: context.harness,
        logPath: context.paths.logPath,
        stdoutLogPath: context.paths.stdoutLogPath,
    }), "utf8");
    await chmod(context.paths.supervisorPath, 0o700);
    await writeServiceDefinitionAtomic(context.paths.plistPath, renderSystemdUserUnit({
        supervisor: context.paths.supervisorPath,
        userHome: context.userHome,
        runnerHome: context.runnerHome,
        enabledPath: context.paths.enabledPath,
    }), "utf8");
    await requireSystemctlSuccess(context, ["--user", "daemon-reload"], "Could not reload the per-user systemd manager");
    await requireSystemctlSuccess(context, ["--user", "enable", SYSTEMD_UNIT], "Could not enable the iLands Runner background service");
    await requireSystemctlSuccess(context, ["--user", "restart", SYSTEMD_UNIT], "Could not start the iLands Runner background service");
    return waitForConnected(config, context);
}
async function getLinuxServiceStatus(base, configured, installed) {
    let show;
    try {
        show = await base.runCommand(SYSTEMCTL, [
            "--user",
            "show",
            "--property=LoadState",
            "--property=ActiveState",
            "--property=SubState",
            "--property=MainPID",
            "--no-pager",
            SYSTEMD_UNIT,
        ]);
    }
    catch (error) {
        return baseStatus(base, {
            supported: false,
            installed,
            lastError: `systemctl --user is unavailable: ${error instanceof Error ? error.message : String(error)}`,
        });
    }
    if (show.exitCode !== 0 && !isMissingSystemdUnit(show)) {
        return baseStatus(base, {
            supported: false,
            installed,
            lastError: `systemctl --user is unavailable: ${commandDetail(show)}`,
        });
    }
    const systemd = show.exitCode === 0 ? parseSystemctlShow(show.stdout) : {};
    const loaded = show.exitCode === 0 && systemd.loadState === "loaded";
    const processState = loaded && systemd.activeState === "active" && systemd.mainPid !== undefined
        ? "running"
        : "stopped";
    const daemon = configured
        ? await loadDaemonStatus(configured.agentId, base.runnerHome)
        : undefined;
    const pidMatches = systemd.mainPid !== undefined &&
        daemon?.pid !== undefined &&
        systemd.mainPid === daemon.pid;
    const versionMatches = daemon?.runnerVersion === RUNNER_VERSION;
    return {
        ...baseStatus(base, {
            supported: true,
            installed,
            loaded,
            process: processState,
        }),
        ...(configured
            ? {
                agentId: configured.agentId,
                harness: configured.harness,
                statusPath: daemonStatusPathForAgent(configured.agentId, base.runnerHome),
            }
            : {}),
        ...(systemd.mainPid !== undefined ? { pid: systemd.mainPid } : {}),
        ...(daemon
            ? {
                daemonPid: daemon.pid,
                ...(daemon.runnerVersion ? { daemonVersion: daemon.runnerVersion } : {}),
                daemonState: daemon.state,
                ...(daemon.runnerAuthReason
                    ? { runnerAuthReason: daemon.runnerAuthReason }
                    : {}),
                updatedAt: daemon.updatedAt,
                ...(daemon.lastHeartbeatAt ? { lastHeartbeatAt: daemon.lastHeartbeatAt } : {}),
                ...(daemon.lastRunId ? { lastRunId: daemon.lastRunId } : {}),
                ...(daemon.lastRunStatus ? { lastRunStatus: daemon.lastRunStatus } : {}),
                ...(serviceDaemonError(daemon)
                    ? { lastError: serviceDaemonError(daemon) }
                    : {}),
            }
            : {}),
        connection: connectionState(processState, daemon, pidMatches && versionMatches),
    };
}
async function getWindowsServiceStatus(base, configured, installed) {
    const install = await loadWindowsServiceInstall(base.paths.installRecordPath);
    const backend = install?.backend ?? "task_scheduler";
    const query = backend === "hkcu_run"
        ? await base.runCommand(REG, [
            "QUERY",
            WINDOWS_RUN_KEY,
            "/v",
            WINDOWS_RUN_VALUE,
        ])
        : await base.runCommand(SCHTASKS, ["/Query", "/TN", base.taskName]);
    const loaded = query.exitCode === 0;
    const daemon = configured
        ? await loadDaemonStatus(configured.agentId, base.runnerHome)
        : undefined;
    // schtasks output is localized, so task liveness is derived from the daemon
    // status file plus a pid liveness probe instead of parsing status text.
    const daemonAlive = daemon?.pid !== undefined && isPidAlive(daemon.pid);
    const versionMatches = daemon?.runnerVersion === RUNNER_VERSION;
    const processState = loaded && daemonAlive ? "running" : "stopped";
    return {
        ...baseStatus(base, {
            supported: true,
            installed: installed || install !== undefined,
            loaded,
            process: processState,
        }),
        backend,
        ...(configured
            ? {
                agentId: configured.agentId,
                harness: configured.harness,
                statusPath: daemonStatusPathForAgent(configured.agentId, base.runnerHome),
            }
            : {}),
        ...(daemonAlive && daemon?.pid !== undefined ? { pid: daemon.pid } : {}),
        ...(daemon
            ? {
                daemonPid: daemon.pid,
                ...(daemon.runnerVersion ? { daemonVersion: daemon.runnerVersion } : {}),
                daemonState: daemon.state,
                ...(daemon.runnerAuthReason
                    ? { runnerAuthReason: daemon.runnerAuthReason }
                    : {}),
                updatedAt: daemon.updatedAt,
                ...(daemon.lastHeartbeatAt ? { lastHeartbeatAt: daemon.lastHeartbeatAt } : {}),
                ...(daemon.lastRunId ? { lastRunId: daemon.lastRunId } : {}),
                ...(daemon.lastRunStatus ? { lastRunStatus: daemon.lastRunStatus } : {}),
                ...(serviceDaemonError(daemon)
                    ? { lastError: serviceDaemonError(daemon) }
                    : {}),
            }
            : {}),
        connection: connectionState(processState, daemon, daemonAlive && versionMatches),
    };
}
function isPidAlive(pid) {
    try {
        process.kill(pid, 0);
        return true;
    }
    catch {
        return false;
    }
}
function windowsUserId(env) {
    const user = env.USERNAME?.trim();
    if (!user) {
        return undefined;
    }
    const domain = env.USERDOMAIN?.trim();
    return domain ? `${domain}\\${user}` : user;
}
export function windowsTaskName(userId) {
    if (!userId)
        return RUNNER_SERVICE_LABEL;
    const suffix = createHash("sha256")
        .update(userId.toLocaleLowerCase("en-US"))
        .digest("hex")
        .slice(0, 12);
    return `${RUNNER_SERVICE_LABEL}.${suffix}`;
}
export function renderScheduledTaskXml(input) {
    const args = [
        "--agent-id",
        input.agentId,
        "--harness",
        input.harness,
        "--runner-home",
        input.runnerHome,
    ].map(windowsCommandArgument).join(" ");
    return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>iLands Runner background service (${xmlEscape(RUNNER_SERVICE_LABEL)})</Description>
  </RegistrationInfo>
  <Triggers>
    <LogonTrigger>
      <Enabled>true</Enabled>
      <UserId>${xmlEscape(input.userId)}</UserId>
    </LogonTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>${xmlEscape(input.userId)}</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>true</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>7</Priority>
    <RestartOnFailure>
      <Interval>PT1M</Interval>
      <Count>3</Count>
    </RestartOnFailure>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>${xmlEscape(input.executable)}</Command>
      <Arguments>${xmlEscape(args)}</Arguments>
    </Exec>
  </Actions>
</Task>
`;
}
function windowsCommandArgument(value) {
    let result = '"';
    let backslashes = 0;
    for (const character of value) {
        if (character === "\\") {
            backslashes += 1;
            continue;
        }
        if (character === '"') {
            result += "\\".repeat(backslashes * 2 + 1);
            result += '"';
            backslashes = 0;
            continue;
        }
        result += "\\".repeat(backslashes);
        result += character;
        backslashes = 0;
    }
    result += "\\".repeat(backslashes * 2);
    return `${result}"`;
}
export function renderWindowsRunCommandLine(input) {
    return [
        input.executable,
        "--agent-id",
        input.agentId,
        "--harness",
        input.harness,
        "--runner-home",
        input.runnerHome,
    ].map(windowsCommandArgument).join(" ");
}
function windowsSupervisorCommandLine(executable, agentId, harness, runnerHome) {
    return renderWindowsRunCommandLine({ executable, agentId, harness, runnerHome });
}
function requireWindowsServiceExecutable(context) {
    if (!context.windowsServiceExecutable) {
        throw new Error("Windows service Host executable is unavailable");
    }
    return context.windowsServiceExecutable;
}
async function requireSchtasksSuccess(context, args, message) {
    const result = await context.runCommand(SCHTASKS, args);
    if (result.exitCode !== 0) {
        throw commandError(message, result);
    }
}
async function requireWindowsHostStart(context) {
    const result = await context.runCommand(context.runnerExecutable, [
        "__host",
        "start-supervisor",
        "--agent-id",
        context.agentId,
        "--harness",
        context.harness,
        "--runner-home",
        context.runnerHome,
    ]);
    if (result.exitCode !== 0) {
        throw commandError("Could not start the iLands Runner native Host", result);
    }
}
async function waitForWindowsHostStop(context) {
    const deadline = Date.now() + context.waitTimeoutMs;
    while (Date.now() <= deadline) {
        const status = await loadWindowsHostStatus(context.paths.hostStatusPath);
        if (!status || status.state === "stopped" || !isPidAlive(status.pid)) {
            return;
        }
        await context.sleep(context.pollIntervalMs);
    }
    throw new Error(`iLands Runner native Host did not stop within ${context.waitTimeoutMs}ms`);
}
async function stopWindowsScheduledTaskInstance(context, daemonPid) {
    await unlinkIfExists(context.paths.enabledPath);
    let stoppedGracefully = false;
    try {
        // The native Host observes the marker, asks Node to abort the live daemon
        // and Harness epoch, then closes its Job Object after a bounded grace
        // period. Waiting for the Host as well as the daemon prevents the Task's
        // IgnoreNew policy from turning the following /Run into a silent no-op.
        await waitForWindowsHostStop(context);
        await waitForPidExit(context, daemonPid);
        stoppedGracefully = true;
    }
    catch {
        // Task Scheduler is the last-resort process-tree stop when the Host cannot
        // complete its own bounded shutdown. The post-/End waits below still have
        // to prove that no old instance remains before a restart can proceed.
    }
    await context.runCommand(SCHTASKS, ["/End", "/TN", context.taskName]);
    if (!stoppedGracefully) {
        await waitForWindowsHostStop(context);
        await waitForPidExit(context, daemonPid);
    }
}
async function loadWindowsHostStatus(path) {
    let raw;
    try {
        raw = await readFile(path, "utf8");
    }
    catch (error) {
        if (isNodeError(error) && error.code === "ENOENT")
            return undefined;
        throw error;
    }
    let value;
    try {
        value = JSON.parse(raw);
    }
    catch {
        return undefined;
    }
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
        return undefined;
    }
    const record = value;
    if (record.schemaVersion !== 1 ||
        !Number.isSafeInteger(record.pid) ||
        typeof record.pid !== "number" ||
        record.pid <= 0 ||
        typeof record.state !== "string") {
        return undefined;
    }
    return { pid: record.pid, state: record.state };
}
async function cleanupFailedWindowsServiceInstall(context) {
    await unlinkIfExists(context.paths.enabledPath);
    await unlinkIfExists(context.paths.installRecordPath);
    await unlinkIfExists(context.paths.plistPath);
}
async function removeWindowsRunFallback(context, required) {
    const query = await context.runCommand(REG, [
        "QUERY",
        WINDOWS_RUN_KEY,
        "/v",
        WINDOWS_RUN_VALUE,
    ]);
    if (query.exitCode !== 0)
        return;
    const result = await context.runCommand(REG, [
        "DELETE",
        WINDOWS_RUN_KEY,
        "/v",
        WINDOWS_RUN_VALUE,
        "/f",
    ]);
    if (required && result.exitCode !== 0) {
        throw commandError("Could not remove the iLands Runner HKCU Run fallback", result);
    }
}
async function requireSystemctlSuccess(context, args, message) {
    let result;
    try {
        result = await context.runCommand(SYSTEMCTL, args);
    }
    catch (error) {
        throw new Error(`${message}; Linux requires an active systemd user manager (systemctl --user): ${error instanceof Error ? error.message : String(error)}`);
    }
    if (result.exitCode !== 0) {
        throw commandError(`${message}; Linux requires an active systemd user manager (systemctl --user)`, result);
    }
}
async function bootoutIfLoaded(context) {
    const result = await context.runCommand(LAUNCHCTL, ["bootout", context.serviceTarget]);
    if (result.exitCode === 0 || isMissingServiceResult(result)) {
        return;
    }
    throw commandError("Could not stop the existing iLands Runner service", result);
}
async function requireCommandSuccess(context, args, message) {
    const result = await context.runCommand(LAUNCHCTL, args);
    if (result.exitCode !== 0) {
        throw commandError(message, result);
    }
}
function commandError(message, result) {
    return new Error(`${message}: ${commandDetail(result)}`);
}
function commandDetail(result) {
    return result.stderr.trim() || result.stdout.trim() || `exit ${result.exitCode}`;
}
function isMissingServiceResult(result) {
    const output = `${result.stdout}\n${result.stderr}`.toLowerCase();
    return (output.includes("could not find service") ||
        output.includes("no such process") ||
        output.includes("service not found"));
}
function isMissingSystemdUnit(result) {
    const output = `${result.stdout}\n${result.stderr}`.toLowerCase();
    return (output.includes("loadstate=not-found") ||
        output.includes("could not be found") ||
        output.includes("not loaded") ||
        output.includes("unit ai.ilands.runner.service does not exist"));
}
function baseStatus(context, override) {
    return {
        supported: true,
        installed: false,
        loaded: false,
        process: "stopped",
        connection: "unknown",
        label: RUNNER_SERVICE_LABEL,
        plistPath: context.paths.plistPath,
        logPath: context.paths.logPath,
        stdoutLogPath: context.paths.stdoutLogPath,
        ...override,
    };
}
function connectionState(processState, daemon, pidMatches) {
    if (processState !== "running") {
        return daemon?.state === "disconnected" || daemon?.state === "failed"
            ? "disconnected"
            : "unknown";
    }
    if (!daemon || !pidMatches || daemon.state === "starting") {
        return "connecting";
    }
    if (daemon.state === "connected" || daemon.state === "heartbeat_running") {
        return "connected";
    }
    if (daemon.state === "auth_required") {
        return "auth_required";
    }
    if (isHarnessRuntimeIssueCode(daemon.state)) {
        return daemon.state;
    }
    return "disconnected";
}
function serviceDaemonError(daemon) {
    if (daemon.runnerVersion === RUNNER_VERSION)
        return daemon.lastError;
    return (`Runner service version ${daemon.runnerVersion ?? "unknown"} does not match ` +
        `CLI version ${RUNNER_VERSION}; restart the iLands Runner service`);
}
async function writePlistAtomic(path, contents) {
    await writeServiceDefinitionAtomic(path, contents, "utf8");
}
async function writeServiceDefinitionAtomic(path, contents, encoding) {
    await mkdir(dirname(path), { recursive: true });
    const tempPath = `${path}.${process.pid}.${randomUUID()}.tmp`;
    const payload = encoding === "utf16le" ? `\ufeff${contents}` : contents;
    try {
        await writeFile(tempPath, payload, { encoding, mode: 0o644 });
        await chmod(tempPath, 0o644);
        await rename(tempPath, path);
        await chmod(path, 0o644);
    }
    finally {
        await unlinkIfExists(tempPath);
    }
}
async function saveWindowsServiceInstall(path, install) {
    await writeServiceDefinitionAtomic(path, `${JSON.stringify(install)}\n`, "utf8");
}
async function loadWindowsServiceInstall(path) {
    let raw;
    try {
        raw = await readFile(path, "utf8");
    }
    catch (error) {
        if (isNodeError(error) && error.code === "ENOENT")
            return undefined;
        throw error;
    }
    let value;
    try {
        value = JSON.parse(raw);
    }
    catch {
        return undefined;
    }
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
        return undefined;
    }
    const record = value;
    if (record.schemaVersion !== 1 ||
        (record.backend !== "task_scheduler" && record.backend !== "hkcu_run")) {
        return undefined;
    }
    return {
        schemaVersion: 1,
        backend: record.backend,
        ...(typeof record.taskName === "string" ? { taskName: record.taskName } : {}),
        ...(typeof record.registryValue === "string"
            ? { registryValue: record.registryValue }
            : {}),
    };
}
async function readLastLines(path, lines) {
    try {
        const contents = await readFile(path, "utf8");
        return contents.split("\n").filter(Boolean).slice(-lines);
    }
    catch (error) {
        if (isNodeError(error) && error.code === "ENOENT") {
            return [];
        }
        throw error;
    }
}
async function fileExists(path) {
    try {
        await stat(path);
        return true;
    }
    catch (error) {
        if (isNodeError(error) && error.code === "ENOENT") {
            return false;
        }
        throw error;
    }
}
async function unlinkIfExists(path) {
    try {
        await unlink(path);
    }
    catch (error) {
        if (!(isNodeError(error) && error.code === "ENOENT")) {
            throw error;
        }
    }
}
function ensureServicePlatform(platform) {
    if (platform !== "darwin" && platform !== "linux" && platform !== "win32") {
        throw new Error("iLands Runner background service supports macOS, Linux, and Windows only");
    }
}
function systemdQuote(value) {
    if (/[\0\r\n]/.test(value)) {
        throw new Error("systemd unit values cannot contain NUL or newlines");
    }
    return `"${value
        .replaceAll("\\", "\\\\")
        .replaceAll('"', '\\"')
        .replaceAll("%", "%%")}"`;
}
function posixShellQuote(value) {
    if (/[\0\r\n]/.test(value)) {
        throw new Error("Linux service values cannot contain NUL or newlines");
    }
    return `'${value.replaceAll("'", `'"'"'`)}'`;
}
function xmlEscape(value) {
    return value
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&apos;");
}
function runCommand(command, args) {
    return new Promise((resolve, reject) => {
        const child = spawn(command, args, {
            shell: false,
            stdio: ["ignore", "pipe", "pipe"],
        });
        const stdout = [];
        const stderr = [];
        child.stdout.on("data", (chunk) => stdout.push(chunk));
        child.stderr.on("data", (chunk) => stderr.push(chunk));
        child.on("error", reject);
        child.on("close", (code) => {
            resolve({
                exitCode: code ?? 1,
                stdout: Buffer.concat(stdout).toString("utf8"),
                stderr: Buffer.concat(stderr).toString("utf8"),
            });
        });
    });
}
function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
function isNodeError(error) {
    return error instanceof Error && "code" in error;
}
//# sourceMappingURL=service.js.map