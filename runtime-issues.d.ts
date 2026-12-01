/**
 * Safe, top-level Harness runtime states that may be persisted locally and
 * projected to iLands. They never identify an underlying model provider and
 * must not contain raw stderr, paths, tokens, or account details.
 */
export declare const HARNESS_RUNTIME_ISSUE_CODES: readonly ["harness_missing", "harness_update_required", "harness_auth_required", "harness_configuration_required", "harness_permission_required", "harness_prerequisite_required", "harness_platform_unsupported", "harness_integrity_error", "harness_unavailable", "harness_rate_limited", "harness_quota_exhausted", "harness_protocol_error"];
export type HarnessRuntimeIssueCode = (typeof HARNESS_RUNTIME_ISSUE_CODES)[number];
export declare const RUNNER_RUNTIME_STATES: readonly ["ready", "harness_missing", "harness_update_required", "harness_auth_required", "harness_configuration_required", "harness_permission_required", "harness_prerequisite_required", "harness_platform_unsupported", "harness_integrity_error", "harness_unavailable", "harness_rate_limited", "harness_quota_exhausted", "harness_protocol_error"];
export type RunnerRuntimeState = (typeof RUNNER_RUNTIME_STATES)[number];
export type HarnessRuntimeIssueDescriptor = {
    /** Stable meaning of the state; adapters must classify only this condition. */
    meaning: string;
    /** Whether the Runner may retry without a human changing external state. */
    autoRetry: boolean;
    /** Stable user intent for future notification and product copy. */
    userAction: string;
    /** Evidence that closes the incident and permits a ready projection. */
    recoverySignal: string;
    /** Whether a user-facing notification is appropriate for this transition. */
    notify: boolean;
};
export declare const HARNESS_RUNTIME_ISSUE_DESCRIPTORS: Record<HarnessRuntimeIssueCode, HarnessRuntimeIssueDescriptor>;
export declare function isHarnessRuntimeIssueCode(value: unknown): value is HarnessRuntimeIssueCode;
export declare function isRunnerRuntimeState(value: unknown): value is RunnerRuntimeState;
export declare function runtimeIssueForPreflightAction(action: "none" | "install" | "install_platform_prerequisites" | "unsupported_platform" | "update_or_repair" | "retry" | "configure" | "login"): HarnessRuntimeIssueCode | undefined;
/**
 * Classify only explicit, top-level Harness evidence. An unrecognized task
 * failure returns undefined so a failed heartbeat cannot silently become a
 * Harness incident. Adapter spawn/timeout failures are handled separately as
 * `harness_unavailable` by the daemon catch boundary.
 */
export declare function classifyHarnessRuntimeFailure(message: string): HarnessRuntimeIssueCode | undefined;
export declare function runtimeIssueMessage(code: HarnessRuntimeIssueCode): string;
