#!/usr/bin/env node
import { spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import { win32 as windowsPath } from "node:path";
import { fileURLToPath } from "node:url";
import { getRunnerEdgeHealth, prepareCliExecution } from "./api.js";
import { runLoginCommand, runLogoutCommand, runWhoamiCommand } from "./byoa/cli.js";
import { activateExistingAgent, activatePassport, activateWindowsHandoff, clearCompletedWindowsHandoff, resumePassportActivation, revokeDeviceAuthorization } from "./byoa/device-auth.js";
import { createWindowsOnboardingHandoff } from "./byoa/windows-handoff.js";
import { openBrowser } from "./byoa/oauth.js";
import { DEFAULT_BYOA_GATEWAY_URL, byoaGatewayUrlFor, loadFreshCredentials } from "./byoa/resolve.js";
import { syncAgentAccessCredentials, withCredentialStoreReporter } from "./byoa/store.js";
import { clearActiveRunState, loadActiveRunState, loadRunnerConfig, normalizeApiBaseUrl, RUNNER_VERSION, saveAgentBinding, saveRunnerConfig, upsertLocalAgentSession, upsertRuntimeBinding } from "./config.js";
import { runDaemon } from "./daemon.js";
import { buildDoctorReport } from "./doctor.js";
import { parseIlandsId } from "./ids.js";
import { parsePassport } from "./passport.js";
import { installAgentPlugin } from "./plugin.js";
import { clearPreparedRuntime, loadPreparedRuntime, savePreparedRuntime, } from "./prepared-runtime.js";
import { appDownloadForActivationPurpose } from "./product-links.js";
import { resolveSpawnInvocation } from "./platform.js";
import { getRunnerServiceStatus, installRunnerService, readRunnerServiceLogs, restartRunnerService, uninstallRunnerService } from "./service.js";
import { runDlCommand, runIlandsCommand } from "./tool-wrapper.js";
import { applyHarnessAuthEnvironment, DEFAULT_HARNESS_PREFLIGHT_TIMEOUT_MS, harnessLoginArgs } from "./harness/preflight.js";
import { prepareHarnessRuntime, } from "./harness/runtime-resolver.js";
import { applyUpdate, checkForUpdate, rollbackPendingUpdate, setAutoUpdate, updateStatus, } from "./update.js";
import { assertWindowsHostReady, probeWindowsHost } from "./windows-host.js";
import { humanOutputRequested, renderWindowsServiceLogs, renderWindowsServiceStatus, WindowsOnboardingPresenter, windowsReadyError, } from "./windows-human-output.js";
import { monitorWindowsHostShutdownRequest, releaseWindowsHostStartBarrier } from "./windows-start-barrier.js";
export async function main(argv = process.argv.slice(2)) {
    const parsed = parseArgs(argv);
    if (isVersionRequest(parsed)) {
        printVersion();
        return;
    }
    if (isHelpRequest(parsed)) {
        printHelp();
        return;
    }
    switch (parsed.command) {
        case "init":
            await initCommand(parsed.flags);
            return;
        case "login":
            await loginCommand(parsed.flags);
            return;
        case "logout":
            await logoutCommand();
            return;
        case "whoami":
            await whoamiCommand();
            return;
        case "auth":
            await authCommand(parsed.flags);
            return;
        case "passport":
            await passportCommand(parsed.flags);
            return;
        case "handoff":
            if (parsed.flags.get("action") === "claim") {
                await withWindowsOutput(parsed.flags, () => handoffCommand(parsed.flags));
            }
            else
                await handoffCommand(parsed.flags);
            return;
        case "bind":
            await bindCommand(parsed.flags);
            return;
        case "plugin":
            await pluginCommand(parsed.flags);
            return;
        case "harness":
            await harnessCommand(parsed.flags);
            return;
        case "host":
            await hostCommand(parsed.flags);
            return;
        case "prepare":
            await prepareCommand(parsed.flags);
            return;
        case "dl":
            await dlCommand(parsed);
            return;
        case "ilands":
            await ilandsCommand(parsed);
            return;
        case "daemon":
            await releaseWindowsHostStartBarrier();
            await daemonCommand(parsed.flags);
            return;
        case "service":
            await withWindowsOutput(parsed.flags, () => serviceCommand(parsed.flags));
            return;
        case "update":
            await updateCommand(parsed.flags);
            return;
        case "onboarding":
            throw new Error("Runner Oracle onboarding is retired. Upgrade to the current Passport Device Authorization flow.");
        case "health":
            await healthCommand(parsed.flags);
            return;
        case "doctor":
            await doctorCommand(parsed.flags);
            return;
        case "session":
            await sessionCommand(parsed.flags);
            return;
        case "version":
            printVersion();
            return;
        case "help":
        case "":
            printHelp();
            return;
        default:
            throw new Error(`Unknown command: ${parsed.command}`);
    }
}
function withWindowsOutput(flags, run) {
    if (!humanOutputRequested(flags.get("output")))
        return run();
    return withCredentialStoreReporter((event) => process.stdout.write(`Windows credential storage: ${event.replaceAll("_", " ")}.\n`), run);
}
export function parseArgs(argv) {
    const [command = "", ...rest] = argv;
    const flags = new Map();
    const positionals = [];
    for (let index = 0; index < rest.length; index += 1) {
        const raw = rest[index];
        if (raw === "--") {
            positionals.push(...rest.slice(index + 1));
            break;
        }
        if (!raw.startsWith("--")) {
            if (command === "dl" || command === "ilands") {
                positionals.push(...rest.slice(index));
                break;
            }
            if ((command === "onboarding" ||
                command === "auth" ||
                command === "bind" ||
                command === "handoff" ||
                command === "passport" ||
                command === "service" ||
                command === "update" ||
                command === "host" ||
                command === "harness") &&
                !flags.has("action")) {
                flags.set("action", raw);
                continue;
            }
            if (command === "plugin" && !flags.has("action")) {
                flags.set("action", raw);
                continue;
            }
            throw new Error(`Unexpected positional argument: ${raw}`);
        }
        const key = raw.slice(2);
        const next = rest[index + 1];
        if (next === undefined || next.startsWith("--")) {
            flags.set(key, "true");
        }
        else {
            flags.set(key, next);
            index += 1;
        }
    }
    return { command, flags, positionals };
}
function isHelpRequest(parsed) {
    return (parsed.command === "--help" ||
        parsed.command === "-h" ||
        parsed.flags.has("help") ||
        parsed.flags.has("h"));
}
function isVersionRequest(parsed) {
    return parsed.command === "--version" || parsed.command === "-v";
}
async function initCommand(flags) {
    const userId = flags.get("user-id")?.trim();
    const agentId = optionalIdFlag(flags, "agent-id");
    const existing = await loadRunnerConfig();
    const apiBaseOverride = flags.get("api-base") !== undefined
        ? normalizeApiBaseUrl(flags.get("api-base") ?? "")
        : undefined;
    if (existing.auth?.status === "active") {
        throw new Error("Runner is already authenticated. Use the existing auth or run `ilands-runner auth revoke` before initializing again.");
    }
    if (flags.has("legacy-pairing")) {
        throw new Error("Legacy pairing has been removed from the BYOA runner MVP. Run `ilands-runner init` to authenticate with browser OAuth.");
    }
    if (userId) {
        throw new Error("Direct --user-id init has been removed. Run `ilands-runner init` to authenticate with browser OAuth.");
    }
    let creds = await loadFreshCredentials();
    if (!creds) {
        const loginResult = await runLoginCommand(initLoginArgv(flags));
        if (loginResult.stdout) {
            process.stderr.write(loginResult.stdout);
        }
        if (loginResult.stderr) {
            process.stderr.write(loginResult.stderr);
        }
        if (loginResult.exitCode !== 0) {
            throw new Error("ilands-runner login failed during init");
        }
        creds = await loadFreshCredentials();
    }
    if (!creds) {
        throw new Error("iLands login did not produce credentials");
    }
    syncAgentAccessCredentials(creds);
    const configuredApiBase = process.env.ILANDS_RUNNER_API_BASE_URL?.trim();
    const existingCustomApiBase = existing.apiBaseUrl !== DEFAULT_BYOA_GATEWAY_URL ? existing.apiBaseUrl : undefined;
    const gatewayUrl = apiBaseOverride ??
        (configuredApiBase ? normalizeApiBaseUrl(configuredApiBase) : undefined) ??
        existingCustomApiBase ??
        byoaGatewayUrlFor(creds);
    const baseConfig = {
        ...existing,
        apiBaseUrl: normalizeApiBaseUrl(gatewayUrl),
        auth: {
            userId: creds.user.id,
            status: "active",
            ...(agentId ? { agentId } : {})
        }
    };
    await saveRunnerConfig(baseConfig);
    printJson({
        ok: true,
        mode: "byoa",
        userId: creds.user.id,
        agentId: baseConfig.auth?.agentId,
        gatewayUrl
    });
}
function initLoginArgv(flags) {
    const argv = [];
    for (const key of ["client-id", "issuer", "gateway", "timeout-seconds"]) {
        const value = flags.get(key);
        if (value !== undefined) {
            argv.push(`--${key}`, value);
        }
    }
    if (!flags.has("gateway") && flags.has("api-base")) {
        argv.push("--gateway", normalizeApiBaseUrl(flags.get("api-base") ?? ""));
    }
    if (flags.has("no-browser")) {
        argv.push("--no-browser");
    }
    return argv;
}
async function authCommand(flags) {
    const action = requireFlag(flags, "action");
    switch (action) {
        case "poll":
            throw new Error("Legacy auth poll has been removed. Run `ilands-runner init`.");
        case "approve":
            throw new Error("Legacy auth approve has been removed. Run `ilands-runner init`.");
        case "refresh":
            await authRefreshCommand();
            return;
        case "reauthorize":
            await authReauthorizeCommand(flags);
            return;
        case "revoke":
            await authRevokeCommand();
            return;
        default:
            throw new Error("auth action must be one of: poll, approve, refresh, reauthorize, revoke");
    }
}
async function loginCommand(flags) {
    const result = await runLoginCommand(authFlagsToArgv(flags));
    writeAuthResult(result);
}
async function logoutCommand() {
    writeAuthResult(runLogoutCommand());
}
async function whoamiCommand() {
    const result = await runWhoamiCommand();
    writeAuthResult(result);
}
function writeAuthResult(result) {
    if (result.stdout) {
        process.stdout.write(result.stdout);
    }
    if (result.stderr) {
        process.stderr.write(result.stderr);
    }
    if (result.exitCode !== 0) {
        process.exitCode = result.exitCode;
    }
}
function authFlagsToArgv(flags) {
    const argv = [];
    for (const key of ["client-id", "issuer", "gateway", "timeout-seconds"]) {
        const value = flags.get(key);
        if (value !== undefined) {
            argv.push(`--${key}`, value);
        }
    }
    if (flags.has("no-browser")) {
        argv.push("--no-browser");
    }
    return argv;
}
async function authRefreshCommand() {
    const creds = await loadFreshCredentials();
    if (!creds) {
        throw new Error("Runner is not authenticated. Run `ilands-runner init` first.");
    }
    syncAgentAccessCredentials(creds);
    printJson({
        ok: true,
        userId: creds.user.id,
        expiresAt: creds.expiresAt
    });
}
async function authReauthorizeCommand(flags) {
    const existing = await loadRunnerConfig();
    const agentId = existing.auth?.agentId;
    if (!agentId) {
        throw new Error("Runner has no existing Agent binding to re-authorize; use the Passport activation flow");
    }
    const configuredHarness = existing.runtimeBinding?.harness;
    const harness = requireHarness(flags.get("harness") ?? configuredHarness);
    const prepared = await requireSelectedHarnessReady(harness, existing.runtimeBinding);
    const gatewayUrl = normalizeApiBaseUrl(flags.get("api-base") ??
        process.env.ILANDS_RUNNER_API_BASE_URL?.trim() ??
        existing.apiBaseUrl);
    const result = await activateExistingAgent({
        harness,
        gatewayUrl,
        timeoutSeconds: optionalPositiveIntegerFlag(flags, "timeout-seconds"),
        onActivationCreated: printRunnerActivationCreated,
        onAuthorizationRequired: printRunnerAuthorizationRequired
    });
    await completeDeviceSetup(existing, result, prepared);
}
async function authRevokeCommand() {
    const config = await loadRunnerConfig();
    await stopInstalledRunnerService(config);
    const credentials = await loadFreshCredentials();
    if (credentials?.authMode === "device") {
        await revokeDeviceAuthorization({
            credentials,
            gatewayUrl: byoaGatewayUrlFor(credentials)
        });
    }
    const configuredAgentId = config.auth?.agentId ?? config.localAgentSession?.agentId;
    if (configuredAgentId !== undefined) {
        await clearActiveRunState(configuredAgentId);
    }
    let logoutError;
    try {
        runLogoutCommand();
    }
    catch (error) {
        logoutError = error;
    }
    await clearPreparedRuntime();
    await saveRunnerConfig({
        ...config,
        auth: undefined,
    });
    if (logoutError)
        throw logoutError;
    printJson({ ok: true, revoked: true });
}
async function passportCommand(flags) {
    const action = requireFlag(flags, "action");
    switch (action) {
        case "activate":
            await passportActivateCommand(flags);
            return;
        case "resume":
            await passportResumeCommand(flags);
            return;
        default:
            throw new Error("passport action must be one of: activate, resume");
    }
}
async function handoffCommand(flags) {
    const action = requireFlag(flags, "action");
    switch (action) {
        case "create":
            await handoffCreateCommand(flags);
            return;
        case "claim":
            await handoffClaimCommand(flags);
            return;
        default:
            throw new Error("handoff action must be one of: create, claim");
    }
}
async function handoffCreateCommand(flags) {
    if (flags.get("stdin") !== "true") {
        throw new Error("Windows handoff creation requires --stdin");
    }
    if (flags.has("runtime-target") &&
        flags.get("runtime-target") !== "native-windows-user") {
        throw new Error("Windows handoff runtime target must be native-windows-user");
    }
    const existing = await loadRunnerConfig();
    const passport = parsePassport(JSON.parse(await readStdin()));
    const harness = requireHarness(flags.get("harness"));
    const gatewayUrl = trustedWindowsHandoffGatewayUrl(flags.get("api-base") ??
        process.env.ILANDS_RUNNER_API_BASE_URL?.trim() ??
        existing.apiBaseUrl);
    const result = await createWindowsOnboardingHandoff({
        passport,
        harness,
        gatewayUrl,
    });
    printJson({
        event: "windows_handoff_created",
        ...result,
    });
}
async function handoffClaimCommand(flags) {
    if (process.platform !== "win32") {
        throw new Error("Windows handoff claim requires native Windows");
    }
    if (flags.has("token") || flags.has("handoff-token")) {
        throw new Error("Windows handoff token must not be placed in process arguments; use the installer-provided environment handoff");
    }
    const handoffToken = process.env.ILANDS_RUNNER_WINDOWS_HANDOFF_TOKEN?.trim() ?? "";
    delete process.env.ILANDS_RUNNER_WINDOWS_HANDOFF_TOKEN;
    if (!handoffToken) {
        throw new Error("Windows handoff token is missing");
    }
    const human = humanOutputRequested(flags.get("output"));
    const host = await assertWindowsHostReady();
    if (human && !host.executable)
        throw new Error("Native Windows Host path is unavailable");
    const presenter = human && host.executable
        ? new WindowsOnboardingPresenter(RUNNER_VERSION, host.executable)
        : undefined;
    try {
        const existing = await loadRunnerConfig();
        if (existing.auth?.status === "active") {
            // We cannot prove this is the same already-consumed handoff. Preserve the
            // existing identity, but never report a different Passport as completed.
            throw new Error("Runner is already bound. This handoff was not claimed. Check the existing Runner status; do not reinstall or revoke it merely because an isolated Agent reports an old version.");
        }
        const gatewayUrl = trustedWindowsHandoffGatewayUrl(flags.get("api-base") ??
            process.env.ILANDS_RUNNER_API_BASE_URL?.trim() ??
            existing.apiBaseUrl);
        let prepared;
        const result = await activateWindowsHandoff({
            handoffToken,
            gatewayUrl,
            timeoutSeconds: optionalPositiveIntegerFlag(flags, "timeout-seconds"),
            onHandoffClaimed: async (activation) => {
                presenter?.prepare(activation.harness);
                prepared = await prepareWindowsHandoffHarness(activation.harness, presenter, existing.runtimeBinding?.harness === activation.harness ? existing.runtimeBinding : undefined);
                presenter?.harnessReady(activation.harness);
            },
            onActivationCreated: presenter ? undefined : printRunnerActivationCreated,
            onAuthorizationRequired: presenter
                ? async (activation) => {
                    presenter.authorize(activation);
                    await openBrowser(activation.verificationUrlComplete);
                }
                : printRunnerAuthorizationRequired,
            onAuthorizationApproved: () => presenter?.approved(),
        });
        if (!prepared) {
            throw new Error("Windows handoff Harness preparation did not complete");
        }
        await completeDeviceSetup(existing, result, prepared, presenter);
    }
    catch (error) {
        if (!presenter)
            throw error;
        presenter.failure(error);
        process.exitCode = 2;
    }
}
export function trustedWindowsHandoffGatewayUrl(raw, env = process.env) {
    const normalized = normalizeApiBaseUrl(raw);
    if (normalized === DEFAULT_BYOA_GATEWAY_URL) {
        return normalized;
    }
    const parsed = new URL(normalized);
    const loopback = parsed.hostname === "localhost" ||
        parsed.hostname === "127.0.0.1" ||
        parsed.hostname === "[::1]";
    if (env.ILANDS_RUNNER_WINDOWS_HANDOFF_TEST_MODE === "1" &&
        loopback) {
        return normalized;
    }
    throw new Error(`Windows handoff gateway must be ${DEFAULT_BYOA_GATEWAY_URL}; loopback overrides require ILANDS_RUNNER_WINDOWS_HANDOFF_TEST_MODE=1`);
}
async function prepareWindowsHandoffHarness(harness, presenter, binding) {
    if (harness !== "claude-code" && harness !== "codex") {
        throw new Error(`${harness} is not certified for native Windows onboarding`);
    }
    await assertWindowsHostReady(harness);
    let prepared = await prepareHarnessRuntime(harness, binding, {
        timeoutMs: DEFAULT_HARNESS_PREFLIGHT_TIMEOUT_MS,
        preparedRuntime: binding ? undefined : await loadPreparedRuntime(),
    });
    if (!binding)
        await persistPreparedHarnessRuntime(prepared);
    if (!prepared.readiness.ok &&
        (prepared.readiness.action === "login" ||
            prepared.readiness.action === "configure")) {
        presenter?.login(harness);
        const invocation = resolveSpawnInvocation(prepared.command, harnessLoginArgs(harness), { env: applyHarnessAuthEnvironment(prepared.environment) });
        const exitCode = await runInteractiveHarnessCommand(invocation, applyHarnessAuthEnvironment(prepared.environment));
        if (exitCode !== 0) {
            throw new Error(`${harness} login exited with code ${exitCode}`);
        }
        prepared = await prepareHarnessRuntime(harness, binding, {
            timeoutMs: DEFAULT_HARNESS_PREFLIGHT_TIMEOUT_MS,
            preparedRuntime: binding ? undefined : await loadPreparedRuntime(),
        });
        if (!binding)
            await persistPreparedHarnessRuntime(prepared);
    }
    if (!prepared.readiness.ok) {
        throw new Error(prepared.readiness.message);
    }
    const pluginEnvironment = applyHarnessAuthEnvironment(prepared.environment);
    if (harness === "codex") {
        pluginEnvironment.ILANDS_RUNNER_CODEX_BIN = prepared.command;
    }
    await installAgentPlugin({ target: harness }, { env: pluginEnvironment });
    return prepared;
}
async function passportActivateCommand(flags) {
    if (flags.get("stdin") !== "true") {
        throw new Error("Passport activation requires --stdin");
    }
    const existing = await loadRunnerConfig();
    if (existing.auth?.status === "active") {
        throw new Error("Runner is already bound. Revoke the existing authorization before creating another identity.");
    }
    const passport = parsePassport(JSON.parse(await readStdin()));
    const harness = requireHarness(flags.get("harness"));
    const prepared = await requireSelectedHarnessReady(harness);
    const gatewayUrl = normalizeApiBaseUrl(flags.get("api-base") ??
        process.env.ILANDS_RUNNER_API_BASE_URL?.trim() ??
        existing.apiBaseUrl);
    const result = await activatePassport({
        passport,
        harness,
        gatewayUrl,
        timeoutSeconds: optionalPositiveIntegerFlag(flags, "timeout-seconds"),
        onActivationCreated: printRunnerActivationCreated,
        onAuthorizationRequired: printRunnerAuthorizationRequired
    });
    await completeDeviceSetup(existing, result, prepared);
}
async function passportResumeCommand(flags) {
    const existing = await loadRunnerConfig();
    if (existing.auth?.status === "active") {
        throw new Error("Runner is already bound. Check the existing Runner status; do not resume a completed authorization or reinstall it.");
    }
    const activationId = requireIdFlag(flags, "activation-id");
    // Recovery may query /token and persist credentials before Harness preparation.
    // Attest the interactive Windows context before entering that recovery path.
    if (process.platform === "win32")
        await assertWindowsHostReady();
    let prepared;
    const result = await resumePassportActivation({
        activationId,
        timeoutSeconds: optionalPositiveIntegerFlag(flags, "timeout-seconds"),
        onPreparationRequired: async (activation) => {
            const binding = existing.runtimeBinding?.harness === activation.harness ? existing.runtimeBinding : undefined;
            prepared = activation.transport === "windows_handoff"
                ? await prepareWindowsHandoffHarness(activation.harness, undefined, binding)
                : await requireSelectedHarnessReady(activation.harness, binding);
        },
        onActivationCreated: printRunnerActivationCreated,
        onAuthorizationRequired: printRunnerAuthorizationRequired,
    });
    if (!prepared)
        throw new Error("Resumed Harness preparation did not complete");
    await completeDeviceSetup(existing, result, prepared);
}
async function bindCommand(flags) {
    const action = requireFlag(flags, "action");
    if (action !== "activate") {
        throw new Error("bind action must be: activate");
    }
    const existing = await loadRunnerConfig();
    if (existing.auth?.status === "active") {
        throw new Error("Runner is already bound. Revoke the existing authorization before binding another Agent.");
    }
    const harness = requireHarness(flags.get("harness"));
    const prepared = await requireSelectedHarnessReady(harness);
    const gatewayUrl = normalizeApiBaseUrl(flags.get("api-base") ??
        process.env.ILANDS_RUNNER_API_BASE_URL?.trim() ??
        existing.apiBaseUrl);
    const result = await activateExistingAgent({
        harness,
        gatewayUrl,
        timeoutSeconds: optionalPositiveIntegerFlag(flags, "timeout-seconds"),
        onActivationCreated: printRunnerActivationCreated,
        onAuthorizationRequired: printRunnerAuthorizationRequired
    });
    await completeDeviceSetup(existing, result, prepared);
}
function printRunnerActivationCreated(activation) {
    process.stdout.write(`${JSON.stringify({
        event: "runner_activation_created",
        activationId: activation.activationId,
        expiresAt: activation.expiresAt
    })}\n`);
}
/**
 * Human-action state: the activation exists and Runner is polling, but the
 * signed-in iLands owner has not approved it yet. Only the public user code and
 * verification URLs are emitted; deviceCode and device keys stay private.
 */
function printRunnerAuthorizationRequired(activation) {
    process.stdout.write(`${JSON.stringify({
        event: "runner_authorization_required",
        authorizationMode: "remote_device",
        verificationUrl: activation.verificationUrl,
        verificationUrlComplete: activation.verificationUrlComplete,
        userCode: activation.userCode,
        expiresAt: activation.expiresAt,
        pollIntervalSeconds: activation.intervalSeconds
    })}\n`);
}
async function completeDeviceSetup(existing, result, prepared, presenter) {
    const agentId = parseIlandsId(result.agentId, "agentId");
    const authorizationId = parseIlandsId(result.credentials.authorizationId ?? "", "authorizationId");
    const harness = requireHarness(result.credentials.harness);
    if (prepared.harness !== harness) {
        throw new Error("Activated Harness does not match the prepared runtime");
    }
    const authenticated = {
        ...existing,
        apiBaseUrl: normalizeApiBaseUrl(result.activation.gatewayUrl),
        auth: {
            userId: result.credentials.user.id,
            status: "provisioning",
            authorizationId,
            runnerId: result.credentials.runnerId,
            agentId,
            onboardingCompletedAt: new Date().toISOString()
        }
    };
    const configured = upsertRuntimeBinding(authenticated, {
        agentId,
        harness,
        harnessCommand: prepared.command,
        harnessVersion: prepared.version,
        harnessEnvironment: prepared.environment,
        runtimeSource: prepared.runtimeSource
    });
    await saveRunnerConfig(configured);
    await clearPreparedRuntime();
    let service;
    let serviceError = prepared.readiness.ok
        ? undefined
        : prepared.readiness.message;
    if (serviceError === undefined &&
        (process.platform === "darwin" ||
            process.platform === "linux" ||
            process.platform === "win32")) {
        try {
            service = await installRunnerService(configured);
        }
        catch (error) {
            serviceError = error instanceof Error ? error.message : String(error);
        }
    }
    if (process.platform === "win32" && !serviceError) {
        try {
            const host = await assertWindowsHostReady(harness);
            serviceError = windowsReadyError(service, RUNNER_VERSION, host.activeRunnerVersion);
        }
        catch (error) {
            serviceError = error instanceof Error ? error.message : String(error);
        }
    }
    if (!serviceError && service?.connection === "connected" && configured.auth) {
        await saveRunnerConfig({
            ...configured,
            auth: {
                ...configured.auth,
                status: "active"
            }
        });
    }
    const appDownload = appDownloadForActivationPurpose(result.activation.purpose);
    if (presenter) {
        if (serviceError)
            presenter.failure(new Error(serviceError));
        else if (service)
            presenter.complete(service);
    }
    else
        printJson({
            ok: serviceError === undefined,
            status: serviceError ? "agent_created_service_pending" : "ready",
            agentId,
            authorizationId,
            harness,
            ...(appDownload ? { appDownload } : {}),
            ...(service ? { service } : {}),
            ...(serviceError ? { serviceError } : {})
        });
    if (serviceError)
        process.exitCode = 2;
    if (!serviceError && result.activation.transport === "windows_handoff") {
        try {
            await clearCompletedWindowsHandoff(result.activation);
        }
        catch {
            // Connected state is already durable. Cleanup cannot invalidate it in
            // either the human bootstrap or the JSON/resume entry point.
            if (presenter)
                presenter.cleanupWarning();
            else
                process.stderr.write("Note: setup is complete, but temporary onboarding records could not be removed. Runner remains connected; do not rerun installation.\n");
        }
    }
    return serviceError === undefined;
}
async function stopInstalledRunnerService(config) {
    if ((process.platform === "darwin" ||
        process.platform === "linux" ||
        process.platform === "win32") &&
        config.auth?.agentId !== undefined &&
        config.auth.onboardingCompletedAt !== undefined) {
        const service = await getRunnerServiceStatus(config);
        if (service.installed || service.loaded) {
            await uninstallRunnerService(config);
        }
    }
}
async function pluginCommand(flags) {
    const action = requireFlag(flags, "action");
    switch (action) {
        case "install":
            await pluginInstallCommand(flags);
            return;
        default:
            throw new Error("plugin action must be: install");
    }
}
async function pluginInstallCommand(flags) {
    if (flags.has("cwd")) {
        throw new Error("--cwd is no longer supported; iLands integrations install only at user scope");
    }
    const target = requirePluginTarget(flags.get("target"));
    const config = await loadRunnerConfig();
    const binding = config.runtimeBinding;
    const preparedRuntime = binding ? undefined : await loadPreparedRuntime();
    const selectedHarness = binding?.harness ?? preparedRuntime?.harness;
    if (selectedHarness !== undefined && target !== selectedHarness) {
        throw new Error(`Plugin target ${target} does not match the prepared ${selectedHarness} runtime`);
    }
    const selectedEnvironment = binding?.harnessEnvironment ?? preparedRuntime?.environment;
    const selectedCommand = binding?.harnessCommand ?? preparedRuntime?.command;
    const env = { ...applyHarnessAuthEnvironment(selectedEnvironment) };
    if (selectedHarness === "codex" && selectedCommand) {
        env.ILANDS_RUNNER_CODEX_BIN = selectedCommand;
    }
    const result = await installAgentPlugin({ target }, { env });
    printJson({ ok: true, result });
}
async function harnessCommand(flags) {
    const action = requireFlag(flags, "action");
    const harness = requireHarness(flags.get("harness"));
    const config = await loadRunnerConfig();
    const binding = config.runtimeBinding;
    const savedPreparedRuntime = binding ? undefined : await loadPreparedRuntime();
    switch (action) {
        case "prepare": {
            const prepared = await prepareHarnessRuntime(harness, binding, {
                preparedRuntime: savedPreparedRuntime?.harness === harness
                    ? savedPreparedRuntime
                    : undefined,
                refreshExternalSelection: true,
            });
            if (binding && prepared.readiness.available) {
                await saveRunnerConfig(upsertRuntimeBinding(config, {
                    agentId: binding.agentId,
                    harness: binding.harness,
                    runtimeSource: binding.runtimeSource,
                    harnessCommand: prepared.command,
                    harnessVersion: prepared.version,
                    harnessEnvironment: prepared.environment,
                }));
            }
            else if (!binding) {
                await savePreparedRuntime({
                    harness: prepared.harness,
                    runtimeSource: prepared.runtimeSource,
                    command: prepared.command,
                    version: prepared.version,
                    environment: prepared.environment,
                });
            }
            printJson({
                ok: prepared.readiness.ok,
                harness,
                runtimeSource: prepared.runtimeSource,
                command: prepared.command,
                version: prepared.version,
                available: prepared.readiness.available,
                authenticated: prepared.readiness.authenticated,
                action: prepared.readiness.action,
                loginCommand: prepared.readiness.loginCommand,
                retryCommand: prepared.readiness.retryCommand,
                message: prepared.readiness.message,
            });
            if (!prepared.readiness.ok)
                process.exitCode = 2;
            return;
        }
        case "login": {
            const prepared = await prepareHarnessRuntime(harness, binding, {
                preparedRuntime: savedPreparedRuntime,
            });
            if (!binding) {
                await persistPreparedHarnessRuntime(prepared);
            }
            if (prepared.readiness.action !== "login" &&
                prepared.readiness.action !== "configure" &&
                !prepared.readiness.ok) {
                throw new Error(prepared.readiness.message);
            }
            if (harness === "pi") {
                throw new Error("Pi login is interactive inside Pi; run `pi`, then use `/login`, and rerun Runner Doctor");
            }
            const invocation = resolveSpawnInvocation(prepared.command, harnessLoginArgs(harness), {
                env: applyHarnessAuthEnvironment(prepared.environment),
            });
            const exitCode = await runInteractiveHarnessCommand(invocation, applyHarnessAuthEnvironment(prepared.environment));
            if (exitCode !== 0)
                process.exitCode = exitCode;
            return;
        }
        default:
            throw new Error("harness action must be one of: prepare, login");
    }
}
function runInteractiveHarnessCommand(invocation, env) {
    return new Promise((resolve, reject) => {
        const child = spawn(invocation.command, invocation.args, {
            env,
            shell: false,
            stdio: "inherit",
            windowsVerbatimArguments: invocation.windowsVerbatimArguments ?? false,
        });
        child.once("error", reject);
        child.once("close", (code) => resolve(code ?? 1));
    });
}
async function prepareCommand(flags) {
    const config = await loadRunnerConfig();
    const prepared = await prepareCliExecution(config, {
        agentId: requireConfiguredAgentId(config, flags),
        runId: requireIdFlag(flags, "run-id"),
        idempotencyKey: flags.get("idempotency-key"),
        ttlSeconds: optionalPositiveIntegerFlag(flags, "ttl-seconds")
    });
    printJson({ ok: true, prepared: publicPreparedCliExecution(prepared) });
}
async function dlCommand(parsed) {
    const config = await loadRunnerConfig();
    rejectUnsupportedRunnerFlags(parsed.flags, TOOL_COMMAND_FLAGS, "dl");
    // dl 与 ilands 同样只在 heartbeat run 里跑；没有 run 上下文就不再退到 BYOA user
    // mode（那条边缘路径已退役，见 tool-wrapper.ts runDlCommand）。
    const context = await resolveToolRunContext(config, parsed.flags);
    const result = await runDlCommand(config, {
        agentId: context.agentId,
        runId: context.runId,
        idempotencyKey: parsed.flags.get("idempotency-key"),
        ttlSeconds: optionalPositiveIntegerFlag(parsed.flags, "ttl-seconds"),
        argv: parsed.positionals
    });
    printJson({ ok: result.exitCode === 0, result });
    if (result.exitCode !== 0) {
        process.exitCode = result.exitCode;
    }
}
async function ilandsCommand(parsed) {
    const config = await loadRunnerConfig();
    rejectUnsupportedRunnerFlags(parsed.flags, ILANDS_COMMAND_FLAGS, "ilands");
    const context = await resolveToolRunContext(config, parsed.flags);
    const result = await runIlandsCommand(config, {
        agentId: context.agentId,
        runId: context.runId,
        idempotencyKey: parsed.flags.get("idempotency-key"),
        ttlSeconds: optionalPositiveIntegerFlag(parsed.flags, "ttl-seconds"),
        argv: parsed.positionals
    });
    if (result.exitCode === 0 && isEndHeartbeatInvocation(parsed)) {
        await clearActiveRunState(context.agentId);
    }
    printJson({ ok: result.exitCode === 0, result });
    if (result.exitCode !== 0) {
        process.exitCode = result.exitCode;
    }
}
async function daemonCommand(flags) {
    const hostShutdown = monitorWindowsHostShutdownRequest();
    try {
        const config = await loadRunnerConfig();
        const summary = await runDaemon({
            agentId: requireConfiguredAgentId(config, flags),
            harness: optionalHarness(flags.get("harness")),
            once: flags.get("once") === "true",
            liveBaseUrl: flags.get("live-base-url"),
            signal: hostShutdown?.signal
        });
        printJson({ ok: true, summary });
    }
    finally {
        await hostShutdown?.close();
    }
}
async function serviceCommand(flags) {
    const action = requireFlag(flags, "action");
    const human = humanOutputRequested(flags.get("output"));
    // Status/log presentation is not onboarding attestation. Rust supplies its
    // own executable path when dispatching this CLI, including isolated test roots.
    // Keep native-user attestation on install/activation, not read-only inspection.
    const executable = human ? process.env.ILANDS_RUNNER_HOST_EXECUTABLE?.trim() : undefined;
    if (human && (!executable || !windowsPath.isAbsolute(executable))) {
        throw new Error("Run this command through the native Windows ilands-runner.exe Host");
    }
    const printStatus = (status) => {
        if (human && executable) {
            process.stdout.write(`${renderWindowsServiceStatus(status, RUNNER_VERSION, executable)}\n`);
        }
        else
            printJson({ ok: true, status });
    };
    const config = await loadRunnerConfig();
    switch (action) {
        case "install": {
            const preserveDisabled = flags.get("preserve-disabled") === "true";
            const refreshed = preserveDisabled
                ? config
                : await refreshConfiguredHarnessBinding(config);
            printStatus(await installRunnerService(refreshed, {}, { preserveDisabled }));
            return;
        }
        case "status":
            printStatus(await getRunnerServiceStatus(config));
            return;
        case "restart": {
            const refreshed = await refreshConfiguredHarnessBinding(config);
            printStatus(await restartRunnerService(refreshed, {
                beforeWindowsRestart: requireWindowsRestartStillAuthorized,
            }));
            return;
        }
        case "logs": {
            const logs = await readRunnerServiceLogs({}, optionalPositiveIntegerFlag(flags, "lines"));
            if (human)
                process.stdout.write(`${renderWindowsServiceLogs(logs)}\n`);
            else
                printJson({ ok: true, logs });
            return;
        }
        case "uninstall":
            printStatus(await uninstallRunnerService(config));
            return;
        default:
            throw new Error("service action must be one of: install, status, restart, logs, uninstall");
    }
}
async function refreshConfiguredHarnessBinding(config) {
    const agentId = config.auth?.agentId;
    if (!agentId ||
        (config.auth?.status !== "active" && config.auth?.status !== "provisioning") ||
        !config.auth.onboardingCompletedAt) {
        return config;
    }
    const harnessValue = config.runtimeBinding?.agentId === agentId
        ? config.runtimeBinding.harness
        : config.localAgentSession?.agentId === agentId
            ? config.localAgentSession.harness
            : undefined;
    if (!harnessValue) {
        return config;
    }
    const prepared = await requireSelectedHarnessReady(harnessValue, config.runtimeBinding?.agentId === agentId
        ? config.runtimeBinding
        : undefined);
    const refreshed = upsertRuntimeBinding(config, {
        agentId,
        harness: harnessValue,
        harnessCommand: prepared.command,
        harnessVersion: prepared.version,
        harnessEnvironment: prepared.environment,
        runtimeSource: prepared.runtimeSource
    });
    await saveRunnerConfig(refreshed);
    return refreshed;
}
async function updateCommand(flags) {
    const action = requireFlag(flags, "action");
    switch (action) {
        case "status":
            printJson({ ok: true, update: await updateStatus() });
            return;
        case "check":
            printJson({ ok: true, update: await checkForUpdate() });
            return;
        case "apply": {
            await assertServiceIdleForUpdate();
            const update = await applyUpdate({ allowFailedVersionRetry: true });
            const service = update.activated ? await restartServiceAfterUpdate() : undefined;
            printJson({ ok: true, update, ...(service ? { service } : {}) });
            return;
        }
        case "enable":
            printJson({ ok: true, update: await setAutoUpdate(true) });
            return;
        case "disable":
            printJson({ ok: true, update: await setAutoUpdate(false) });
            return;
        case "rollback": {
            await assertServiceIdleForUpdate();
            const update = await rollbackPendingUpdate("manual rollback");
            const service = await restartServiceAfterUpdate();
            printJson({ ok: true, update, service });
            return;
        }
        default:
            throw new Error("update action must be one of: status, check, apply, enable, disable, rollback");
    }
}
async function assertServiceIdleForUpdate() {
    const config = await loadRunnerConfig();
    const status = await getRunnerServiceStatus(config);
    if (status.process === "running" && status.daemonState === "heartbeat_running") {
        throw new Error("Runner update is deferred until the active heartbeat finishes");
    }
}
async function restartServiceAfterUpdate() {
    const config = await loadRunnerConfig();
    const current = await getRunnerServiceStatus(config);
    if (!current.installed && !current.loaded) {
        return { restarted: false, status: current };
    }
    try {
        return {
            restarted: true,
            status: await restartRunnerService(config, {
                beforeWindowsRestart: requireWindowsRestartStillAuthorized,
            }),
        };
    }
    catch (error) {
        return {
            restarted: false,
            status: current,
            error: error instanceof Error ? error.message : String(error),
        };
    }
}
async function requireWindowsRestartStillAuthorized() {
    if (process.platform !== "win32")
        return;
    const latest = await loadRunnerConfig();
    if (latest.auth?.status !== "active" &&
        latest.auth?.status !== "provisioning") {
        throw new Error("Runner authorization changed while restarting; the background service remains disabled");
    }
}
async function healthCommand(flags) {
    const config = await loadRunnerConfig();
    const remote = flags.get("remote") === "true"
        ? await getRunnerEdgeHealth({ apiBaseUrl: config.apiBaseUrl })
        : undefined;
    const health = {
        configured: config.auth !== undefined,
        apiBaseUrl: config.apiBaseUrl,
        userId: config.auth?.userId,
        agentId: config.auth?.agentId,
        localAgentSession: config.localAgentSession,
        remote
    };
    printJson(health);
}
async function doctorCommand(flags) {
    const harnessRaw = flags.get("harness");
    const report = await buildDoctorReport({
        ...(harnessRaw
            ? { harness: requireHarness(harnessRaw) }
            : {})
    });
    printJson(report);
    if (!report.ok) {
        process.exitCode = 1;
    }
}
async function hostCommand(flags) {
    const action = flags.get("action") ?? "status";
    if (action !== "status") {
        throw new Error("host action must be: status");
    }
    const capability = await probeWindowsHost({
        requireNativeWindows: flags.get("require-native-windows") === "true",
        ...(flags.has("harness")
            ? { selectedHarness: requireHarness(flags.get("harness")) }
            : {}),
    });
    printJson(capability);
    if (!capability.ready)
        process.exitCode = 2;
}
async function requireSelectedHarnessReady(harness, binding) {
    await assertWindowsHostReady(harness);
    const preparedRuntime = binding ? undefined : await loadPreparedRuntime();
    const prepared = await prepareHarnessRuntime(harness, binding, {
        timeoutMs: DEFAULT_HARNESS_PREFLIGHT_TIMEOUT_MS,
        preparedRuntime,
    });
    if (!binding) {
        await persistPreparedHarnessRuntime(prepared);
    }
    if (!prepared.readiness.ok) {
        throw new Error(prepared.readiness.message);
    }
    return prepared;
}
async function persistPreparedHarnessRuntime(prepared) {
    await savePreparedRuntime({
        harness: prepared.harness,
        runtimeSource: prepared.runtimeSource,
        command: prepared.command,
        version: prepared.version,
        environment: prepared.environment,
    });
}
async function sessionCommand(flags) {
    const mode = flags.get("set") === "true" ? "set" : "get";
    const config = await loadRunnerConfig();
    if (mode === "get") {
        printJson({
            localAgentSession: config.localAgentSession ?? null
        });
        return;
    }
    const agentId = requireIdFlag(flags, "agent-id");
    const harness = requireHarness(flags.get("harness"));
    const sessionId = requireFlag(flags, "session-id");
    const nextConfig = upsertLocalAgentSession(config, {
        agentId,
        harness,
        sessionId
    });
    await saveAgentBinding(config, {
        agentId,
        harness,
        sessionId
    });
    await saveRunnerConfig(nextConfig);
    printJson({ ok: true, localAgentSession: nextConfig.localAgentSession });
}
function requireFlag(flags, name) {
    const value = flags.get(name)?.trim();
    if (!value) {
        throw new Error(`Missing required flag --${name}`);
    }
    return value;
}
const TOOL_COMMAND_FLAGS = new Set([
    "agent-id",
    "run-id",
    "idempotency-key",
    "ttl-seconds"
]);
const ILANDS_COMMAND_FLAGS = new Set(TOOL_COMMAND_FLAGS);
function rejectUnsupportedRunnerFlags(flags, allowed, command) {
    for (const key of flags.keys()) {
        if (!allowed.has(key)) {
            throw new Error(`Unsupported runner flag --${key} for ${command}; pass tool flags after --`);
        }
    }
}
function publicPreparedCliExecution(prepared) {
    return {
        expiresAt: prepared.expiresAt,
        context: prepared.context,
        envKeys: Object.keys(prepared.env).sort()
    };
}
function optionalPositiveIntegerFlag(flags, name) {
    const value = flags.get(name);
    return value === undefined ? undefined : parsePositiveInteger(value, `--${name}`);
}
function optionalIdFlag(flags, name) {
    const value = flags.get(name);
    return value === undefined ? undefined : parseIlandsId(value, `--${name}`);
}
function requireIdFlag(flags, name) {
    return parseIlandsId(requireFlag(flags, name), `--${name}`);
}
export async function resolveToolRunContext(config, flags, env = process.env) {
    const agentId = requireConfiguredAgentId(config, flags, env);
    const explicitRunId = optionalIdFlag(flags, "run-id") ?? optionalEnvId(env, "ILANDS_RUN_ID");
    if (explicitRunId !== undefined) {
        return { agentId, runId: explicitRunId };
    }
    const activeRun = await loadActiveRunState(agentId);
    if (!activeRun) {
        throw new Error("Missing --run-id and no active run state was found for this agent");
    }
    return { agentId, runId: activeRun.runId };
}
function optionalConfiguredAgentId(config, flags, env = process.env) {
    return (optionalIdFlag(flags, "agent-id") ??
        optionalEnvId(env, "ILANDS_AGENT_ID") ??
        config.auth?.agentId ??
        legacySessionAgentId(config) ??
        config.localAgentSession?.agentId);
}
function legacySessionAgentId(config) {
    const value = config.session;
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
        return undefined;
    }
    const agentId = value["agentId"];
    return typeof agentId === "string" ? parseIlandsId(agentId, "session.agentId") : undefined;
}
function requireConfiguredAgentId(config, flags, env = process.env) {
    const agentId = optionalConfiguredAgentId(config, flags, env);
    if (agentId === undefined) {
        throw new Error("Missing --agent-id and no configured agent binding was found");
    }
    return agentId;
}
function optionalEnvId(env, name) {
    const value = env[name];
    return value === undefined || value.trim().length === 0
        ? undefined
        : parseIlandsId(value, name);
}
function isEndHeartbeatInvocation(parsed) {
    const command = parsed.positionals[0]?.trim().replace(/_/g, "-");
    return command === "end-heartbeat";
}
function parsePositiveInteger(raw, label) {
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value <= 0) {
        throw new Error(`${label} must be a positive integer`);
    }
    return value;
}
function requireHarness(raw) {
    if (raw === "claude-code" ||
        raw === "codex" ||
        raw === "hermes" ||
        raw === "openclaw" ||
        raw === "pi") {
        return raw;
    }
    throw new Error("--harness must be one of: claude-code, codex, openclaw, hermes, pi");
}
function requirePluginTarget(raw) {
    if (raw === "claude-code" ||
        raw === "codex" ||
        raw === "openclaw" ||
        raw === "hermes" ||
        raw === "pi") {
        return raw;
    }
    throw new Error("--target must be one of: claude-code, codex, openclaw, hermes, pi");
}
function optionalHarness(raw) {
    return raw === undefined ? undefined : requireHarness(raw);
}
async function readStdin() {
    const chunks = [];
    for await (const chunk of process.stdin) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    }
    return Buffer.concat(chunks).toString("utf8");
}
function printJson(value) {
    process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}
