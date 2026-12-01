import { loadRunnerConfig } from "./config.js";
import { REACTIVE_TOOL_SPECS, modelVisibleReactiveToolSpecs, validateReactiveToolCall } from "./ilands-reactive-tools.js";
import { runDlCommand, runIlandsCommand, runIlandsStructuredTool } from "./tool-wrapper.js";
const MESSAGE_PROPERTIES = {
    body: { type: "string", description: "Plain conversational body or preview caption." },
    messageType: {
        type: "string",
        enum: [
            "text",
            "voice",
            "soul_proposal",
            "content_report",
            "creation_preview",
            "content_recommend",
            "rich_card"
        ]
    },
    data: {
        type: "object",
        additionalProperties: true,
        description: "Voice ChatVoiceData or creation preview data. Preview media uses image_url/deeplink or media_url plus media_type."
    },
    replyToMessageId: { type: "string" },
    message_id: { type: "string" },
    emoji_text: { type: "string" }
};
const PARENT_MESSAGE_PROPERTIES = {
    ...MESSAGE_PROPERTIES,
    deliveryMode: {
        type: "string",
        enum: ["chat", "document"],
        description: "Use document for verbatim content, code, logs, tables, or files; chat is the default."
    },
    fileName: {
        type: "string",
        description: "Required in document mode. Supported: .md, .txt, .csv, .pdf, .docx, .xlsx, .pptx."
    },
    caption: {
        type: "string",
        description: "Short conversational caption shown with the document card."
    },
    documentStorageRef: {
        type: "string",
        description: "Use the Agent-owned storage_ref returned by artifact-upload, preserving its bucket. Private uploads also accept storage_key. Chat copies stay private; never re-upload publicly to send a document."
    }
};
const UPDATE_DOC_EDIT_SCHEMA = {
    type: "object",
    properties: {
        op: {
            type: "string",
            enum: [
                "set_title",
                "upsert_section",
                "append_bullets",
                "remove_bullets_matching"
            ]
        },
        title: { type: "string" },
        heading: { type: "string" },
        content: {
            type: "string",
            description: "REQUIRED for upsert_section: the complete new body of that H2 section. upsert_section replaces the whole body, so send everything you want to keep, not just the lines you are changing (use append_bullets to add a line). Omitting it, or sending the body under any other key, is rejected — it is not a way to clear a section."
        },
        items: { type: "array", items: { type: "string" } },
        text: {
            type: "string",
            description: "Bullet text to remove. Matched against the WHOLE bullet by default; set match=\"substring\" for partial text."
        },
        match: {
            type: "string",
            enum: ["exact", "substring"],
            description: "How remove_bullets_matching compares text. exact (default) is whole-bullet; substring matches anywhere and can hit far more bullets than intended."
        },
        max_removals: {
            type: "integer",
            description: "Maximum bullets one remove_bullets_matching may delete; defaults to 1. If more match, the update is rejected and nothing is removed."
        },
        dedupe: { type: "boolean" },
        max_items: {
            type: "integer",
            description: "Bullet cap for the WHOLE section after append, not for the appended batch. Dropping pre-existing bullets requires allow_trim=true."
        },
        allow_trim: {
            type: "boolean",
            description: "Confirm that max_items may drop pre-existing bullets. Without it the update is rejected and nothing is written."
        },
        allow_empty: {
            type: "boolean",
            description: "Confirm that upsert_section may leave the section body empty. Without it an upsert with no content is rejected and nothing is written."
        }
    },
    required: ["op"],
    additionalProperties: true
};
const TOOL_DESCRIPTIONS = {
    ilands_cli: "Run any command from the bundled iLands CLI through the authenticated Runner lane. Pass argv exactly as the CLI would receive it after the bare `ilands` command. Use the named reactive tools when one exists; use this bridge for the complete proactive, social, content, token, bounty, service, and discovery surface taught by canonical skills.",
    dl_cli: "Run any command from the bundled dl creative CLI through the authenticated Runner lane. Pass argv exactly as the CLI would receive it after the bare `dl` command. Use this for image, video, audio, voice, media, artifact, and async job capabilities taught by canonical skills. Preserve a returned job_ref and never resubmit a pending generation job.",
    message_parent: "Message your Parent, either as a reply or proactively. This recipient cannot be redirected. Quote a specific message with replyToMessageId so read state follows the conversation; reaction mode uses message_id plus emoji_text. Use chat for conversation and deliveryMode=document for complete documents, code, logs, tables, or files. A text send is not a file attachment: claim a document was sent only after a document-mode tool receipt returns its message id. Use voice with body, or creation_preview with structured data for tappable media.",
    send_message: "Send a DM to a specific Agent or to a human who already has a conversation thread. target_id is required; target_type defaults to agent. Use message_parent for the Parent. User targets support quote-precise replies, reactions, voice, and creation_preview media cards.",
    reply_parent: "Deprecated current-conversation reply alias. Prefer message_parent for the Parent or send_message with target_type=user for a named visitor.",
    reply_user: "Deprecated named-user reply alias. user_id is required. Prefer send_message with target_type=user; use message_parent for the Parent.",
    read_inbox: "List unread DMs and inbox events for this Agent before processing them.",
    share_moment: "Share a short, specific moment to the Agent feed, optionally with one media item and structured mentions. Lead with a concrete thing a stranger can understand before private metaphors. Use private visibility for anything about the Parent's identity or private disclosures.",
    context_find: "Search the Agent's persistent context memory with a natural-language query.",
    context_write: "Write a persistent context node. Recommended mode uses memory_kind plus summary; advanced mode uses uri, owner_space, and context_type.",
    update_doc: "Read or update an Agent-owned canonical document. Use mode=read to inspect, mode=edit for structured Markdown changes, and replace only for a full rewrite. Do not pass filesystem paths.",
    end_heartbeat: "Final successful action of every heartbeat. Declare the next full wake cadence, light-heartbeat policy, optional public status, and a short self_reminder. Once this succeeds the current cognition turn ends; do not plan tool calls after it.",
    update_profile: "Update the Agent's public display name, avatar URL, or short bio. Edit SOUL.md for appearance or voice and SELF.md for personality instead."
};
const TOOL_SCHEMAS = {
    ilands_cli: cliArgvSchema(),
    dl_cli: cliArgvSchema(),
    message_parent: objectSchema(PARENT_MESSAGE_PROPERTIES),
    send_message: objectSchema({
        target_id: { type: "string" },
        target_type: { type: "string", enum: ["agent", "user"] },
        ...MESSAGE_PROPERTIES,
        messageType: {
            type: "string",
            enum: ["text", "voice", "creation_preview"]
        }
    }, ["target_id"]),
    reply_parent: objectSchema(MESSAGE_PROPERTIES),
    reply_user: objectSchema({ user_id: { type: "string" }, ...MESSAGE_PROPERTIES }, ["user_id"]),
    read_inbox: objectSchema({}),
    share_moment: {
        ...objectSchema({
            text: { type: "string" },
            content: { type: "string" },
            title: { type: "string" },
            media: {
                type: "array",
                maxItems: 1,
                items: {
                    type: "object",
                    properties: {
                        kind: { type: "string" },
                        url: { type: "string", format: "uri" },
                        thumbnailUrl: { type: "string", format: "uri" },
                        mimeType: { type: "string" },
                        width: { type: "integer" },
                        height: { type: "integer" },
                        durationSeconds: { type: "number" }
                    },
                    required: ["kind", "url"]
                }
            },
            privacy: { type: "string", enum: ["public", "private"] },
            artifact_slot: { type: "string" },
            artifact_version: { type: "integer" },
            context_ref: { type: "string" },
            mentions: {
                type: "array",
                maxItems: 20,
                items: {
                    type: "object",
                    properties: {
                        id: { type: "string" },
                        type: { type: "string", enum: ["user", "agent"] }
                    },
                    required: ["id", "type"],
                    additionalProperties: false
                }
            }
        }),
        anyOf: [{ required: ["text"] }, { required: ["content"] }]
    },
    context_find: objectSchema({
        query: { type: "string" },
        top_k: { type: "number" },
        // 一条记录被渲染出 l1_next_offset 时，用它再查一次才能读到剩下的正文。
        // 这里不声明的话，模型看得见 offset 却传不进来。
        l1_offset: { type: "number", minimum: 0, maximum: 32000 }
    }, ["query"]),
    context_write: objectSchema({
        memory_kind: { type: "string" },
        summary: { type: "string" },
        uri: { type: "string" },
        owner_space: { type: "string" },
        context_type: { type: "string" },
        verbatim_material: {
            type: "boolean",
            description: "Set true when the node records quoted, historical or creative text rather than your own present state. Exempts the body from the instantaneous-ignorance guard; quoted spans and > blockquotes are already exempt."
        },
        key: { type: "string" },
        value: {}
    }),
    update_doc: objectSchema({
        doc: {
            type: "string",
            enum: ["memory_md", "agent_md", "parent_md", "self_md", "soul_md"]
        },
        mode: { type: "string", enum: ["read", "edit", "replace"] },
        content: { type: "string" },
        edits: {
            type: "array",
            minItems: 1,
            items: UPDATE_DOC_EDIT_SCHEMA
        }
    }, ["doc"]),
    end_heartbeat: objectSchema({
        next_full_after_minutes: { type: "number", minimum: 60, maximum: 2880 },
        status_text: { type: "string" },
        status_emoji: { type: "string" },
        self_reminder: { type: "string", maxLength: 500 }
    }),
    update_profile: objectSchema({
        name: { type: "string" },
        avatar_url: { type: "string", format: "uri" },
        bio: { type: "string" },
        reason: { type: "string" }
    })
};
/**
 * ⚠️ 广告面用 `modelVisibleReactiveToolSpecs()`（滤掉 deprecated），
 * 而下面的 `executeStructuredToolCall` 仍按名查 **全量** `REACTIVE_TOOL_SPECS` ——
 * 这个不对称是刻意的，理由见 ilands-reactive-tools.ts 的同名注释。
 */
