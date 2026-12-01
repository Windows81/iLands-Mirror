/**
 * Safe, top-level Harness runtime states that may be persisted locally and
 * projected to iLands. They never identify an underlying model provider and
 * must not contain raw stderr, paths, tokens, or account details.
 */
export const HARNESS_RUNTIME_ISSUE_CODES = [
    "harness_missing",
    "harness_update_required",
    "harness_auth_required",
    "harness_configuration_required",
    "harness_permission_required",
    "harness_prerequisite_required",
    "harness_platform_unsupported",
    "harness_integrity_error",
    "harness_unavailable",
    "harness_rate_limited",
    "harness_quota_exhausted",
    "harness_protocol_error"
];
export const RUNNER_RUNTIME_STATES = [
    "ready",
    ...HARNESS_RUNTIME_ISSUE_CODES
];
export const HARNESS_RUNTIME_ISSUE_DESCRIPTORS = {
    harness_missing: {
        meaning: "The selected top-level Harness executable or service is absent.",
        autoRetry: false,
        userAction: "Install the selected Harness from its official guide.",
        recoverySignal: "Doctor resolves the selected Harness and its version.",
        notify: true
    },
    harness_update_required: {
        meaning: "The selected Harness version is outside the supported range.",
        autoRetry: false,
        userAction: "Update or repair the selected Harness.",
        recoverySignal: "Doctor reports a supported Harness version.",
        notify: true
    },
    harness_auth_required: {
        meaning: "The selected top-level Harness cannot authenticate its runtime session.",
        autoRetry: false,
        userAction: "Complete the selected Harness login flow, then retry Doctor.",
        recoverySignal: "A real Harness readiness probe and invocation authenticate successfully.",
        notify: true
    },
    harness_configuration_required: {
        meaning: "The selected Harness reports that its own runtime configuration is incomplete.",
        autoRetry: false,
        userAction: "Open the selected Harness and finish its setup; iLands does not inspect its provider configuration.",
        recoverySignal: "The selected Harness readiness probe reports configured.",
        notify: true
    },
    harness_permission_required: {
        meaning: "The selected Harness or operating system requires an interactive permission.",
        autoRetry: false,
        userAction: "Grant the requested permission in the selected Harness or operating system.",
        recoverySignal: "The blocked operation succeeds without an interactive prompt.",
        notify: true
    },
    harness_prerequisite_required: {
        meaning: "A documented platform prerequisite for the selected Harness is unavailable.",
        autoRetry: false,
        userAction: "Install or enable the prerequisite shown by Doctor.",
        recoverySignal: "Doctor verifies every required platform capability.",
        notify: true
    },
    harness_platform_unsupported: {
        meaning: "The selected top-level Harness is not published for this native Runner platform.",
        autoRetry: false,
        userAction: "Use the same Agent/Harness on a platform listed by the live guide; do not substitute another Harness or a WSL-only CLI.",
        recoverySignal: "A published native platform artifact advertises this Harness.",
        notify: true
    },
    harness_integrity_error: {
        meaning: "The pinned managed Harness component is missing, corrupt, or does not match its signed release manifest.",
        autoRetry: false,
        userAction: "Repair the same managed component with Runner Harness prepare; do not switch Harness or runtime source.",
        recoverySignal: "The component checksum, archive layout, entrypoint, version, and capability probes all pass.",
        notify: true
    },
    harness_unavailable: {
        meaning: "The selected Harness is installed but temporarily cannot serve Runner requests.",
        autoRetry: true,
        userAction: "Keep the Harness running; inspect it only if retries continue to fail.",
        recoverySignal: "A readiness probe or invocation succeeds.",
        notify: false
    },
    harness_rate_limited: {
        meaning: "The selected Harness reports a temporary rate limit.",
        autoRetry: true,
        userAction: "Wait for the Harness retry window.",
        recoverySignal: "The Harness accepts a later invocation.",
        notify: false
    },
    harness_quota_exhausted: {
        meaning: "The selected Harness reports that it cannot continue because its available quota is exhausted.",
        autoRetry: false,
        userAction: "Resolve quota or plan availability inside the selected Harness.",
        recoverySignal: "The Harness accepts a real invocation.",
        notify: true
    },
    harness_protocol_error: {
        meaning: "The selected Harness violated or no longer supports the protocol expected by this Runner version.",
        autoRetry: false,
        userAction: "Update or repair iLands Runner and the selected Harness.",
        recoverySignal: "The Adapter conformance probe completes successfully.",
        notify: true
    }
};
export function isHarnessRuntimeIssueCode(value) {
    return (typeof value === "string" &&
        HARNESS_RUNTIME_ISSUE_CODES.includes(value));
}
export function isRunnerRuntimeState(value) {
    return (typeof value === "string" &&
        RUNNER_RUNTIME_STATES.includes(value));
}
export function runtimeIssueForPreflightAction(action) {
    switch (action) {
        case "none":
            return undefined;
        case "install":
            return "harness_missing";
        case "install_platform_prerequisites":
            return "harness_prerequisite_required";
        case "unsupported_platform":
            return "harness_platform_unsupported";
        case "update_or_repair":
            return "harness_update_required";
        case "retry":
            return "harness_unavailable";
        case "configure":
            return "harness_configuration_required";
        case "login":
            return "harness_auth_required";
    }
}
/**
 * Classify only explicit, top-level Harness evidence. An unrecognized task
 * failure returns undefined so a failed heartbeat cannot silently become a
 * Harness incident. Adapter spawn/timeout failures are handled separately as
 * `harness_unavailable` by the daemon catch boundary.
 */
