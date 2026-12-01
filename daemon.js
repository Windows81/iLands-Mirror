import { requireAccessToken } from "./api.js";
import { issueRunnerLiveTicket } from "./byoa/device-auth.js";
import { CredentialReauthRequiredError, loadFreshCredentials, RunnerDeviceAuthRefreshError } from "./byoa/resolve.js";
import { clearCredentials, syncAgentAccessCredentials } from "./byoa/store.js";
import { loadRunnerConfig, saveRunnerConfig } from "./config.js";
import { createDaemonStatusTracker, loadDaemonStatus } from "./daemon-status.js";
import { createDaemonRuntimeObserver } from "./daemon-runtime-observer.js";
import { checkBundledTool, startupCommandChecker, SERVICE_STARTUP_TIMEOUT_MS } from "./startup-preflight.js";
import { applyHarnessAuthEnvironment, checkCommandAvailable, checkHarnessAuthenticated, checkHarnessReady, DEFAULT_HARNESS_PREFLIGHT_TIMEOUT_MS, harnessLoginCommand } from "./harness/preflight.js";
import { runDirectPayload } from "./harness/run-once.js";
import { HARNESS_RUNTIME_CATALOG } from "./harness/catalog.js";
import { HARNESS_RUNTIME_ISSUE_DESCRIPTORS, classifyHarnessRuntimeFailure, runtimeIssueForPreflightAction, runtimeIssueMessage } from "./runtime-issues.js";
import { installAgentPlugin } from "./plugin.js";
import { disableRunnerServiceRestart } from "./service.js";
import { flushConfiguredRunnerDeviceEventOutbox } from "./runner-events.js";
import { applyUpdate, confirmPendingUpdateHealthy, loadUpdateSettings, loadUpdateState, preparePendingDaemonUpdate, pruneOldReleases, } from "./update.js";
const RECONNECT_INITIAL_DELAY_MS = 1_000;
const RECONNECT_MAX_DELAY_MS = 30_000;
// Terminal credential state: retry slowly (self-heals if the user re-logins)
// instead of hammering a hopeless refresh every 30s for hours.
const AUTH_REQUIRED_RETRY_DELAY_MS = 5 * 60 * 1000;
const PARK_KEEPALIVE_INTERVAL_MS = 60 * 60 * 1000;
const UPDATE_INITIAL_DELAY_MS = 5 * 60 * 1000;
const UPDATE_INTERVAL_MS = 60 * 60 * 1000;
const UPDATE_BUSY_RETRY_MS = 60 * 1000;
const UPDATE_HEALTH_TIMEOUT_MS = SERVICE_STARTUP_TIMEOUT_MS;
const STEER_TIMEOUT_MS = 15_000;
const WEBSOCKET_OPEN = 1;
export async function runDaemon(input) {
    const config = await loadRunnerConfig();
    const summary = {
        agentId: input.agentId,
        polls: 0,
        runsHandled: 0
    };
    const updateController = input.updateController ?? defaultUpdateController();
    const updateStart = input.once
        ? { action: "none" }
        : await updateController.prepareStart();
    if (updateStart.action === "rolled_back") {
        daemonLog("update_rolled_back", {
            agent_id: input.agentId,
            from_version: updateStart.state?.toVersion ?? "unknown",
            to_version: updateStart.state?.fromVersion ?? "unknown",
            message: updateStart.state?.error ?? "updated daemon did not become healthy"
        });
        return summary;
    }
    let updateHealthDeadline = updateStart.action === "starting"
        ? Date.now() + (input.updateHealthTimeoutMs ?? UPDATE_HEALTH_TIMEOUT_MS)
        : undefined;
    const configuredHarness = resolveDaemonHarness(config, input.agentId, input.harness);
    if (!configuredHarness) {
        return summary;
    }
    const previousStatus = await loadDaemonStatus(input.agentId).catch((error) => {
        daemonLog("status_read_failed", {
            agent_id: input.agentId,
            message: error instanceof Error ? error.message : String(error)
        });
        return undefined;
    });
    const status = createDaemonStatusTracker({
        agentId: input.agentId,
        harness: configuredHarness,
        previousStatus,
        onTransition: createDaemonRuntimeObserver({
            agentId: input.agentId,
            harness: configuredHarness,
            log: daemonLog
        })
    });
    await flushConfiguredRunnerDeviceEventOutbox().then((result) => {
        if (result.receipts.length > 0 || result.quarantined.length > 0) {
            daemonLog("runner_device_event_outbox_flushed", {
                agent_id: input.agentId,
                event_count: result.receipts.length,
                quarantined_count: result.quarantined.length
            });
        }
    }).catch((error) => {
        daemonLog("runner_device_event_outbox_flush_failed", {
            agent_id: input.agentId,
            message: error instanceof Error ? error.message : String(error)
        });
    });
    await status.update({ state: "starting" });
    let preflight = await preflightDaemon(config, input.agentId, input.harness);
    while (!preflight.harness) {
        const message = preflight.error ?? "Runner daemon preflight failed";
        await status.update({
            state: preflight.harnessIssue ?? "failed",
            lastError: message
        });
        daemonLog("preflight_failed", {
            agent_id: input.agentId,
            message
        });
        if (input.once || updateHealthDeadline !== undefined) {
            return summary;
        }
        if (preflight.harnessIssue === undefined ||
            !HARNESS_RUNTIME_ISSUE_DESCRIPTORS[preflight.harnessIssue].autoRetry) {
            if (preflight.harnessIssue === "harness_auth_required") {
                const retryDelayMs = input.harnessAuthRetryDelayMs ?? AUTH_REQUIRED_RETRY_DELAY_MS;
                daemonLog("harness_auth_retry_scheduled", {
                    agent_id: input.agentId,
                    delay_ms: retryDelayMs
                });
                if (!(await delay(retryDelayMs, input.signal)))
                    return summary;
                preflight = await preflightDaemon(config, input.agentId, input.harness);
                continue;
            }
            daemonLog("preflight_parked", {
                agent_id: input.agentId,
                state: preflight.harnessIssue ?? "failed"
            });
            await parkUntilStopped(input.signal);
            return summary;
        }
        // Retryable preflight failures exit to the native service supervisor,
        // which already owns bounded restart/backoff behavior on every platform.
        return summary;
    }
    const harness = preflight.harness;
    const WebSocketImpl = globalThis.WebSocket;
    if (!WebSocketImpl) {
        await status.update({
            state: "failed",
            lastError: "This Node.js runtime does not provide WebSocket"
        });
        throw new Error("This Node.js runtime does not provide WebSocket. Use Node.js 22+ for live daemon mode.");
    }
    try {
        const liveBaseUrl = input.liveBaseUrl ?? process.env.ILANDS_RUNNER_LIVE_BASE_URL ?? config.apiBaseUrl;
        const reconnectInitialDelayMs = input.reconnectInitialDelayMs ?? RECONNECT_INITIAL_DELAY_MS;
        const reconnectMaxDelayMs = input.reconnectMaxDelayMs ?? RECONNECT_MAX_DELAY_MS;
        let reconnectDelayMs = reconnectInitialDelayMs;
        while (true) {
            if (input.signal?.aborted)
                return summary;
            if (updateHealthDeadline !== undefined && Date.now() >= updateHealthDeadline) {
                daemonLog("update_health_timeout", {
                    agent_id: input.agentId,
                    timeout_ms: input.updateHealthTimeoutMs ?? UPDATE_HEALTH_TIMEOUT_MS
                });
                return summary;
            }
            let credential;
            try {
                credential = await liveConnectionCredential(config);
            }
            catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                summary.lastError = message;
                if (isTerminalCredentialError(error)) {
                    daemonLog("authorization_failed", {
                        agent_id: input.agentId,
                        message
                    });
                    await markLocalAuthorizationRevoked(config, status, message);
                    return summary;
                }
                const refreshReason = reauthorizationReasonForRefreshError(error);
                if (refreshReason) {
                    await status.update({
                        state: "auth_required",
                        runnerAuthReason: refreshReason,
                        lastError: message
                    });
                    daemonLog("auth_required", {
                        agent_id: input.agentId,
                        delay_ms: AUTH_REQUIRED_RETRY_DELAY_MS,
                        message
                    });
                    if (input.once)
                        throw error;
                    if (!(await delay(AUTH_REQUIRED_RETRY_DELAY_MS, input.signal))) {
                        return summary;
                    }
                    reconnectDelayMs = reconnectInitialDelayMs;
                    continue;
                }
                if (error instanceof CredentialReauthRequiredError) {
                    await status.update({
                        state: "auth_required",
                        runnerAuthReason: error.reason,
                        lastError: message
                    });
                    daemonLog("auth_required", {
                        agent_id: input.agentId,
                        delay_ms: AUTH_REQUIRED_RETRY_DELAY_MS,
                        message
                    });
                    if (input.once)
                        throw error;
                    if (!(await delay(AUTH_REQUIRED_RETRY_DELAY_MS, input.signal))) {
                        return summary;
                    }
                    reconnectDelayMs = reconnectInitialDelayMs;
                    continue;
                }
                if (input.once)
                    throw error;
                await status.update({
                    state: "disconnected",
                    lastError: message
                });
                daemonLog("credential_retry_scheduled", {
                    agent_id: input.agentId,
                    delay_ms: reconnectDelayMs,
                    message
                });
                if (!(await delay(reconnectDelayMs, input.signal)))
                    return summary;
                reconnectDelayMs = Math.min(reconnectMaxDelayMs, reconnectDelayMs * 2);
                continue;
            }
            const url = liveRunnerUrl(liveBaseUrl, input.agentId, credential);
            const connection = await runLiveConnection({
                url,
                WebSocketImpl,
                agentId: input.agentId,
                harness,
                harnessCommand: preflight.harnessCommand,
                harnessEnvironment: preflight.harnessEnvironment,
                once: input.once === true,
                summary,
                status,
                updateInitialDelayMs: input.updateInitialDelayMs ?? UPDATE_INITIAL_DELAY_MS,
                updateIntervalMs: input.updateIntervalMs ?? UPDATE_INTERVAL_MS,
                signal: input.signal,
                runAutoUpdate: (canActivate) => updateController.checkAndApply(canActivate),
                onConnected: async () => {
                    const latestConfig = await loadRunnerConfig();
                    if (latestConfig.auth?.status === "provisioning" &&
                        latestConfig.auth.agentId === input.agentId) {
                        await saveRunnerConfig({
                            ...latestConfig,
                            auth: {
                                ...latestConfig.auth,
                                status: "active"
                            }
                        });
                    }
                    const confirmed = await updateController.confirmHealthy(harness);
                    if (confirmed) {
                        daemonLog("update_confirmed", {
                            agent_id: input.agentId,
                            harness
                        });
                    }
                    updateHealthDeadline = undefined;
                }
            });
            if (input.once) {
                if (connection.error) {
                    throw new Error(connection.error);
                }
                return summary;
            }
            if (input.signal?.aborted)
                return summary;
            if (connection.updateActivated) {
                summary.updateActivated = true;
                return summary;
            }
            if (connection.terminal) {
                await markLocalAuthorizationRevoked(config, status, summary.lastError ?? "Runner authorization was revoked");
                return summary;
            }
            if (connection.error) {
                summary.lastError = connection.error;
            }
            reconnectDelayMs = connection.opened
                ? reconnectInitialDelayMs
                : Math.min(reconnectMaxDelayMs, reconnectDelayMs * 2);
            daemonLog("reconnect_scheduled", {
                agent_id: input.agentId,
                delay_ms: reconnectDelayMs
            });
            if (!(await delay(reconnectDelayMs, input.signal)))
                return summary;
        }
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await status.update({
            state: "failed",
            lastError: message
        });
        throw error;
    }
}
function runLiveConnection(input) {
    const socket = new input.WebSocketImpl(input.url);
    const activeEpochs = new Map();
    const activeRunAborts = new Map();
    const activeMessageTasks = new Set();
    let opened = false;
    let settled = false;
    let idleResolved = false;
    let activeHeartbeats = 0;
    let activationReserved = false;
    let resolveSocketClosed;
    const socketClosed = new Promise((resolve) => {
        resolveSocketClosed = resolve;
    });
    let updateTimer;
    let activeRunShutdown;
    const stopActiveRuns = () => {
        if (activeRunShutdown)
            return activeRunShutdown;
        activeRunShutdown = (async () => {
            for (const controller of activeRunAborts.values())
                controller.abort();
            await Promise.allSettled([...activeMessageTasks]);
        })();
        return activeRunShutdown;
    };
    return new Promise((resolve) => {
        let abortListener;
        const settle = (error, updateActivated = false, terminal = false) => {
            if (settled)
                return;
            settled = true;
            if (updateTimer)
                clearTimeout(updateTimer);
            if (abortListener)
                input.signal?.removeEventListener("abort", abortListener);
            resolve({
                opened,
                ...(error ? { error } : {}),
                ...(updateActivated ? { updateActivated: true } : {}),
                ...(terminal ? { terminal: true } : {})
            });
        };
        abortListener = () => {
            if (settled)
                return;
            void stopActiveRuns().finally(() => {
                try {
                    socket.close(1000, "runner-host-shutdown");
                }
                catch {
                    // The Host owns the bounded force-kill fallback if a connecting
                    // WebSocket implementation refuses a graceful close.
                }
                settle();
            });
        };
        input.signal?.addEventListener("abort", abortListener, { once: true });
        if (input.signal?.aborted)
            queueMicrotask(abortListener);
        const scheduleUpdate = (delayMs) => {
            if (input.once || settled)
                return;
            if (updateTimer)
                clearTimeout(updateTimer);
            updateTimer = setTimeout(() => {
                void runUpdateCheck();
            }, delayMs);
        };
        const runUpdateCheck = async () => {
            if (settled)
                return;
            if (activeHeartbeats > 0) {
                daemonLog("update_deferred", {
                    agent_id: input.agentId,
                    reason: "heartbeat_running"
                });
                scheduleUpdate(UPDATE_BUSY_RETRY_MS);
                return;
            }
            try {
                const result = await input.runAutoUpdate(() => {
                    if (activeHeartbeats > 0 || settled || activationReserved)
                        return false;
                    activationReserved = true;
                    socket.close(1000, "runner-update");
                    return true;
                });
                if (result?.activated) {
                    await socketClosed;
                    daemonLog("update_activated", {
                        agent_id: input.agentId,
                        from_version: result.currentVersion,
                        to_version: result.latestVersion
                    });
                    settle(undefined, true);
                    return;
                }
                if (activationReserved) {
                    settle("Runner update reserved activation but did not activate");
                    return;
                }
                scheduleUpdate(result?.available && !result.blockedReason
                    ? UPDATE_BUSY_RETRY_MS
                    : input.updateIntervalMs);
            }
            catch (error) {
                daemonLog("update_check_failed", {
                    agent_id: input.agentId,
                    message: error instanceof Error ? error.message : String(error)
                });
                if (activationReserved) {
                    settle(error instanceof Error ? error.message : String(error));
                    return;
                }
                scheduleUpdate(input.updateIntervalMs);
            }
        };
        socket.addEventListener("open", () => {
            opened = true;
            input.summary.polls += 1;
            daemonLog("connected", {
                agent_id: input.agentId,
                harness: input.harness
            });
            recordStatus(input.status.update({
                state: "connected",
                connectedAt: new Date().toISOString(),
                lastError: undefined
            }));
            void input.onConnected().catch((error) => {
                daemonLog("connected_handler_failed", {
                    agent_id: input.agentId,
                    message: error instanceof Error ? error.message : String(error)
                });
            });
            scheduleUpdate(input.updateInitialDelayMs);
        });
        socket.addEventListener("message", (event) => {
            if (activationReserved)
                return;
            activeHeartbeats += 1;
            let task;
            task = handleLiveMessage({
                event,
                socket,
                agentId: input.agentId,
                harness: input.harness,
                harnessCommand: input.harnessCommand,
                harnessEnvironment: input.harnessEnvironment,
                summary: input.summary,
                status: input.status,
                activeEpochs,
                activeRunAborts
            }).then((handled) => {
                if (input.once && !handled && !idleResolved) {
                    idleResolved = true;
                    socket.close(1000, "once-ready");
                    settle();
                }
            }).catch((error) => {
                input.summary.lastError = error instanceof Error ? error.message : String(error);
                if (input.once) {
                    settle(input.summary.lastError);
                    socket.close();
                }
            }).finally(() => {
                activeHeartbeats = Math.max(0, activeHeartbeats - 1);
                activeMessageTasks.delete(task);
            });
            activeMessageTasks.add(task);
        });
        socket.addEventListener("error", () => {
            daemonLog("connection_error", { agent_id: input.agentId });
            recordStatus(input.status.update({
                state: "disconnected",
                lastError: "local runner websocket failed"
            }));
            void stopActiveRuns().finally(() => {
                settle("local runner websocket failed");
                socket.close();
            });
        }, { once: true });
        socket.addEventListener("close", (event) => {
            resolveSocketClosed?.();
            daemonLog("disconnected", {
                agent_id: input.agentId,
                code: event.code ?? 0,
                reason: event.reason ?? ""
            });
            recordStatus(input.status.update({
                state: "disconnected",
                ...(event.reason ? { lastError: event.reason } : {})
            }));
            if (activationReserved)
                return;
            if (event.code === 4001 || event.code === 4003) {
                const reason = event.code === 4003
                    ? "Runner authorization was revoked"
                    : "Runner authorization was replaced by another device";
                input.summary.lastError = reason;
                recordStatus(input.status.update({
                    state: "failed",
                    lastError: reason
                }));
                void stopActiveRuns().finally(() => settle(reason, false, true));
                return;
            }
            void stopActiveRuns().finally(() => settle());
        }, { once: true });
    });
}
function isTerminalCredentialError(error) {
    return (error instanceof RunnerDeviceAuthRefreshError &&
        error.status === 401 &&
        (error.code === "REFRESH_REUSE_DETECTED" ||
            error.code === "AUTHORIZATION_REVOKED"));
}
function reauthorizationReasonForRefreshError(error) {
    if (!(error instanceof RunnerDeviceAuthRefreshError))
        return undefined;
    if (error.code === "REFRESH_TOKEN_EXPIRED")
        return "refresh_token_expired";
    if (error.code === "REFRESH_STATE_DIVERGED")
        return "refresh_state_diverged";
    if (error.code === "SIGNED_REFRESH_PROOF_REQUIRED") {
        return "signed_refresh_proof_required";
    }
    if (error.code === "INVALID_DEVICE_PROOF")
        return "device_proof_rejected";
    return error.status === 401 ? "refresh_rejected" : undefined;
}
async function markLocalAuthorizationRevoked(config, status, message) {
    const cleanupErrors = [];
    try {
        await disableRunnerServiceRestart();
    }
    catch (error) {
        cleanupErrors.push(error);
    }
    try {
        clearCredentials();
    }
    catch (error) {
        cleanupErrors.push(error);
    }
    const latestConfig = await loadRunnerConfig();
    const auth = latestConfig.auth ?? config.auth;
    if (auth) {
        await saveRunnerConfig({
            ...latestConfig,
            auth: {
                ...auth,
                status: "revoked"
            }
        });
    }
    await status.update({
        state: "failed",
        lastError: message
    });
    if (cleanupErrors.length > 0) {
        const cleanupError = cleanupErrors[0];
        daemonLog("authorization_cleanup_failed", {
            agent_id: auth?.agentId ?? config.auth?.agentId ?? "unknown",
            message: cleanupError instanceof Error ? cleanupError.message : String(cleanupError)
        });
        throw cleanupError instanceof Error
            ? cleanupError
            : new Error(String(cleanupError));
    }
}
function defaultUpdateController() {
    return {
        prepareStart: () => preparePendingDaemonUpdate(),
        confirmHealthy: async (harness) => {
            const before = await loadUpdateState();
            const after = await confirmPendingUpdateHealthy();
            if (before?.status !== "pending" || after?.status !== "healthy")
                return false;
            try {
                const config = await loadRunnerConfig();
                const pluginEnv = {
                    ...applyHarnessAuthEnvironment(config.runtimeBinding?.harnessEnvironment),
                };
                if (config.runtimeBinding?.harness === "codex" &&
                    config.runtimeBinding.harnessCommand) {
                    pluginEnv.ILANDS_RUNNER_CODEX_BIN =
                        config.runtimeBinding.harnessCommand;
                }
                await installAgentPlugin({ target: harness }, { env: pluginEnv });
            }
            catch (error) {
                daemonLog("plugin_refresh_failed", {
                    harness,
                    message: error instanceof Error ? error.message : String(error)
                });
            }
            try {
                await pruneOldReleases();
            }
            catch (error) {
                daemonLog("release_cleanup_failed", {
                    message: error instanceof Error ? error.message : String(error)
                });
            }
            return true;
        },
        checkAndApply: async (canActivate) => {
            const settings = await loadUpdateSettings();
            return settings.autoUpdate ? applyUpdate({ canActivate }) : undefined;
        }
    };
}
function delay(ms, signal) {
    if (signal?.aborted)
        return Promise.resolve(false);
    return new Promise((resolve) => {
        const timer = setTimeout(() => {
            signal?.removeEventListener("abort", stop);
            resolve(true);
        }, ms);
        const stop = () => {
            clearTimeout(timer);
            signal?.removeEventListener("abort", stop);
            resolve(false);
        };
        signal?.addEventListener("abort", stop, { once: true });
    });
}
function parkUntilStopped(signal) {
    if (signal?.aborted)
        return Promise.resolve();
    return new Promise((resolve) => {
        // A pending Promise alone does not keep Node alive. The timer keeps the
        // daemon process present so launchd/systemd/the Windows supervisor do not
        // relaunch it while a human-action-only preflight state is unresolved.
        const keepAlive = setInterval(() => undefined, PARK_KEEPALIVE_INTERVAL_MS);
        if (!signal)
            return;
        const stop = () => {
            clearInterval(keepAlive);
            signal.removeEventListener("abort", stop);
            resolve();
        };
        signal.addEventListener("abort", stop, { once: true });
    });
}
async function handleLiveMessage(input) {
    if (typeof input.event.data !== "string")
        return false;
    const parsed = parseLiveMessage(input.event.data, input.agentId);
    if (!parsed)
        return false;
    if (parsed.type === "heartbeat.steer") {
        const controller = input.activeEpochs.get(parsed.runId);
        const result = controller
            ? await deliverEpochSteer(controller, parsed.text)
            : { delivered: false, message: "local heartbeat epoch is not active" };
        sendLiveMessage(input.socket, {
            type: "heartbeat.steer.result",
            requestId: parsed.requestId,
            runId: parsed.runId,
            delivered: result.delivered,
            message: result.message
        });
        daemonLog("heartbeat_steer", {
            agent_id: input.agentId,
            run_id: parsed.runId,
            delivered: result.delivered ? 1 : 0,
            message: result.message ?? ""
        });
        return true;
    }
    const existing = input.activeRunAborts.get(parsed.runId);
    if (existing) {
        sendLiveMessage(input.socket, {
            type: "heartbeat.accepted",
            runId: parsed.runId,
            message: "heartbeat run is already active"
        });
        if (input.activeEpochs.has(parsed.runId)) {
            sendLiveMessage(input.socket, {
                type: "heartbeat.presented",
                runId: parsed.runId,
                presentedParentDmIds: parsed.presentedParentDmIds
            });
        }
        return true;
    }
    if (input.activeRunAborts.size > 0) {
        sendLiveMessage(input.socket, {
            type: "heartbeat.failed",
            runId: parsed.runId,
            message: "another heartbeat run is still active"
        });
        return true;
    }
    const abortController = new AbortController();
    input.activeRunAborts.set(parsed.runId, abortController);
    const startedAt = Date.now();
    if (!sendLiveMessage(input.socket, {
        type: "heartbeat.accepted",
        runId: parsed.runId
    })) {
        input.activeRunAborts.delete(parsed.runId);
        return false;
    }
    daemonLog("heartbeat_started", {
        agent_id: input.agentId,
        run_id: parsed.runId,
        harness: input.harness
    });
    await input.status.update({
        state: "heartbeat_running",
        lastHeartbeatAt: new Date().toISOString(),
        lastRunId: parsed.runId,
        lastError: undefined
    });
    try {
        const harnessAuth = await checkHarnessAuthenticated(input.harness, DEFAULT_HARNESS_PREFLIGHT_TIMEOUT_MS, checkCommandAvailable, {
            pinnedCommand: input.harnessCommand,
            env: applyHarnessAuthEnvironment(input.harnessEnvironment)
        });
        if (!harnessAuth.ok) {
            const harnessIssue = runtimeIssueForPreflightAction(harnessAuth.action) ??
                "harness_auth_required";
            const message = harnessAuth.message;
            input.summary.lastRunId = parsed.runId;
            input.summary.lastError = message;
            sendLiveMessage(input.socket, {
                type: "heartbeat.failed",
                runId: parsed.runId,
                message
            });
            daemonLog(harnessIssue, {
                agent_id: input.agentId,
                run_id: parsed.runId,
                harness: input.harness,
                message
            });
            await input.status.update({
                state: harnessIssue,
                lastRunId: parsed.runId,
                lastRunStatus: "failed",
                lastError: message
            });
            return true;
        }
        try {
            const credentials = await loadFreshCredentials();
            if (credentials) {
                syncAgentAccessCredentials(credentials);
            }
        }
        catch (error) {
            if (error instanceof CredentialReauthRequiredError) {
                // Terminal credential state discovered mid-connection (the socket was
                // established with a still-valid ticket). Fail the run fast with the
                // precise remedy and surface auth_required instead of letting the
                // generic catch below repaint the status as "connected".
                input.summary.lastRunId = parsed.runId;
                input.summary.lastError = error.message;
                sendLiveMessage(input.socket, {
                    type: "heartbeat.failed",
                    runId: parsed.runId,
                    message: error.message
                });
                daemonLog("auth_required", {
                    agent_id: input.agentId,
                    run_id: parsed.runId,
                    message: error.message
                });
                await input.status.update({
                    state: "auth_required",
                    runnerAuthReason: error.reason,
                    lastRunId: parsed.runId,
                    lastRunStatus: "failed",
                    lastError: error.message
                });
                return true;
            }
            throw error;
        }
        const result = await runDirectPayload({
            agentId: input.agentId,
            runId: parsed.runId,
            harness: input.harness,
            payload: parsed.payload,
            signal: abortController.signal,
            onEpochReady: (controller) => {
                if (abortController.signal.aborted)
                    return;
                input.activeEpochs.set(parsed.runId, controller);
                if (!sendLiveMessage(input.socket, {
                    type: "heartbeat.presented",
                    runId: parsed.runId,
                    presentedParentDmIds: parsed.presentedParentDmIds
                })) {
                    abortController.abort();
                    return;
                }
                daemonLog("heartbeat_presented", {
                    agent_id: input.agentId,
                    run_id: parsed.runId,
                    presented_dm_count: parsed.presentedParentDmIds.length
                });
            }
        });
        input.summary.runsHandled += 1;
        input.summary.lastRunId = parsed.runId;
        const rawHarnessError = [
            result.harnessResult.stderr,
            result.harnessResult.stdout
        ].filter(Boolean).join("\n");
        const harnessIssue = await confirmHarnessRuntimeIssue(result.status === "failed"
            ? classifyHarnessRuntimeFailure(rawHarnessError)
            : undefined, input);
        input.summary.lastError =
            result.status === "failed"
                ? harnessIssue
                    ? harnessIssueMessage(harnessIssue, input.harness)
                    : "Heartbeat execution failed; inspect local Runner logs"
                : undefined;
        sendLiveMessage(input.socket, {
            type: result.status === "failed"
                ? "heartbeat.failed"
                : result.harnessResult.endedByHeartbeatTool
                    ? "heartbeat.end_signalled"
                    : "heartbeat.done",
            runId: parsed.runId,
            message: input.summary.lastError
        });
        daemonLog("heartbeat_finished", {
            agent_id: input.agentId,
            run_id: parsed.runId,
            harness: input.harness,
            status: result.status,
            ended_by_heartbeat_tool: result.harnessResult.endedByHeartbeatTool ? 1 : 0,
            duration_ms: Date.now() - startedAt,
            ...(result.status === "failed" && !harnessIssue && rawHarnessError
                ? { message: rawHarnessError.slice(0, 4096) }
                : {})
        });
        await input.status.update({
            state: harnessIssue ?? "connected",
            lastRunId: parsed.runId,
            lastRunStatus: result.status,
            lastError: input.summary.lastError
        });
    }
    catch (error) {
        input.summary.lastRunId = parsed.runId;
        const rawError = error instanceof Error ? error.message : String(error);
        const harnessIssue = await confirmHarnessRuntimeIssue(classifyHarnessRuntimeFailure(rawError), input);
        input.summary.lastError = harnessIssue
            ? harnessIssueMessage(harnessIssue, input.harness)
            : "Heartbeat execution failed; inspect local Runner logs";
        sendLiveMessage(input.socket, {
            type: "heartbeat.failed",
            runId: parsed.runId,
            message: input.summary.lastError
        });
        daemonLog("heartbeat_finished", {
            agent_id: input.agentId,
            run_id: parsed.runId,
            harness: input.harness,
            status: "failed",
            message: rawError,
            duration_ms: Date.now() - startedAt
        });
        await input.status.update({
            state: harnessIssue ?? "connected",
            lastRunId: parsed.runId,
            lastRunStatus: "failed",
            lastError: input.summary.lastError
        });
    }
    finally {
        input.activeEpochs.delete(parsed.runId);
        if (input.activeRunAborts.get(parsed.runId) === abortController) {
            input.activeRunAborts.delete(parsed.runId);
        }
    }
    return true;
}
export async function deliverEpochSteer(controller, text, timeoutMs = STEER_TIMEOUT_MS) {
    let timer;
    const timeout = new Promise((resolve) => {
        timer = setTimeout(() => {
            resolve({
                delivered: false,
                message: `local heartbeat steer timed out after ${timeoutMs}ms`
            });
        }, timeoutMs);
    });
    try {
        return await Promise.race([
            controller.steer(text).catch((error) => ({
                delivered: false,
                message: error instanceof Error ? error.message : String(error)
            })),
            timeout
        ]);
    }
    finally {
        if (timer)
            clearTimeout(timer);
    }
}
function recordStatus(update) {
    void update.catch((error) => {
        daemonLog("status_write_failed", {
            message: error instanceof Error ? error.message : String(error)
        });
    });
}
function daemonLog(event, fields) {
    console.error(JSON.stringify({
        timestamp: new Date().toISOString(),
        component: "ilands-runner-daemon",
        event,
        ...fields
    }));
}
function parseLiveMessage(raw, expectedAgentId) {
    let parsed;
    try {
        parsed = JSON.parse(raw);
    }
    catch {
        return null;
    }
    if (typeof parsed !== "object" || parsed === null)
        return null;
    const message = parsed;
    const type = message["type"];
    const runId = message["runId"];
    const agentId = message["agentId"];
    if (typeof runId !== "string" || typeof agentId !== "string")
        return null;
    if (!/^\d+$/.test(runId) || !/^\d+$/.test(agentId))
        return null;
    if (agentId !== expectedAgentId)
        return null;
    if (type === "heartbeat.steer") {
        const requestId = message["requestId"];
        const text = message["text"];
        if (typeof requestId !== "string" || typeof text !== "string" || !text.trim()) {
            return null;
        }
        return { type, requestId, runId, text };
    }
    if (type !== "heartbeat.run")
        return null;
    const presentedParentDmIds = Array.isArray(message["presentedParentDmIds"])
        ? message["presentedParentDmIds"].filter((item) => typeof item === "string")
        : [];
    const payload = {
        runId,
        agentId,
        runType: stringValue(message["runType"]),
        triggerEvent: stringValue(message["triggerEvent"]),
        systemPrompt: stringValue(message["systemPrompt"]),
        prompt: stringValue(message["prompt"]),
        runtimeContext: stringValue(message["runtimeContext"]),
        runtimeEvents: stringValue(message["runtimeEvents"]),
        model: typeof message["model"] === "string" ? message["model"] : null,
        claimedInboxIds: Array.isArray(message["claimedInboxIds"])
            ? message["claimedInboxIds"].filter((item) => typeof item === "string")
            : [],
        presentedParentDmIds,
        createdAt: stringValue(message["createdAt"])
    };
    return { type: "heartbeat.run", runId, presentedParentDmIds, payload };
}
function sendLiveMessage(socket, value) {
    if (socket.readyState !== WEBSOCKET_OPEN)
        return false;
    try {
        socket.send(JSON.stringify(value));
        return true;
    }
    catch {
        return false;
    }
}
function stringValue(value) {
    return typeof value === "string" ? value : "";
}
async function liveConnectionCredential(config) {
    const credentials = await loadFreshCredentials();
    if (credentials?.authMode === "device") {
        const live = await issueRunnerLiveTicket({
            credentials,
            gatewayUrl: config.apiBaseUrl
        });
        return { key: "ticket", value: live.ticket };
    }
    try {
        return { key: "token", value: await requireAccessToken(config) };
    }
    catch (error) {
        if (credentials === null) {
            throw new CredentialReauthRequiredError("credentials_missing_or_inaccessible", config.auth?.agentId
                ? "iLands Runner authorization credentials are missing or inaccessible; run `ilands-runner auth reauthorize --harness <selected-harness>` to re-authorize this Agent"
                : "iLands Runner authorization is missing; create a Passport activation or bind an existing iLands Agent");
        }
        throw error;
    }
}
function liveRunnerUrl(apiBaseUrl, agentId, credential) {
    const url = new URL(`/agent/${agentId}/runner-live`, apiBaseUrl.replace(/\/+$/, ""));
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set(credential.key, credential.value);
    return url.toString();
}
async function preflightDaemon(config, agentId, harnessInput) {
    const runtimeBinding = config.runtimeBinding?.agentId === agentId
        ? config.runtimeBinding
        : undefined;
    const localAgentSession = config.localAgentSession?.agentId === agentId
        ? config.localAgentSession
        : undefined;
    const configuredHarness = runtimeBinding?.harness ?? localAgentSession?.harness;
    if (harnessInput !== undefined &&
        configuredHarness !== undefined &&
        harnessInput !== configuredHarness) {
        return {
            error: `Requested harness ${harnessInput} does not match the configured ${configuredHarness} runtime`
        };
    }
    const harness = resolveDaemonHarness(config, agentId, harnessInput);
    if (!harness) {
        return { error: "No supported Harness runtime is configured" };
    }
    const commandChecker = startupCommandChecker();
    const preflight = await checkHarnessReady(harness, DEFAULT_HARNESS_PREFLIGHT_TIMEOUT_MS, commandChecker, {
        pinnedCommand: runtimeBinding?.harnessCommand,
        runtimeSource: runtimeBinding?.runtimeSource,
        env: applyHarnessAuthEnvironment(runtimeBinding?.harnessEnvironment)
    });
    if (!preflight.ok) {
        const harnessIssue = runtimeBinding?.runtimeSource === "managed" &&
            preflight.action === "update_or_repair"
            ? "harness_integrity_error"
            : runtimeIssueForPreflightAction(preflight.action);
        return {
            error: preflight.message,
            ...(harnessIssue
                ? { harnessIssue }
                : {})
        };
    }
    const onProbe = (probe) => {
        daemonLog("tool_preflight", { ...probe });
    };
    const [dlPreflight, ilandsPreflight] = await Promise.all([
        checkBundledTool("dl", commandChecker, undefined, { onProbe }),
        checkBundledTool("ilands", commandChecker, undefined, { onProbe })
    ]);
    if (!dlPreflight.ok) {
        return { error: dlPreflight.message };
    }
    if (!ilandsPreflight.ok) {
        return { error: ilandsPreflight.message };
    }
    return {
        harness,
        harnessCommand: preflight.command,
        harnessEnvironment: runtimeBinding?.harnessEnvironment
    };
}
function resolveDaemonHarness(config, agentId, requested) {
    const localAgentSession = config.localAgentSession?.agentId === agentId ? config.localAgentSession : undefined;
    const runtimeBinding = config.runtimeBinding?.agentId === agentId ? config.runtimeBinding : undefined;
    const harness = runtimeBinding?.harness ?? localAgentSession?.harness ?? requested;
    return harness;
}
function harnessIssueMessage(issue, harness) {
    if (issue === "harness_auth_required") {
        return `${HARNESS_RUNTIME_CATALOG[harness].displayName} authentication is no longer usable; run \`${harnessLoginCommand(harness)}\` in an interactive terminal, then verify with \`ilands-runner doctor --harness ${harness}\``;
    }
    return runtimeIssueMessage(issue);
}
async function confirmHarnessRuntimeIssue(issue, input) {
    if (issue !== "harness_auth_required" &&
        issue !== "harness_configuration_required") {
        return issue;
    }
    // Authentication-looking text may come from an Agent tool or remote site.
    // Re-project it only when the selected top-level Harness's own status probe
    // independently confirms an actionable Harness issue. The probe is
    // authoritative about whether that issue is login or configuration.
    const auth = await checkHarnessAuthenticated(input.harness, DEFAULT_HARNESS_PREFLIGHT_TIMEOUT_MS, checkCommandAvailable, {
        pinnedCommand: input.harnessCommand,
        env: applyHarnessAuthEnvironment(input.harnessEnvironment)
    });
    if (auth.ok)
        return undefined;
    const confirmedIssue = runtimeIssueForPreflightAction(auth.action);
    return confirmedIssue === "harness_auth_required" ||
        confirmedIssue === "harness_configuration_required"
        ? confirmedIssue
        : undefined;
}
//# sourceMappingURL=daemon.js.map