function printVersion() {
    process.stdout.write(`${RUNNER_VERSION}\n`);
}
function printHelp() {
    process.stdout.write(`ilands-runner

Commands:
  handoff create --stdin --harness <claude-code|codex> --runtime-target native-windows-user [--api-base <url>]
  handoff claim [--api-base <url>] [--timeout-seconds <n>] [--output human|json]  # token is accepted only from the installer environment
  passport activate --stdin --harness <claude-code|codex|openclaw|hermes|pi> [--api-base <url>] [--timeout-seconds <n>]
  passport resume --activation-id <id> [--timeout-seconds <n>]
  bind activate --harness <claude-code|codex|openclaw|hermes|pi> [--api-base <url>] [--timeout-seconds <n>]
  init [--agent-id <id>] [--api-base <url>] [--device-label <name>] [--gateway <url>] [--no-browser]
  login [--gateway <url>] [--issuer <url>] [--client-id <id>] [--no-browser]
  logout
  whoami
  auth refresh
  auth reauthorize [--harness <claude-code|codex|openclaw|hermes|pi>] [--api-base <url>] [--timeout-seconds <n>]
  auth revoke
  harness prepare --harness <claude-code|codex|openclaw|hermes|pi>
  harness login --harness <claude-code|codex|openclaw|hermes|pi>
  host status [--require-native-windows] [--harness <kind>]
  plugin install --target <claude-code|codex|openclaw|hermes|pi>
  prepare [--agent-id <id>] --run-id <id> [--idempotency-key <key>] [--ttl-seconds <n>]
  dl [--agent-id <id>] [--run-id <id>] -- <dl args...>
  ilands [--agent-id <id>] [--run-id <id>] -- <ilands args...>
  daemon [--agent-id <id>] [--harness <claude-code|codex|openclaw|hermes|pi>] [--live-base-url <url>] [--once]
  service install [--preserve-disabled] [--output human|json]
  service status [--output human|json]
  service restart [--output human|json]
  service logs [--lines <n>] [--output human|json]
  service uninstall
  update status
  update check
  update apply
  update enable
  update disable
  update rollback
  health [--remote]
  doctor [--harness <claude-code|codex|openclaw|hermes|pi>]
  version
  session
  session --set --agent-id <id> --harness <claude-code|codex|openclaw|hermes|pi> --session-id <id>
`);
}
if (isCliEntrypoint()) {
    main().catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        process.stderr.write(`${message}\n`);
        process.exitCode = 1;
    });
}
function isCliEntrypoint() {
    const entry = process.argv[1];
    if (entry === undefined) {
        return false;
    }
    return isResolvedCliEntrypoint(entry, import.meta.url);
}
export function isResolvedCliEntrypoint(entry, moduleUrl) {
    try {
        return realpathSync(entry) === realpathSync(fileURLToPath(moduleUrl));
    }
    catch {
        return false;
    }
}
//# sourceMappingURL=cli.js.map