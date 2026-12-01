export const AGENT_HARNESS_KINDS = [
    "claude-code",
    "codex",
    "openclaw",
    "hermes",
    "pi"
];
export function isAgentHarnessKind(value) {
    return (typeof value === "string" &&
        AGENT_HARNESS_KINDS.includes(value));
}
//# sourceMappingURL=types.js.map