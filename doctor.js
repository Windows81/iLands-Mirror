import { configPathForHome, loadRunnerConfig, resolveRunnerHome } from "./config.js";
import { checkBundledTool, startupCommandChecker } from "./startup-preflight.js";
import { applyHarnessAuthEnvironment, checkCommandAvailable, checkHarnessAvailable, checkHarnessReady, DEFAULT_HARNESS_PREFLIGHT_TIMEOUT_MS } from "./harness/preflight.js";
import { AGENT_HARNESS_KINDS, isAgentHarnessKind } from "./types.js";
import { loadCredentials } from "./byoa/store.js";
import { loadPreparedRuntime } from "./prepared-runtime.js";
export async function buildDoctorReport(input = {}) {
    const runnerHome = input.home ?? resolveRunnerHome();
    const config = await loadRunnerConfig(runnerHome);
    const preparedRuntime = config.runtimeBinding
        ? undefined
        : await loadPreparedRuntime(runnerHome);
    const timeoutMs = input.timeoutMs ?? DEFAULT_HARNESS_PREFLIGHT_TIMEOUT_MS;
    const commandChecker = startupCommandChecker(input.commandChecker ?? checkCommandAvailable);
    const credentials = (input.credentialLoader ?? loadCredentials)();
    const nowEpochSeconds = input.nowEpochSeconds ?? Math.floor(Date.now() / 1000);
    const selectedHarness = input.harness ??
        supportedHarness(config.runtimeBinding?.harness) ??
        supportedHarness(preparedRuntime?.harness) ??
        supportedHarness(config.localAgentSession?.harness);
    const pinnedCommand = selectedHarness !== undefined && config.runtimeBinding?.harness === selectedHarness
        ? config.runtimeBinding.harnessCommand
        : selectedHarness !== undefined && preparedRuntime?.harness === selectedHarness
            ? preparedRuntime.command
            : undefined;
    const selectedHarnessEnv = selectedHarness !== undefined && config.runtimeBinding?.harness === selectedHarness
        ? applyHarnessAuthEnvironment(config.runtimeBinding.harnessEnvironment)
        : selectedHarness !== undefined && preparedRuntime?.harness === selectedHarness
            ? applyHarnessAuthEnvironment(preparedRuntime.environment)
            : undefined;
    const checks = [
        configCheck(config),
        authCheck(config, credentials, nowEpochSeconds),
        agentBindingCheck(config),
        localSessionCheck(config)
    ];
    const [harnessResults, dl, ilands] = await Promise.all([
        Promise.all(AGENT_HARNESS_KINDS.map(async (harness) => [
            harness,
            selectedHarness === harness
                ? await checkHarnessReady(harness, timeoutMs, commandChecker, {
                    pinnedCommand,
                    runtimeSource: config.runtimeBinding?.harness === harness
                        ? config.runtimeBinding.runtimeSource
                        : preparedRuntime?.harness === harness
                            ? preparedRuntime.runtimeSource
                            : undefined,
                    env: selectedHarnessEnv,
                    platform: input.platform,
                    capabilities: "onboarding"
                })
                : await checkHarnessAvailable(harness, timeoutMs, commandChecker)
        ])),
        checkBundledTool("dl", commandChecker, timeoutMs),
        checkBundledTool("ilands", commandChecker, timeoutMs)
    ]);
    checks.push(...harnessResults.map(([harness, result]) => commandCheck(`harness.${harness}`, result, selectedHarness === harness)), commandCheck("tool.dl", dl), commandCheck("tool.ilands", ilands));
    const hasRunnableHarness = selectedHarness
        ? harnessResults.find(([harness]) => harness === selectedHarness)?.[1].ok === true
        : harnessResults.some(([, result]) => result.ok);
    const hasAuth = checks.find((check) => check.name === "runner_auth")?.ok ?? false;
    const hasAgentBinding = checks.find((check) => check.name === "agent_binding")?.ok ?? false;
    const hasTools = dl.ok && ilands.ok;
    const readyForDaemon = hasAuth && hasAgentBinding && hasRunnableHarness && hasTools;
    return {
        ok: checks.every((check) => check.ok || check.severity !== "error"),
        runnerHome,
        configPath: configPathForHome(runnerHome),
        apiBaseUrl: config.apiBaseUrl,
        readyForDaemon,
        ...(selectedHarness ? { selectedHarness } : {}),
        checks
    };
}
function configCheck(config) {
    return {
        name: "config",
        ok: true,
        severity: "info",
        message: "runner config loaded",
        details: {
            apiBaseUrl: config.apiBaseUrl,
            runnerVersion: config.runnerVersion
        }
    };
}
function authCheck(config, credentials, nowEpochSeconds) {
    if (!config.auth) {
        return {
            name: "runner_auth",
            ok: false,
            severity: "error",
            message: "runner is not connected; create a Passport activation or bind an existing iLands Agent"
        };
    }
    if (config.auth.status !== "active") {
        return {
            name: "runner_auth",
            ok: false,
            severity: "error",
            message: `runner auth is ${config.auth.status}`,
            details: {
                userId: config.auth.userId,
                agentId: config.auth.agentId
            }
        };
    }
    if (!credentials) {
        return {
            name: "runner_auth",
            ok: false,
            severity: "error",
            message: "runner auth metadata is active, but credentials are not accessible in this environment"
        };
    }
    if (credentials.user.id !== config.auth.userId) {
        return {
            name: "runner_auth",
            ok: false,
            severity: "error",
            message: "runner credentials belong to a different user"
        };
    }
    if (credentials.expiresAt <= nowEpochSeconds) {
        // Match the runtime remedy: without a refresh token, `auth refresh` fails
        // identically (CredentialReauthRequiredError) — only re-authorization or
        // a fresh login helps.
        const message = credentials.refreshToken
            ? "runner access token is expired; it refreshes automatically, or run ilands-runner auth refresh to force it"
            : credentials.authMode === "device"
                ? "runner access token is expired and no refresh token is available (secret store entry missing or unreadable); run ilands-runner auth reauthorize --harness <selected-harness> to re-authorize"
                : "runner access token is expired and no refresh token is stored; run ilands-runner login";
        return {
            name: "runner_auth",
            ok: false,
            severity: "error",
            message
        };
    }
    return {
        name: "runner_auth",
        ok: true,
        severity: "error",
        message: "runner auth is active and credentials are accessible",
        details: {
            userId: config.auth.userId,
            agentId: config.auth.agentId,
        }
    };
}
function agentBindingCheck(config) {
    const agentId = config.auth?.agentId ?? config.localAgentSession?.agentId;
    if (agentId === undefined) {
        return {
            name: "agent_binding",
            ok: false,
            severity: "warning",
            message: "no agent binding configured yet"
        };
    }
    return {
        name: "agent_binding",
        ok: true,
        severity: "info",
        message: "agent binding configured",
        details: {
            agentId,
            bindingId: config.auth?.bindingId
        }
    };
}
function localSessionCheck(config) {
    if (!config.localAgentSession) {
        return {
            name: "local_agent_session",
            ok: false,
            severity: "warning",
            message: "no local harness epoch recorded yet"
        };
    }
    if (config.auth?.agentId !== undefined &&
        config.localAgentSession.agentId !== config.auth.agentId) {
        return {
            name: "local_agent_session",
            ok: false,
            severity: "warning",
            message: "latest local harness epoch belongs to a different agent",
            details: {
                configuredAgentId: config.auth.agentId,
                localAgentSession: config.localAgentSession
            }
        };
    }
    return {
        name: "local_agent_session",
        ok: true,
        severity: "info",
        message: "latest local harness epoch recorded",
        details: config.localAgentSession
    };
}
function commandCheck(name, result, required = false) {
    return {
        name,
        ok: result.ok,
        severity: result.ok
            ? "info"
            : required || name.startsWith("tool.")
                ? "error"
                : "warning",
        message: result.message,
        details: {
            command: result.command,
            parsedVersion: result.parsedVersion,
            authenticated: result.authenticated,
            action: result.action,
            installUrl: result.installUrl,
            loginCommand: result.loginCommand,
            retryCommand: result.retryCommand,
            remedy: result.remedy,
            documentationUrl: result.documentationUrl,
            platformPrerequisites: result.platformPrerequisites,
            versionOutput: result.versionOutput
        }
    };
}
function supportedHarness(value) {
    return isAgentHarnessKind(value) ? value : undefined;
}
//# sourceMappingURL=doctor.js.map