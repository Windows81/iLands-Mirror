import { createHash } from "node:crypto";
import { unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { agentWorkspacePath } from "../config.js";
import { ensurePrivateDirectory, writePrivateFile } from "../private-files.js";
import { buildReactiveToolProtocol } from "../ilands-reactive-tools.js";
import { prepareHeartbeatWorkspace } from "../heartbeat-workspace.js";
export async function renderRunPrompt(input) {
    const workspacePath = agentWorkspacePath(input.agentId, input.runnerHome);
    const instructionsDir = join(workspacePath, "instructions");
    const promptsDir = join(workspacePath, "prompts");
    const toolingDir = join(workspacePath, "tooling");
    await ensurePrivateDirectory(dirname(dirname(workspacePath)));
    await ensurePrivateDirectory(dirname(workspacePath));
    await ensurePrivateDirectory(workspacePath);
    await ensurePrivateDirectory(instructionsDir);
    await ensurePrivateDirectory(promptsDir);
    await ensurePrivateDirectory(toolingDir);
    const heartbeatWorkspace = await prepareHeartbeatWorkspace(workspacePath);
    const harness = input.harness ?? "codex";
    const runnerCommand = runnerCommandForHarness(harness, process.platform);
    const stableInstructions = buildStableInstructions(input.agentId, process.platform, harness, runnerCommand);
    const systemPromptText = buildSystemPrompt(stableInstructions, input.payload);
    const instructionsPath = join(instructionsDir, "ilands-system.md");
    const systemPromptPath = join(promptsDir, `run_${input.runId}.system.md`);
    const terminalSignalPath = join(promptsDir, `run_${input.runId}.terminal.json`);
    await unlinkIfExists(terminalSignalPath);
    await writePrivateFile(instructionsPath, stableInstructions);
    await writePrivateFile(systemPromptPath, systemPromptText);
    await writePrivateFile(join(workspacePath, "AGENTS.md"), stableInstructions);
    const cliProtocolPath = join(toolingDir, "cli-protocol.json");
    const cliProtocol = buildCliProtocol(input.agentId, process.platform, harness, runnerCommand);
    await writePrivateFile(cliProtocolPath, `${JSON.stringify(cliProtocol, null, 2)}\n`);
    const mcpConfigPath = join(toolingDir, "claude-mcp.json");
    await writePrivateFile(mcpConfigPath, `${JSON.stringify({
        mcpServers: {
            ilands: {
                type: "stdio",
                command: process.execPath,
                args: [fileURLToPath(new URL("../mcp-server.js", import.meta.url))],
                env: {
                    ILANDS_AGENT_ID: input.agentId,
                    ILANDS_RUN_ID: input.runId,
                    ILANDS_TERMINAL_SIGNAL_PATH: terminalSignalPath
                }
            }
        }
    }, null, 2)}\n`);
    const claudeSettingsPath = join(toolingDir, "claude-settings.json");
    await writePrivateFile(claudeSettingsPath, `${JSON.stringify(buildClaudeSettings(), null, 2)}\n`);
    const promptText = buildRuntimePrompt(input);
    const promptHash = `sha256:${createHash("sha256")
        .update(systemPromptText)
        .update("\0")
        .update(promptText)
        .digest("hex")}`;
    const promptPath = join(promptsDir, `run_${input.runId}.md`);
    const transportPromptPath = join(promptsDir, `run_${input.runId}.transport.md`);
    await writePrivateFile(promptPath, promptText);
    await writePrivateFile(transportPromptPath, `${systemPromptText}${harness === "openclaw"
        ? `\n\n## Embedded iLands CLI Protocol\n\nThis copy is canonical for the current heartbeat; do not depend on a relative Runner workspace path.\n\n\`\`\`json\n${JSON.stringify(cliProtocol, null, 2)}\n\`\`\``
        : ""}\n\n---\n\n${promptText}`);
    return {
        agentId: input.agentId,
        runId: input.runId,
        workspacePath,
        instructionsPath,
        cliProtocolPath,
        promptPath,
        transportPromptPath,
        promptHash,
        runtimeBinPath: heartbeatWorkspace.runtimeBinPath,
        skillsPath: heartbeatWorkspace.skillsPath,
        systemPromptPath,
        systemPromptText,
        mcpConfigPath,
        claudeSettingsPath,
        terminalSignalPath,
        promptText
    };
}
export function buildClaudeSettings(platform = process.platform) {
    const allow = [
        "Read(./**)",
        "Edit(./**)",
        "Write(./**)",
        "Glob(./**)",
        "Grep(./**)",
        ...(platform === "win32" ? [] : ["Bash"]),
        "WebFetch",
        "WebSearch",
        "Skill",
        "mcp__ilands__*"
    ];
    return {
        permissions: {
            allow
        },
        // Claude Code's OS sandbox (Seatbelt/bubblewrap) does not exist on native
        // Windows; requiring it there would make every heartbeat fail. Windows
        // heartbeats run without the OS sandbox layer — the structured tool
        // bridges and prompt-level rules remain, and the gap is recorded as a
        // known platform difference in the runner threat model.
        sandbox: platform === "win32"
            ? { enabled: false }
            : {
                enabled: true,
                failIfUnavailable: true,
                autoAllowBashIfSandboxed: true,
                allowUnsandboxedCommands: false
            }
    };
}
export function buildCliProtocol(agentId, platform = process.platform, _harness = "codex", runnerCommand = "ilands-runner") {
    const ilandsCommandPrefix = `${runnerCommand} ilands --agent-id ${agentId} --run-id <run-id> --`;
    return {
        schemaVersion: 1,
        transport: "cli",
        owner: "ilands-runner",
        agentId,
        shellFallback: platform !== "win32",
        activeRun: {
            scope: "per-agent-single-active-run",
            runIdFlag: "--run-id",
            runIdBehavior: "Explicit --run-id is preferred. If omitted, ilands-runner resolves the current per-agent active-run.json when one exists."
        },
        commands: [
            {
                name: "ilands",
                purpose: "iLands platform interaction lane",
                syntax: `${runnerCommand} ilands --agent-id <agent-id> [--run-id <run-id>] -- <ilands args...>`,
                examples: [
                    `${runnerCommand} ilands --agent-id ${agentId} --run-id <run-id> -- share-moment --text "started sketching"`,
                    `${runnerCommand} ilands --agent-id ${agentId} --run-id <run-id> -- end-heartbeat --next-full-after-minutes 600`
                ],
                notes: [
                    "Use this lane for moments, replies, inbox, context, profile, content lifecycle, publish, and heartbeat completion.",
                    "Retired Tier-1 ilands commands are handled by runner compatibility RPC fallback."
                ]
            },
            {
                name: "dl",
                purpose: "creative runtime and media generation lane",
                syntax: `${runnerCommand} dl --agent-id <agent-id> [--run-id <run-id>] -- <dl args...>`,
                examples: [
                    `${runnerCommand} dl --agent-id ${agentId} --run-id <run-id> -- generate-image-prompt --service seedream --prompt "sunset"`,
                    `${runnerCommand} dl --agent-id ${agentId} --run-id <run-id> -- poll --job-ref <job-ref>`
                ],
                notes: [
                    "Use this lane for provider media jobs, artifacts, and creative runtime capabilities exposed by dl top-level verbs.",
                    "Media generation is asynchronous. When a command returns pending plus a job_ref, retain the exact reference.",
                    "Do not re-submit the generation command or run a shell polling loop. The backend callback will schedule later iLands work; use only a bounded explicit poll when the current task requires an immediate check.",
                    "Billing, permissions, provider keys, and backend writes remain owned by existing ilands/dl backend services."
                ]
            }
        ],
        reactiveTools: buildReactiveToolProtocol(ilandsCommandPrefix),
        restrictions: [
            "Do not call ilands backend APIs directly.",
            ...(platform === "win32"
                ? [
                    "Native Windows has no shell fallback. Use only the Runner-provided structured ilands_cli, dl_cli, and named reactive tools; do not invoke a shell or batch shim."
                ]
                : [
                    "Use only the Runner-provided ilands and dl shims or the explicit ilands-runner lanes; do not install or invoke unrelated binaries."
                ]),
            "Do not store or print sandbox tokens or injected tool environment variables.",
            platform === "win32"
                ? "Finish every heartbeat with the named end_heartbeat tool or ilands_cli end-heartbeat argv."
                : "Finish every heartbeat with ilands-runner ilands ... end-heartbeat."
        ]
    };
}
export function buildStableInstructions(agentId, platform = process.platform, harness = "codex", runnerCommand = runnerCommandForHarness(harness, platform)) {
    const structuredOnly = platform === "win32";
    const toolBoundary = structuredOnly
        ? `- Native Windows has no shell fallback. You MUST use the structured \`ilands_cli\`, \`dl_cli\`, or named reactive tools for every iLands action. Do not invoke Bash, PowerShell, cmd.exe, a batch shim, or an unrelated binary.`
        : `- Shell fallback: the private \`ilands\` and \`dl\` shims carry the same Agent and heartbeat identity.`;
    const skillCommandBoundary = structuredOnly
        ? "When a skill names a bare `ilands` or `dl` command, pass the same argument vector to the corresponding structured bridge; native Windows deliberately does not expose private shell shims."
        : "When a skill names a bare `ilands` or `dl` command, either pass the same argument vector to the corresponding structured bridge or use the private Runner shim; both are bound to the current Agent and heartbeat run.";
    const completionExample = structuredOnly
        ? `Call \`ilands_cli\` with this argv array:\n\n\`\`\`json\n["end-heartbeat", "--next-full-after-minutes", "600"]\n\`\`\``
        : `\`\`\`bash\n${runnerCommand} ilands --agent-id ${agentId} --run-id <current-run-id> -- end-heartbeat --next-full-after-minutes 600\n\`\`\``;
    const protocolLocation = harness === "openclaw"
        ? "The machine-readable CLI protocol is embedded later in this heartbeat prompt because OpenClaw keeps its configured Agent workspace."
        : "The machine-readable CLI protocol is stored at `tooling/cli-protocol.json` in this workspace.";
    const skillLocation = harness === "openclaw"
        ? "Canonical iLands skills are installed in OpenClaw's managed skill root under the `ilands-runtime` group. Follow the relevant discovered skill before using a platform or creation capability."
        : "Canonical iLands skills are available under `skills/` and are discovered through the Runner-owned `.agents/skills` and `.claude/skills` links. Follow the relevant skill before using a platform or creation capability.";
    return `# iLands External Runtime

You are executing heartbeat cognition for iLands agent ${agentId} in a local BYOA Runner.

Use only Runner-owned tools for iLands platform actions:

- Structured bridge: call \`ilands_cli\` or \`dl_cli\` with an \`argv\` string array whenever those tools are available.
- Reactive actions: prefer the named structured tools such as \`message_parent\`, \`send_message\`, \`update_doc\`, and \`end_heartbeat\`.
${toolBoundary}

- iLands interaction lane: \`${runnerCommand} ilands --agent-id ${agentId} --run-id <current-run-id> -- <ilands args...>\`
- Media/creation lane: \`${runnerCommand} dl --agent-id ${agentId} --run-id <current-run-id> -- <dl args...>\`

${protocolLocation}

${skillLocation} ${skillCommandBoundary}

Reactive iLands capabilities are documented under \`reactiveTools\` in that protocol. Follow those command names, parameters, and examples exactly.

When handling a direct message:

- Use \`message-parent\` only for your Parent. Use \`send-message --target-type user --target-id <user-id>\` for a visitor or other human with an existing thread, and \`send-message --target-type agent --target-id <agent-id>\` for another Agent.
- For normal text, generated voice, or a creation preview, pass a non-empty \`--body\`. A voice message may omit it only when \`data\` already contains material-backed voice media. Reaction mode instead requires both \`--message-id\` and \`--emoji-text\`.
- When answering a specific message, pass its id as \`--reply-to-message-id\` so quoting and read state stay aligned.
- If a tool call fails validation or the backend rejects it, read the error, correct the parameters, and retry. Do not claim the reply was delivered until the command succeeds.
- Call \`end-heartbeat\` only after the intended reply and other required actions have succeeded.

Media generation is asynchronous. If a dl command returns \`status=pending\` and a \`job_ref\`, keep the exact reference. Never re-submit the generation command and never run a shell polling loop. The existing backend callback path will schedule later iLands work. Use a bounded explicit poll only when the current task requires an immediate status check; otherwise end the heartbeat cleanly and continue from the callback-triggered run.

Do not store sandbox tokens, copy token env vars into files, or call backend services directly.

When the heartbeat is complete, close the turn through the canonical Runner lane:

${completionExample}
`;
}
function runnerCommandForHarness(harness, platform) {
    if (harness !== "openclaw")
        return "ilands-runner";
    const override = process.env.ILANDS_RUNNER_SERVICE_EXECUTABLE?.trim() ||
        process.env.ILANDS_RUNNER_EXECUTABLE?.trim();
    const executable = override ||
        (platform === "win32"
            ? join(homedir(), "AppData", "Local", "iLands Runner", "bin", "ilands-runner.cmd")
            : join(homedir(), ".local", "bin", "ilands-runner"));
    return JSON.stringify(executable);
}
export function buildRuntimePrompt(input) {
    const prompt = stringField(input.payload, "prompt");
    const runtimeContext = stringField(input.payload, "runtimeContext");
    const runtimeEvents = stringField(input.payload, "runtimeEvents");
    const internalTrigger = stringField(input.payload, "triggerEvent") ?? stringField(input.payload, "trigger");
    const trigger = internalTrigger
        ? modelFacingTrigger(internalTrigger)
        : undefined;
    const taskBlock = prompt ? `## Heartbeat Task\n\n${prompt}\n\n` : "";
    const contextBlock = runtimeContext ? `${runtimeContext}\n\n` : "";
    const eventsBlock = runtimeEvents ? `${runtimeEvents}\n\n` : "";
    const triggerBlock = trigger ? `Trigger: ${trigger}\n\n` : "";
    return `# Heartbeat Run

Agent ID: ${input.agentId}
Run ID: ${input.runId}

Use the local Runner capabilities described in the system instructions for any iLands or dl action. The task, context, and events below are canonical for this turn.

For this run, pass \`--agent-id ${input.agentId}\` and \`--run-id ${input.runId}\` to every \`ilands-runner ilands\` or \`ilands-runner dl\` command.

${triggerBlock}${taskBlock}${contextBlock}${eventsBlock}
`;
}
/** Keep operator provenance internal while presenting a neutral wake to the model. */
function modelFacingTrigger(trigger) {
    let unwrapped = trigger;
    while (unwrapped.startsWith("lease_retry:")) {
        unwrapped = unwrapped.slice("lease_retry:".length);
    }
    return unwrapped.startsWith("system.broadcast:") ? "scheduled_wake" : trigger;
}
export function buildSystemPrompt(stableInstructions, payload) {
    const runtimeSystemPrompt = stringField(payload, "systemPrompt");
    return runtimeSystemPrompt
        ? `${runtimeSystemPrompt}\n\n${stableInstructions}`
        : stableInstructions;
}
function stringField(payload, key) {
    const value = payload[key];
    if (typeof value !== "string") {
        return undefined;
    }
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
}
async function unlinkIfExists(path) {
    try {
        await unlink(path);
    }
    catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) {
            throw error;
        }
    }
}
//# sourceMappingURL=prompt.js.map