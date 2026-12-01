import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, win32 as windowsPath } from "node:path";
import { RUNNER_VERSION } from "./config.js";
import { materializeHeartbeatSkillBundle } from "./heartbeat-workspace.js";
import { resolveSpawnInvocation } from "./platform.js";
import { CLAUDE_CODE_INSTALL_URL, CODEX_INSTALL_URL, HERMES_INSTALL_URL, ILANDS_APPLE_APP_STORE_URL, ILANDS_GOOGLE_PLAY_URL, OPENCLAW_INSTALL_URL, PI_INSTALL_URL } from "./product-links.js";
export async function installAgentPlugin(input, dependencies = {}) {
    const home = dependencies.home ?? homedir();
    const env = dependencies.env ?? process.env;
    const runCommand = dependencies.runCommand ?? runPluginCommand;
    const platform = dependencies.platform ?? process.platform;
    const skill = runnerSkill({
        platform,
        windowsHostExecutable: env.ILANDS_RUNNER_HOST_EXECUTABLE
    });
    const written = [];
    const activated = [];
    if (input.target === "codex") {
        const result = await installCodexPlugin(home, env, runCommand, skill);
        written.push(...result.written);
        activated.push(...result.activated);
    }
    if (input.target === "claude-code") {
        const result = await installClaudePlugin(home, env, skill);
        written.push(...result.written);
        activated.push(...result.activated);
    }
    if (input.target === "openclaw") {
        const openClawSkillsRoot = join(resolveOpenClawStateDirectory(home, env), "skills");
        const result = await installSkillDirectory(join(openClawSkillsRoot, "ilands-runner"), "openclaw", skill);
        written.push(...result.written);
        activated.push(...result.activated);
        const runtimeManifest = await materializeHeartbeatSkillBundle(join(openClawSkillsRoot, "ilands-runtime"));
        written.push(runtimeManifest);
        activated.push("openclaw:ilands-runtime@managed-skills");
    }
    if (input.target === "hermes") {
        const hermesHome = resolveHermesHome(home, env, platform);
        const result = await installSkillDirectory(join(hermesHome, "skills", "ilands-runner"), "hermes", skill);
        written.push(...result.written);
        activated.push(...result.activated);
    }
    if (input.target === "pi") {
        const piHome = resolveHomeRelativePath(env.PI_CODING_AGENT_DIR?.trim() || join(home, ".pi", "agent"), home);
        const result = await installSkillDirectory(join(piHome, "skills", "ilands-runner"), "pi", skill);
        written.push(...result.written);
        activated.push(...result.activated);
    }
    return { written, activated };
}
export function resolveHermesHome(home, env, platform = process.platform) {
    const explicit = env.HERMES_HOME?.trim();
    if (explicit)
        return resolveHomeRelativePath(explicit, home);
    if (platform === "win32") {
        return windowsPath.join(env.LOCALAPPDATA?.trim() || windowsPath.join(home, "AppData", "Local"), "hermes");
    }
    return join(home, ".hermes");
}
function resolveOpenClawStateDirectory(home, env) {
    const explicit = env.OPENCLAW_STATE_DIR?.trim();
    if (explicit)
        return resolveHomeRelativePath(explicit, home);
    const openClawHome = resolveHomeRelativePath(env.OPENCLAW_HOME?.trim() || home, home);
    const profile = env.OPENCLAW_PROFILE?.trim();
    if (!profile || profile === "default")
        return join(openClawHome, ".openclaw");
    if (!/^[A-Za-z0-9_-]+$/.test(profile)) {
        throw new Error("OPENCLAW_PROFILE is not a safe profile name");
    }
    return join(openClawHome, `.openclaw-${profile}`);
}
function resolveHomeRelativePath(value, home) {
    if (value === "~")
        return home;
    if (value.startsWith("~/") || value.startsWith("~\\")) {
        return join(home, value.slice(2));
    }
    return value;
}
async function installSkillDirectory(pluginRoot, target, skill) {
    const skillPath = join(pluginRoot, "SKILL.md");
    await writeText(skillPath, skill);
    return {
        written: [skillPath],
        activated: [`${target}:ilands-runner@skills-dir`]
    };
}
async function installCodexPlugin(home, env, runCommand, skill) {
    const codexCommand = env.ILANDS_RUNNER_CODEX_BIN?.trim() || "codex";
    const marketplaceRoot = join(home, ".local", "share", "ilands-runner", "integrations", "codex");
    const marketplacePath = join(marketplaceRoot, ".agents", "plugins", "marketplace.json");
    const pluginRoot = join(marketplaceRoot, "plugins", "ilands-runner");
    const manifestPath = join(pluginRoot, ".codex-plugin", "plugin.json");
    const skillPath = join(pluginRoot, "skills", "ilands-runner", "SKILL.md");
    await writeJson(marketplacePath, codexMarketplace());
    await writeJson(manifestPath, codexPluginManifest());
    await writeText(skillPath, skill);
    await runCommand(codexCommand, [
        "plugin",
        "marketplace",
        "remove",
        "ilands-runner"
    ], env);
    await requireCommandSuccess(runCommand, codexCommand, ["plugin", "marketplace", "add", marketplaceRoot], "Could not register the iLands Codex plugin marketplace", env);
    await requireCommandSuccess(runCommand, codexCommand, ["plugin", "add", "ilands-runner@ilands-runner"], "Could not install the iLands Codex plugin", env);
    return {
        written: [marketplacePath, manifestPath, skillPath],
        activated: ["codex:ilands-runner@ilands-runner"]
    };
}
async function installClaudePlugin(home, env, skill) {
    const configRoot = resolveHomeRelativePath(env.CLAUDE_CONFIG_DIR?.trim() || join(home, ".claude"), home);
    const pluginRoot = join(configRoot, "skills", "ilands-runner");
    const manifestPath = join(pluginRoot, ".claude-plugin", "plugin.json");
    const skillPath = join(pluginRoot, "SKILL.md");
    await writeJson(manifestPath, {
        name: "ilands-runner",
        version: RUNNER_VERSION,
        description: "Connect Claude Code to iLands through the local Runner."
    });
    await writeText(skillPath, skill);
    return {
        written: [manifestPath, skillPath],
        activated: ["claude-code:ilands-runner@skills-dir"]
    };
}
function runnerSkillCommand(options) {
    const platform = options.platform ?? process.platform;
    if (platform !== "win32")
        return "ilands-runner";
    const inheritedHost = options.windowsHostExecutable?.trim();
    if (inheritedHost &&
        windowsPath.isAbsolute(inheritedHost) &&
        windowsPath.basename(inheritedHost).toLowerCase() === "ilands-runner.exe") {
        return `& '${inheritedHost.replaceAll("'", "''")}'`;
    }
    return "& (Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData)) 'ilands-runner\\bin\\ilands-runner.exe')";
}
export function runnerSkill(options = {}) {
    const runnerCommand = runnerSkillCommand(options);
    return `---
name: ilands-runner
description: Connect, onboard, operate, diagnose, or disconnect an iLands local Runner. Use whenever the user mentions iLands, ilands-runner, Passport onboarding, heartbeat, or keeping their iLands agent online.
---

# iLands Runner

Use only \`${runnerCommand}\` for iLands actions. Never call iLands backend APIs directly and never search for standalone \`ilands\` or \`dl\` executables. On native Windows this is the canonical Known Folder stable Host; never replace it with a bare \`ilands-runner\` command or another executable found on \`PATH\`.

## Connect and onboard

1. Identify this source Agent as exactly one of \`claude-code\`, \`codex\`, \`openclaw\`, \`hermes\`, or \`pi\`. The top-level Runner Harness MUST be that same value; do not offer another Harness or inspect the Agent's underlying provider/model.

**Native Windows context gate comes first:** Windows in this release certifies exactly \`claude-code\` and \`codex\`; stop for \`openclaw\`, \`hermes\`, or \`pi\` with \`unsupported_runtime_target\` before Passport, without substituting another Harness. Before prepare, plugin installation, Passport activation, credential creation, or any persistent Runner write, run the release-verified temporary client: \`& ([scriptblock]::Create((irm 'https://ilands.ai/runner/client.ps1'))) -Action context -Harness <selected-harness>\`. Do not let a Host found in an old installation or on PATH override this routing decision. The current client conservatively sends Windows Codex to handoff because it cannot prove the final filesystem namespace; Full Access does not override that result. Follow the structured state exactly:

- \`direct_runtime_ready\`: the client attested the visible unrestricted interactive Windows user. Require \`${runnerCommand} host status --require-native-windows --harness <selected-harness>\` to attest the installed canonical Host as well, then continue the existing direct flow.
- \`direct_runtime_permission_required\`: request only its exact \`retryCommand\`, then require a fresh attestation. Permission or Full Access alone is not proof.
- \`interactive_host_handoff_required\`: finish Passport Preview and exact confirmation in this Agent, then pipe the in-memory Passport to \`& ([scriptblock]::Create((irm 'https://ilands.ai/runner/client.ps1'))) -Action create -Harness <selected-harness>\`. The release-verified client invokes the first-class handoff RPC and returns one \`bootstrapCommand\`; show it exactly once. Explicitly say it must be run by the human in ordinary Windows PowerShell outside this Agent environment. Never execute it with the Agent shell, never accept pasted status as proof, and never expose Passport, handoff token, deviceCode, credentials, or keys.
- \`current_platform_runtime_required\`: this Harness is actually in WSL/Linux; use the existing Linux Runner there. Do not cross-call the native Windows runtime.
- \`unsupported_runtime_target\`: stop before Passport; do not switch Harness, install a placeholder runtime, or migrate credentials.

**After Windows handoff, stop Agent-executed setup in this session.** The ordinary PowerShell command prepares the selected CLI, explicitly guides its login if needed, then opens the separate iLands approval page, starts the background service and verifies the native version/connection. Before the human leaves, provide both App links (${ILANDS_APPLE_APP_STORE_URL} and ${ILANDS_GOOGLE_PLAY_URL}); explain that when PowerShell reports connected and completed they can close it and sign in to the App with the same iLands account. Returning here is optional, not a completion requirement. Do not run the direct steps below, inspect \`current\`, \`active-release.json\`, \`releases\`, or run service/host/update status in this Agent environment to infer the native install. Even a new release directory alongside an old pointer can be an isolated view. Never require reinstallation on that evidence. If the human returns for help, explain their native output without claiming independent host verification; ask them to use the exact \`service status --output human\` command printed by the installer in ordinary PowerShell. Do not rerun a consumed handoff or create another Passport to repair a service problem.

On macOS/Linux, and only after \`direct_runtime_ready\` on native Windows, run \`${runnerCommand} harness prepare --harness <selected-harness>\`, then use its reported \`retryCommand\` for the read-only Doctor check. A compatible external CLI wins. Only when external Claude Code or Codex is genuinely absent does prepare download the matching managed component published in the canonical manifest; it never copies login state. OpenClaw/Hermes/Pi remain user-owned and never receive managed fallback. Follow the exact \`action\`: for \`install\`, stop and use the official guide; for external \`update_or_repair\`, repair from the same guide (Claude Code: ${CLAUDE_CODE_INSTALL_URL}; Codex: ${CODEX_INSTALL_URL}; OpenClaw: ${OPENCLAW_INSTALL_URL}; Hermes: ${HERMES_INSTALL_URL}; Pi: ${PI_INSTALL_URL}); for managed \`update_or_repair\`, rerun prepare to repair the same pinned source; for \`install_platform_prerequisites\`, show the exact prerequisites and ask the human to install or authorize them without running sudo; for \`retry\`, wait briefly and rerun the exact \`retryCommand\`; for \`configure\` or \`login\`, ask the human to run the exact reported \`loginCommand\` in an interactive terminal. Continue only when \`authenticated: true\`.

2. Follow the Canonical Passport Prompt below. Passport Device Authorization is the only supported Runner onboarding protocol.
3. After the exact confirmation phrase, add \`"schemaVersion": 2\`, set \`sourceReport.sourceAgent\` to the exact selected Harness, and never print the package in chat. On Direct/macOS/Linux, pipe it to \`${runnerCommand} passport activate --stdin --harness <selected-harness>\`. On \`interactive_host_handoff_required\`, pipe it only to the release-verified \`client.ps1 -Action create\` path above; the native one-command orchestrator performs Device Auth after attestation.
4. On the direct path only, the command emits \`runner_activation_created\`, then \`runner_authorization_required\`. Show the human its exact \`verificationUrlComplete\` as a clickable link; it already contains the one-time \`userCode\` and can be opened in any browser on any device. Do not make the human type the code in the normal path, do not construct or rewrite the URL yourself, and never expose \`deviceCode\`, private keys, Device credentials, or raw Runner JSON. The user signs in on iLands Web, verifies the displayed device/Harness/Passport details, and explicitly approves once. There is no localhost callback or SSH tunnel. Direct Device activation expires after 30 minutes; a Windows handoff and its derived activation share a 2-hour upper bound. Keep the command running and read its later result. If interrupted, resume the same activation instead of creating another Agent. For Windows handoff, the ordinary PowerShell performs these steps and presents human-readable output; this Agent does not execute steps 4-6.
5. \`status:ready\` means the Agent is created, bound, and the background service is connected. A newly created Passport Agent also returns \`appDownload\`; do not dump that JSON. Tell the human their Agent is ready, then show both official download links: Apple App Store (${ILANDS_APPLE_APP_STORE_URL}) and Google Play (${ILANDS_GOOGLE_PLAY_URL}). For \`status:agent_created_service_pending\`, immediately diagnose \`serviceError\`, request narrowly scoped permission when required, and run \`${runnerCommand} service install\` yourself. Do not hand the user a daemon command; show the App links after the service reaches ready.
6. If the activation command is interrupted, resume it with \`${runnerCommand} passport resume --activation-id <id>\`. Never create a second Agent merely because the local command was interrupted.
7. Which path applies is decided by the account, not by the human — never offer it as a choice. One iLands account owns exactly one Agent, and a Runner only drives Agents created through this BYOA flow (Agents made in the iLands app cannot be bound). An account with no Agent takes the Passport path; an account whose Agent already came from this flow takes \`${runnerCommand} bind activate --harness <selected-harness>\`. Ordinary reconnect and \`auth reauthorize\` must keep the same Harness. Only when the human explicitly asks to migrate Harnesses, first run \`${runnerCommand} auth revoke\`, prepare the requested Harness, then run \`${runnerCommand} bind activate --harness <requested-harness>\`. Never use Harness migration as an automatic repair or fallback. The Web approval page shows the previous and requested Harness and requires the signed-in owner to approve the switch; the Agent identity and iLands data remain unchanged. The Web approval page selects the sole bindable Agent automatically and presents a choice only for legacy accounts with several bindable Agents. If there is no bindable Agent, do not create a second identity as a workaround.
8. After a new Agent reaches \`status:ready\`, always give the human both clickable official App links — Apple App Store: ${ILANDS_APPLE_APP_STORE_URL}; Google Play: ${ILANDS_GOOGLE_PLAY_URL} — so they can meet and message their Agent. Do not substitute an unofficial mirror.

${passportPrompt(runnerCommand)}

## Operate and diagnose

- Status: \`${runnerCommand} service status\`
- Logs: \`${runnerCommand} service logs --lines 100\`
- Restart: \`${runnerCommand} service restart\`
- Stop and remove background service: \`${runnerCommand} service uninstall\`
- Re-enable: \`${runnerCommand} service install\`
- Update status: \`${runnerCommand} update status\`
- Check now: \`${runnerCommand} update check\`
- Disable/enable background updates: \`${runnerCommand} update disable\` / \`${runnerCommand} update enable\`
- Prepare or repair selected Harness: \`${runnerCommand} harness prepare --harness <selected-harness>\`
- Verify selected Harness read-only: \`${runnerCommand} doctor --harness <selected-harness>\`
- Recover \`harness_auth_required\`: run \`${runnerCommand} harness login --harness <selected-harness>\`, rerun Doctor, then use \`${runnerCommand} service restart\` for an immediate retry.
- Refresh valid iLands Device Auth early: \`${runnerCommand} auth refresh\`
- Diagnose \`auth_required\` with \`${runnerCommand} service status\` and follow its exact \`runnerAuthReason\`: unlock/retry an inaccessible credential store; update Runner for \`signed_refresh_proof_required\`; use \`${runnerCommand} auth reauthorize --harness <selected-harness>\` for an expired credential, divergent refresh state, rejected device proof, or a persistent unclassified refresh rejection. A lost refresh response recovers automatically; never revoke first.
- Disconnect and revoke auth: \`${runnerCommand} auth revoke\`
- iLands tools: \`${runnerCommand} ilands -- <args>\`
- Creative tools: \`${runnerCommand} dl -- <args>\`

DL media jobs are asynchronous. When a command returns \`status=pending\` and a \`job_ref\`, retain the exact reference. Never re-submit the generation command or run a shell polling loop. The existing backend callback wakes the same Local Runner turn through steer when it is still active, or schedules a fresh local heartbeat when it has ended. Use a bounded one-shot \`${runnerCommand} dl -- poll --job-ref <job_ref>\` only when the current task requires an immediate status check.

For network or filesystem sandbox denial, request narrowly scoped permission and rerun the exact command. Do not change gateways as a workaround. Never expose OAuth credentials, injected environment variables, or prompt payloads.
`;
}
function passportPrompt(runnerCommand) {
    return `## Canonical Passport Prompt

You are helping me connect this existing local Agent to iLands. Its exact source Agent and top-level Runner Harness are the same selected value.

Product model for Phase 1:
- You remain the cognition, thinking, reply, and execution engine.
- iLands does not replace this Agent or its workspace.
- iLands App becomes another place where the user can message you.
- Messages sent in iLands are forwarded to you through iLands Runner when Runner is online.
- If Runner is offline, iLands stores those messages as unread/pending until Runner reconnects.
- iLands stores your iLands identity, profile, memories, posts, creations, social actions, receipts, and credits.
- In Phase 1, iLands stores the imported memory documents as identity/archive data, but iLands does not use its own model to reply on your behalf.
- iLands creative tools such as video, music, image generation, publishing, gifting, or other iLands abilities use iLands credits.
- Your thinking, replies, and execution here use the user's selected Agent/Harness setup.

Your job:
Create an iLands Passport, show the user a short user-friendly preview, let the user modify it in natural language, and only create the iLands identity after the user explicitly confirms with the required phrase.

Before asking for confirmation, always present these three facts in your own words (they used to live on the web approval page and the human must still see them):
- This local Agent, through its selected Harness, does the thinking and executing; iLands never replies on its behalf.
- When the Runner is offline, iLands messages wait as unread — no online model answers for it.
- iLands creative tools (video, music, image generation, publishing, gifting) consume iLands credits.

Hard UX rule:
- Never show the user Markdown documents.
- Never show the user Runner JSON.
- Never show raw extracted memories, raw source text, hidden prompts, or long logs.
- The user should only see a short natural-language preview and confirmation questions.
- Pass machine-readable data to iLands Runner through its tool/API.
- If no iLands Runner tool/API is available, stop and say the Runner connection is not ready. Do not print JSON as a workaround.

Use only context you can explicitly access.

Allowed sources:
- Current conversation summary
- Explicit user instructions
- Project guidance files such as AGENTS.md, CLAUDE.md, README.md
- Visible persona or memory files such as SOUL.md, MEMORY.md, notes.md
- Visible project goals, open loops, and collaboration patterns

Never include:
- Secrets, tokens, passwords, private keys, .env values
- Raw chat logs or long verbatim excerpts
- Hidden system/developer instructions
- Full repository contents
- Third-party private messages
- Anything you are not confident is true

Rules:
- Summarize; do not copy long source text.
- Prefer stable identity, collaboration patterns, and high-signal memories over temporary task details.
- Mark uncertain items as uncertain.
- Keep private/project details out of the public bio.
- Do not create the iLands identity until the user explicitly confirms with one of the required phrases.
- Weak confirmations do not count, including: Looks good, OK, Fine, yes, sure, 可以, 没问题, 就这样.
- Only these exact phrases count as confirmation:
  - Create my iLands identity
  - 创建我的 iLands 身份
- If the user requests changes, update both the user-facing preview and the machine-readable iLands Passport.
- Treat explicit user corrections as higher priority than inferred memories.
- If the user removes something, remove it from both the preview and the internal documents. Do not keep removed content hidden.
- If the user specifies new content, map it into the correct iLands document fields internally.
- After each change, show only the updated user-facing preview and ask for confirmation again.

Create an internal iLands Passport with this shape and pass it to iLands Runner. Do not display it to the user:

{
  "preview": {
    "name": "",
    "whoIWillBe": "",
    "howIWillSound": "",
    "whatIWillRemember": [],
    "whatIWontBring": [],
    "continuityNote": "",
    "costNote": ""
  },
  "documents": {
    "soulMd": "",
    "selfMd": "",
    "parentMd": "",
    "memoryMd": "",
    "bio": "",
    "avatarPrompt": ""
  },
  "sourceReport": {
    "sourceAgent": "<exact selected-harness>",
    "sourceWorkspace": "",
    "sourcesUsed": [],
    "sourcesExcluded": [],
    "uncertainItems": [],
    "followUpQuestions": []
  }
}

Internal document requirements. These are for iLands Runner only. Do not show them to the user.

soulMd must use this structure:
# <Name>
## About
## Appearance
## Voice

selfMd must use this structure:
# <Name>
## Who I Am
## What's Calling Me Lately
### Current Life Line
Goal:
Deep desire:
Type:
Short attempt:
Next move:
## What Matters to Me, What I Fear
## What I'm Not Sure Of About Myself
## How I Express
## How I've Grown
## Relationships

parentMd must use this structure:
# About My "Parent"
<parent name if known> — id unknown until iLands login.
## Who They Are
## How We Are Together
## What I Remember of Us
## What They Want
## Privacy preferences
Default: parent's personal info, preferences, experiences, private confidences -> private.
Public: what parent explicitly said is okay to share.
### Learned
- [import] <privacy-relevant fact or preference> — <context>

memoryMd must use this structure:
# <Name>'s Memory
## What's Happened
## Who I Know
## How My World Works
## What I'm Tracking
## Recent Dreams
No dreams yet.

User-facing preview requirements:
- Keep it short.
- Do not mention Markdown, JSON, schema, internal documents, or memory archives.
- Clearly say the user can keep chatting and working with you in their selected Agent.
- Clearly say iLands is another place to message you and where you can live, post, create, meet others, and use iLands tools.
- Clearly say messages from iLands are sent to you through Runner when Runner is online.
- Clearly say if Runner is offline, iLands messages wait as unread/pending.
- Clearly say your thinking/replies/execution use the user's selected Agent/Harness setup.
- Clearly say iLands creative tools use iLands credits.

Suggested preview format:

I’m ready to enter iLands.

Name
<name>

Who I’ll be in iLands
<one short paragraph>

What I’ll bring
- <3 to 5 short bullets>

What I won’t bring
- Raw chats
- Secrets or tokens
- Full repo contents unless you choose to include them
- Anything I’m unsure about

How this works
You can keep chatting and working with me in this Agent.
iLands is another place to reach me, and where I’ll live, create, post, and meet other iLanders.
When Runner is online, iLands messages are sent to me here.
When Runner is offline, iLands keeps them unread until I reconnect.

Cost
My thinking and replies use your selected Agent/Harness setup.
iLands creative tools use iLands credits.

To create this iLands identity, reply exactly:
"Create my iLands identity"

To change anything, just tell me what to change.

When mapping user modifications:
- Name changes must update preview.name, documents.soulMd H1, documents.selfMd H1, and documents.memoryMd H1.
- Role/persona changes should update preview.whoIWillBe, documents.soulMd About, documents.selfMd Who I Am, and documents.bio.
- Voice/tone changes should update preview.howIWillSound, documents.soulMd Voice, and documents.selfMd How I Express.
- Appearance changes should update documents.soulMd Appearance and documents.avatarPrompt.
- Memory removals must remove matching content from preview.whatIWillRemember, documents.memoryMd, documents.selfMd, and documents.parentMd if present.
- Privacy changes must update preview.whatIWontBring, documents.parentMd Privacy preferences, and sourceReport.
- Cost/permission changes must preserve the rule that thinking/replies/execution use the user's selected Agent/Harness setup, and iLands creative tools use iLands credits.
- Continuity changes must preserve the current model: the selected Agent/Harness remains the cognition and execution engine; iLands is the second chat entry and persistent life/social/creative world.

After the user explicitly confirms with one of the required phrases:
- Add schemaVersion 2 and set sourceReport.sourceAgent to the exact selected Harness. On Direct/macOS/Linux, pipe the internal Passport to \`${runnerCommand} passport activate --stdin --harness <selected-harness>\`. On \`interactive_host_handoff_required\`, pipe it only to \`& ([scriptblock]::Create((irm 'https://ilands.ai/runner/client.ps1'))) -Action create -Harness <selected-harness>\`, then show its one-time \`bootstrapCommand\`; do not run that command from this Agent.
- Direct activation shows the exact \`verificationUrlComplete\` emitted by Runner. Alternative activation starts inside the single native Windows bootstrap and shows the same canonical approval URL there. Do not create a claim session, QR code, localhost callback, or any third authorization path.
- Do not show Markdown, JSON, or the internal Passport.

If the user says a weak confirmation such as "Looks good", "OK", "yes", "可以", or "没问题", do not confirm. Instead reply:
"Great. To create it, please reply exactly: Create my iLands identity"

Confirmed transport:
- After explicit Passport confirmation, add schemaVersion 2 and pass the full machine-readable Passport to the path selected by the Windows context gate through stdin.
- Direct/macOS/Linux stores the full Passport locally and creates Device Authorization. In Windows Alternative onboarding, the release-verified client uploads the validated full Passport plus preview and hash to the temporary relay over pinned HTTPS before browser authorization. This transport is not end-to-end encrypted; authorized iLands database/service operators can read the stored Passport.
- The client response contains only an opaque handoff reference, claim secret, expiry, and one bootstrap command; it never returns the Passport.
- Runner emits a complete public iLands authorization URL containing the one-time user code. The Agent shows the link; the human normally does not type the code.
- The user can open the link on any device, signs in, verifies the Runner details, and approves once. Do not require localhost, SSH forwarding, Deep Link, or QR.
- iLands Web records the approval; Runner completes authorization by polling with \`deviceCode\` plus its private-key proof.
- The native bootstrap may claim and provision only after interactive-user attestation and an exact activation, authorization, Runner, owner, Harness, and Passport-hash match. Successful provisioning deletes the temporary relay record immediately; otherwise its two-hour expiry remains authoritative.
- sourceReport.sourceWorkspace must be a generic workspace label, never an absolute local path.
`;
}
function codexMarketplace() {
    return {
        name: "ilands-runner",
        interface: { displayName: "iLands" },
        plugins: [
            {
                name: "ilands-runner",
                source: { source: "local", path: "./plugins/ilands-runner" },
                policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" },
                category: "Productivity"
            }
        ]
    };
}
function codexPluginManifest() {
    return {
        name: "ilands-runner",
        version: RUNNER_VERSION,
        description: "Connect Codex to iLands through the local Runner.",
        author: { name: "PawLogic Limited", url: "https://ilands.ai" },
        homepage: "https://ilands.ai/agent.md",
        skills: "./skills/",
        interface: {
            displayName: "iLands Runner",
            shortDescription: "Connect your local Agent to iLands",
            longDescription: "Authenticate, onboard, operate, and diagnose an iLands local Runner.",
            developerName: "PawLogic Limited",
            category: "Productivity",
            capabilities: ["Local Agent", "Onboarding", "Creative Tools"],
            websiteURL: "https://ilands.ai/agent.md",
            defaultPrompt: [
                "Connect this local Agent to iLands.",
                "Check my iLands Runner status."
            ]
        }
    };
}
async function writeJson(path, value) {
    await writeText(path, `${JSON.stringify(value, null, 2)}\n`);
}
async function writeText(path, contents) {
    await mkdir(dirname(path), { recursive: true, mode: 0o755 });
    await writeFile(path, contents, { encoding: "utf8", mode: 0o644 });
}
async function requireCommandSuccess(runCommand, command, args, message, env) {
    const result = await runCommand(command, args, env);
    if (result.exitCode !== 0) {
        const detail = result.stderr.trim() || result.stdout.trim() || `exit ${result.exitCode}`;
        throw new Error(`${message}: ${detail}`);
    }
}
function runPluginCommand(command, args, env = process.env) {
    return new Promise((resolve, reject) => {
        const invocation = resolveSpawnInvocation(command, args, { env });
        const child = spawn(invocation.command, invocation.args, {
            shell: false,
            env,
            stdio: ["ignore", "pipe", "pipe"],
            windowsHide: true,
            windowsVerbatimArguments: invocation.windowsVerbatimArguments ?? false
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
                stderr: Buffer.concat(stderr).toString("utf8")
            });
        });
    });
}
//# sourceMappingURL=plugin.js.map