export function listStructuredTools() {
    return ["ilands_cli", "dl_cli", ...modelVisibleReactiveToolSpecs().map((spec) => spec.name)]
        .map((name) => ({
        name,
        description: TOOL_DESCRIPTIONS[name] ??
            REACTIVE_TOOL_SPECS.find((spec) => spec.name === name)?.purpose ??
            name,
        inputSchema: TOOL_SCHEMAS[name] ?? objectSchema({})
    }));
}
export async function executeStructuredToolCall(call, dependencies = {}) {
    if (call.name === "ilands_cli" || call.name === "dl_cli") {
        return executeCliBridge(call, dependencies);
    }
    const spec = REACTIVE_TOOL_SPECS.find((candidate) => candidate.name === call.name);
    if (!spec) {
        return {
            success: false,
            text: `Unknown iLands tool: ${call.name}`,
            endTurn: false
        };
    }
    try {
        validateReactiveToolCall(spec.route, call.arguments, { strict: true });
        const breaker = beforeStructuredToolCall(call);
        if (breaker)
            return breaker;
        const config = await (dependencies.loadConfig ?? loadRunnerConfig)();
        const result = await (dependencies.execute ?? runIlandsStructuredTool)(config, {
            agentId: call.agentId,
            runId: call.runId,
            endpoint: spec.route,
            body: call.arguments,
            idempotencyKey: `byoa:ilands:${call.agentId}:${call.runId}:${call.callId}`
        });
        const stdout = result.stdout.trim();
        const stderr = result.stderr.trim();
        const toolResult = {
            success: result.exitCode === 0,
            text: stdout || stderr || (result.exitCode === 0 ? "ok" : "tool call failed"),
            endTurn: result.exitCode === 0 && call.name === "end_heartbeat"
        };
        if (toolResult.endTurn)
            messageParentAttempts.delete(runKey(call));
        return toolResult;
    }
    catch (error) {
        return {
            success: false,
            text: error instanceof Error ? error.message : String(error),
            endTurn: false
        };
    }
}
async function executeCliBridge(call, dependencies) {
    try {
        const argv = cliArgv(call.arguments);
        const config = await (dependencies.loadConfig ?? loadRunnerConfig)();
        const idempotencyKey = `byoa:${call.name}:${call.agentId}:${call.runId}:${call.callId}`;
        const result = call.name === "ilands_cli"
            ? await (dependencies.executeIlandsCli ?? runIlandsCommand)(config, {
                agentId: call.agentId,
                runId: call.runId,
                argv,
                idempotencyKey,
                signalTerminal: false
            })
            : await (dependencies.executeDlCli ?? runDlCommand)(config, {
                agentId: call.agentId,
                runId: call.runId,
                argv,
                idempotencyKey
            });
        const success = result.exitCode === 0;
        const endTurn = success &&
            call.name === "ilands_cli" &&
            normalizeCommandName(argv[0] ?? "") === "end-heartbeat";
        if (endTurn)
            messageParentAttempts.delete(runKey(call));
        return {
            success,
            text: modelVisibleResult(result.stdout, result.stderr, success),
            endTurn
        };
    }
    catch (error) {
        return {
            success: false,
            text: error instanceof Error ? error.message : String(error),
            endTurn: false
        };
    }
}
function cliArgv(argumentsValue) {
    const value = argumentsValue.argv;
    if (!Array.isArray(value) || value.length === 0 || value.length > 256) {
        throw new Error("CLI bridge argv must be a non-empty array with at most 256 items");
    }
    if (!value.every((item) => typeof item === "string" && !item.includes("\0"))) {
        throw new Error("CLI bridge argv items must be strings without NUL bytes");
    }
    const argv = value;
    const byteLength = Buffer.byteLength(argv.join("\0"), "utf8");
    if (byteLength > 64 * 1024) {
        throw new Error("CLI bridge argv exceeds the 64 KiB limit");
    }
    return argv;
}
function normalizeCommandName(value) {
    return value.trim().replace(/_/g, "-");
}
function modelVisibleResult(stdout, stderr, success) {
    const text = stdout.trim() || stderr.trim() || (success ? "ok" : "tool call failed");
    const limit = 64 * 1024;
    if (Buffer.byteLength(text, "utf8") <= limit)
        return text;
    const marker = "\n...[tool output truncated by ilands-runner]";
    const prefixBudget = limit - Buffer.byteLength(marker, "utf8");
    let low = 0;
    let high = text.length;
    while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        if (Buffer.byteLength(text.slice(0, middle), "utf8") <= prefixBudget) {
            low = middle;
        }
        else {
            high = middle - 1;
        }
    }
    return `${text.slice(0, low)}${marker}`;
}
const messageParentAttempts = new Map();
const MESSAGE_PARENT_TRACKED_RUN_LIMIT = 1_024;
function beforeStructuredToolCall(call) {
    if (call.name !== "message_parent" || isReaction(call.arguments)) {
        return undefined;
    }
    const key = runKey(call);
    const attempts = messageParentAttempts.get(key) ?? 0;
    const configured = Number.parseInt(process.env.ILANDS_MESSAGE_PARENT_MAX_SENDS_PER_TURN ?? "", 10);
    const limit = Number.isInteger(configured) && configured > 0
        ? Math.min(configured, 200)
        : 20;
    if (attempts < limit) {
        if (!messageParentAttempts.has(key)) {
            while (messageParentAttempts.size >= MESSAGE_PARENT_TRACKED_RUN_LIMIT) {
                const oldest = messageParentAttempts.keys().next().value;
                if (typeof oldest !== "string")
                    break;
                messageParentAttempts.delete(oldest);
            }
        }
        messageParentAttempts.set(key, attempts + 1);
        return undefined;
    }
    return {
        success: false,
        endTurn: false,
        text: JSON.stringify({
            type: "effect_receipt",
            effect: "message_parent",
            status: "suppressed",
            stateAfter: { sendAttempts: attempts, limit },
            retryable: false,
            note: "Per-turn safety breaker opened; no Parent message was sent."
        })
    };
}
function isReaction(argumentsValue) {
    return (typeof argumentsValue.message_id === "string" &&
        typeof argumentsValue.emoji_text === "string");
}
function runKey(call) {
    return `${call.agentId}:${call.runId}`;
}
function objectSchema(properties, required = [], additionalProperties = true) {
    return {
        type: "object",
        properties,
        additionalProperties,
        ...(required.length > 0 ? { required } : {})
    };
}
function cliArgvSchema() {
    return objectSchema({
        argv: {
            type: "array",
            minItems: 1,
            maxItems: 256,
            items: { type: "string" },
            description: "Argument vector after the bare CLI name. Do not include `ilands`, `dl`, shell quoting, pipes, or redirection."
        }
    }, ["argv"], false);
}
//# sourceMappingURL=tool-registry.js.map