export function classifyHarnessRuntimeFailure(message) {
    const normalized = message.toLowerCase();
    // A structured iLands/dl tool error happened inside a functioning Harness
    // turn. It must not be reclassified as loss of the Harness runtime itself.
    if (includesAny(normalized, [
        "ilands tool call",
        "ilands_cli",
        "dl_cli",
        "ilands backend"
    ])) {
        return undefined;
    }
    if (includesAny(normalized, [
        "not logged in",
        "authentication required",
        "login required",
        "please log in",
        "please login",
        "oauth token expired",
        "authentication token expired",
        "authentication or provider configuration is required"
    ])) {
        return "harness_auth_required";
    }
    if (includesAny(normalized, [
        "configuration required",
        "not configured",
        "finish setup",
        "setup is incomplete",
        "provider configuration"
    ])) {
        return "harness_configuration_required";
    }
    // Generic task/tool stderr such as "permission denied" or "file not found"
    // is not Harness evidence. Only process-spawn failures are attributable to
    // the selected top-level executable here; protocol adapters classify their
    // own structured permission requests separately.
    if (normalized.includes("spawn") &&
        includesAny(normalized, ["eacces", "eperm"])) {
        return "harness_permission_required";
    }
    if (includesAny(normalized, [
        "prerequisite",
        "bubblewrap",
        "user namespace"
    ])) {
        return "harness_prerequisite_required";
    }
    if (includesAny(normalized, ["rate limit", "rate-limit", "too many requests", "429"])) {
        return "harness_rate_limited";
    }
    if (includesAny(normalized, [
        "quota exhausted",
        "quota exceeded",
        "insufficient quota",
        "usage limit"
    ])) {
        return "harness_quota_exhausted";
    }
    if (includesAny(normalized, [
        "protocol error",
        "json-rpc",
        "invalid rpc",
        "returned no session id",
        "returned no thread id",
        "exited before agent_settled",
        "exited before prompt completion",
        "unexpected argument",
        "does not recognize option",
        "unknown option",
        "too many arguments",
        "invalid json response"
    ])) {
        return "harness_protocol_error";
    }
    if (normalized.includes("spawn") && normalized.includes("enoent")) {
        return "harness_missing";
    }
    if (includesAny(normalized, [
        "claude stream timed out after",
        "codex app-server timed out after",
        "openclaw agent timed out after",
        "openclaw agent exec timed out after",
        "hermes acp timed out after",
        "pi rpc timed out after"
    ])) {
        return "harness_unavailable";
    }
    return undefined;
}
export function runtimeIssueMessage(code) {
    const descriptor = HARNESS_RUNTIME_ISSUE_DESCRIPTORS[code];
    return `${descriptor.meaning} ${descriptor.userAction}`;
}
function includesAny(value, fragments) {
    return fragments.some((fragment) => value.includes(fragment));
}
//# sourceMappingURL=runtime-issues.js.map