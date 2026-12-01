import { reportRunnerRuntimeState } from "./runtime-status.js";
import { showHarnessAuthRequiredNotification } from "./system-notification.js";
import { reportConfiguredRunnerDeviceAuthState } from "./runner-events.js";
import { isHarnessRuntimeIssueCode } from "./runtime-issues.js";
export function createDaemonRuntimeObserver(input) {
    const report = input.reportRuntimeState ?? reportRunnerRuntimeState;
    const reportDeviceAuth = input.reportDeviceAuthState ?? reportConfiguredRunnerDeviceAuthState;
    const notify = input.showNotification ?? showHarnessAuthRequiredNotification;
    const log = input.log ?? (() => undefined);
    // Retry a Device Auth incident after a transient reporting failure, but stop
    // once Edge has acknowledged the current safe reason. A fresh observer (for
    // example after a daemon restart) intentionally retries the still-open local
    // incident, so a temporary network outage cannot suppress it forever.
    let reportedRunnerAuthReason;
    let runnerAuthRecoveryPending = false;
    return async (transition) => {
        const completedHarnessTurn = transition.current.state === "connected" &&
            transition.previous.state === "heartbeat_running" &&
            transition.current.lastRunStatus !== undefined;
        const runtimeState = isHarnessRuntimeIssueCode(transition.current.state)
            ? transition.current.state
            : completedHarnessTurn
                ? "ready"
                : undefined;
        const tasks = [];
        if (runtimeState) {
            tasks.push((async () => {
                try {
                    const result = await report({
                        agentId: input.agentId,
                        state: runtimeState,
                        ...(input.env ? { env: input.env } : {})
                    });
                    if (result) {
                        log("runtime_status_reported", {
                            agent_id: input.agentId,
                            state: runtimeState,
                            status_version: result.statusVersion,
                            changed: result.changed ? 1 : 0
                        });
                    }
                }
                catch (error) {
                    log("runtime_status_report_failed", {
                        agent_id: input.agentId,
                        state: runtimeState,
                        message: error instanceof Error ? error.message : String(error)
                    });
                }
            })());
        }
        const runnerAuthReason = transition.current.runnerAuthReason;
        if (transition.current.state === "auth_required" &&
            runnerAuthReason !== undefined &&
            runnerAuthReason !== reportedRunnerAuthReason) {
            tasks.push((async () => {
                try {
                    const result = await reportDeviceAuth({
                        agentId: input.agentId,
                        state: isRunnerReauthorizationReason(runnerAuthReason)
                            ? "reauthorization_required"
                            : "credential_unavailable",
                        reason: runnerAuthReason,
                        ...(input.env ? { env: input.env } : {})
                    });
                    if (result) {
                        reportedRunnerAuthReason = runnerAuthReason;
                        log("runner_device_event_reported", {
                            agent_id: input.agentId,
                            event_type: result.eventType,
                            disposition: result.disposition,
                            state: isRunnerReauthorizationReason(runnerAuthReason)
                                ? "reauthorization_required"
                                : "credential_unavailable",
                            duplicate: result.duplicate ? 1 : 0,
                            ...(result.disposition === "quarantined"
                                ? { quarantine_reason: result.quarantineReason }
                                : {})
                        });
                    }
                }
                catch (error) {
                    log("runner_device_event_report_failed", {
                        agent_id: input.agentId,
                        state: isRunnerReauthorizationReason(runnerAuthReason)
                            ? "reauthorization_required"
                            : "credential_unavailable",
                        message: error instanceof Error ? error.message : String(error)
                    });
                }
            })());
        }
        if (transition.runnerAuthIncidentRecovered) {
            runnerAuthRecoveryPending = true;
            reportedRunnerAuthReason = undefined;
        }
        if (runnerAuthRecoveryPending &&
            transition.current.state === "connected") {
            tasks.push((async () => {
                try {
                    const result = await reportDeviceAuth({
                        agentId: input.agentId,
                        state: "ready",
                        reason: "credential_restored",
                        ...(input.env ? { env: input.env } : {})
                    });
                    if (result) {
                        runnerAuthRecoveryPending = false;
                        log("runner_device_event_reported", {
                            agent_id: input.agentId,
                            event_type: result.eventType,
                            disposition: result.disposition,
                            state: "ready",
                            duplicate: result.duplicate ? 1 : 0,
                            ...(result.disposition === "quarantined"
                                ? { quarantine_reason: result.quarantineReason }
                                : {})
                        });
                    }
                }
                catch (error) {
                    log("runner_device_event_report_failed", {
                        agent_id: input.agentId,
                        state: "ready",
                        message: error instanceof Error ? error.message : String(error)
                    });
                }
            })());
        }
        if (transition.harnessAuthIncidentStarted) {
            tasks.push((async () => {
                const result = await notify({
                    harness: input.harness,
                    ...(input.platform ? { platform: input.platform } : {}),
                    ...(input.env ? { env: input.env } : {})
                });
                if (!result.shown) {
                    log("system_notification_failed", {
                        agent_id: input.agentId,
                        harness: input.harness,
                        message: result.reason
                    });
                }
            })().catch((error) => {
                log("system_notification_failed", {
                    agent_id: input.agentId,
                    harness: input.harness,
                    message: error instanceof Error ? error.message : String(error)
                });
            }));
        }
        await Promise.all(tasks);
    };
}
function isRunnerReauthorizationReason(reason) {
    return (reason === "refresh_rejected" ||
        reason === "refresh_token_expired" ||
        reason === "refresh_state_diverged" ||
        reason === "signed_refresh_proof_required" ||
        reason === "device_proof_rejected");
}
//# sourceMappingURL=daemon-runtime-observer.js.map