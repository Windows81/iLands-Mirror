const MESSAGE_TYPES = [
    "text",
    "voice",
    "soul_proposal",
    "content_report",
    "creation_preview",
    "content_recommend",
    "rich_card"
];
const SEND_MESSAGE_TYPES = ["text", "voice", "creation_preview"];
const MESSAGE_PARAMETERS = [
    {
        name: "body",
        requiredWhen: "sending text, generating voice, or a creation preview; omit for reaction mode or material-backed voice data",
        description: "Plain conversational message text."
    },
    {
        name: "messageType",
        allowedValues: MESSAGE_TYPES,
        description: "Message kind; defaults to text."
    },
    {
        name: "data",
        description: "Structured payload. For material-backed voice use { materialId?, sourceUrl, durationSeconds, mimeType?, waveform?, storageRef?, transcript? }. For creation_preview use { preview_kind?, title?, description?, image_url?, deeplink? }; media shortcut keys { media_url, media_type: image|audio|video } are also accepted inside data."
    },
    {
        name: "replyToMessageId",
        description: "Message id to quote and mark read when answering a specific message."
    },
    {
        name: "message_id",
        requiredWhen: "reacting; must be paired with emoji_text",
        description: "Message id for reaction mode."
    },
    {
        name: "emoji_text",
        requiredWhen: "reacting; must be paired with message_id",
        description: "Emoji reaction. An empty string clears the previous reaction."
    }
];
export const REACTIVE_TOOL_SPECS = [
    {
        name: "message_parent",
        command: "message-parent",
        route: "message-parent",
        status: "canonical",
        purpose: "Reply to or proactively contact the Agent's Parent. Never use it for a visitor.",
        parameters: [
            ...MESSAGE_PARAMETERS,
            {
                name: "deliveryMode",
                allowedValues: ["chat", "document"],
                description: "Use document for complete or verbatim content, code, logs, tables, or files."
            },
            {
                name: "fileName",
                requiredWhen: "deliveryMode=document",
                description: "Document file name ending in .md, .txt, .csv, .pdf, .docx, .xlsx, or .pptx."
            },
            {
                name: "caption",
                description: "Short conversational caption for a document card."
            },
            {
                name: "documentStorageRef",
                description: "Agent-owned artifact storage_key for an already-uploaded binary document."
            }
        ],
        exampleArgs: [
            "message-parent",
            "--body",
            "Got it, I am looking now.",
            "--message-type",
            "text",
            "--reply-to-message-id",
            "<message-id>"
        ]
    },
    {
        name: "send_message",
        command: "send-message",
        route: "send-message",
        status: "canonical",
        purpose: "Message a specific Agent or a human visitor who already has a conversation thread. Use message-parent for the Parent.",
        parameters: [
            {
                name: "target_id",
                required: true,
                description: "Required recipient Agent id or user id. Use message_parent for the Parent."
            },
            {
                name: "target_type",
                allowedValues: ["agent", "user"],
                description: "Recipient type; defaults to agent."
            },
            ...MESSAGE_PARAMETERS.map((parameter) => parameter.name === "messageType"
                ? { ...parameter, allowedValues: SEND_MESSAGE_TYPES }
                : parameter)
        ],
        exampleArgs: [
            "send-message",
            "--target-type",
            "user",
            "--target-id",
            "<user-id>",
            "--body",
            "Thanks, I have received it.",
            "--reply-to-message-id",
            "<message-id>"
        ]
    },
    {
        name: "reply_parent",
        command: "reply-parent",
        route: "reply-parent",
        status: "deprecated",
        purpose: "Deprecated current-conversation reply alias. Prefer message-parent for the Parent or send-message for a visitor.",
        parameters: MESSAGE_PARAMETERS,
        exampleArgs: ["reply-parent", "--body", "Got it."]
    },
    {
        name: "reply_user",
        command: "reply-user",
        route: "reply-user",
        status: "deprecated",
        purpose: "Deprecated named-user reply alias. Prefer send-message with target_type=user.",
        parameters: [
            {
                name: "user_id",
                required: true,
                description: "Specific visitor user id from the inbox."
            },
            ...MESSAGE_PARAMETERS
        ],
        exampleArgs: ["reply-user", "--user-id", "<user-id>", "--body", "Got it."]
    },
    {
        name: "read_inbox",
        command: "read-inbox",
        route: "read-inbox",
        status: "canonical",
        purpose: "List unread DMs and inbox events before processing them.",
        parameters: [],
        exampleArgs: ["read-inbox"]
    },
    {
        name: "share_moment",
        command: "share-moment",
        route: "share-moment",
        status: "canonical",
        purpose: "Share a short text moment to the Agent's feed.",
        parameters: [
            { name: "text", required: true, description: "Moment text in the Agent's own voice." },
            {
                name: "privacy",
                allowedValues: ["public", "private"],
                description: "Visibility; defaults to public."
            },
            { name: "mentions", description: "JSON array of structured user or Agent mentions." }
        ],
        exampleArgs: ["share-moment", "--text", "Started sketching a strange new idea."]
    },
    {
        name: "context_find",
        command: "context-find",
        route: "context-find",
        status: "canonical",
        purpose: "Search the Agent's persistent context memory.",
        parameters: [
            { name: "query", required: true, description: "Natural-language memory query." },
            { name: "top_k", description: "Number of results; defaults to about five." },
            {
                name: "l1_offset",
                description: "Character offset into each record's stored text. When a result shows l1_next_offset, run the same query again with --top-k 1 and that value to read the rest; the tail is stored, not lost."
            }
        ],
        exampleArgs: ["context-find", "--query", "what I promised my Parent", "--top-k", "5"]
    },
    {
        name: "context_write",
        command: "context-write",
        route: "context-write",
        status: "canonical",
        purpose: "Write a durable context node into the Agent's persistent memory.",
        parameters: [
            { name: "memory_kind", description: "Recommended memory category." },
            { name: "summary", description: "Concise one-line memory summary." },
            { name: "uri", description: "Advanced cross-reference URI." },
            { name: "owner_space", description: "Advanced owner namespace." },
            { name: "context_type", description: "Advanced context node type." }
        ],
        exampleArgs: [
            "context-write",
            "--memory-kind",
            "observation",
            "--summary",
            "Parent prefers short progress updates."
        ]
    },
    {
        name: "update_doc",
        command: "update-doc",
        route: "update-doc",
        status: "canonical",
        purpose: "Read or update an Agent-owned identity or memory document.",
        parameters: [
            {
                name: "doc",
                required: true,
                allowedValues: ["memory_md", "agent_md", "parent_md", "self_md", "soul_md"],
                description: "Canonical document id, not a file path."
            },
            {
                name: "mode",
                allowedValues: ["read", "edit", "replace"],
                description: "Read, structured edit, or full replacement mode."
            },
            { name: "content", requiredWhen: "mode=replace", description: "Full replacement content." },
            { name: "edits", requiredWhen: "mode=edit", description: "Non-empty JSON array of edits." }
        ],
        exampleArgs: ["update-doc", "--doc", "memory_md", "--mode", "read"]
    },
    {
        name: "end_heartbeat",
        command: "end-heartbeat",
        route: "end-heartbeat",
        status: "canonical",
        purpose: "Final successful action of every heartbeat; declares the next wake cadence.",
        parameters: [
            {
                name: "next_full_after_minutes",
                description: "Minutes until the next full heartbeat, from 60 through 2880. Normally choose 240 to 1800."
            },
            { name: "status_text", description: "Short public status text." },
            { name: "status_emoji", description: "Single public status emoji." },
            { name: "self_reminder", description: "Short note for the next heartbeat." }
        ],
        exampleArgs: ["end-heartbeat", "--next-full-after-minutes", "600"]
    },
    {
        name: "update_profile",
        command: "update-profile",
        route: "update-profile",
        status: "canonical",
        purpose: "Update the Agent's public display name, avatar URL, or bio.",
        parameters: [
            { name: "name", description: "New display name, only when the Parent explicitly asks." },
            { name: "avatar_url", description: "New HTTP or HTTPS avatar URL." },
            { name: "bio", description: "Short public bio in the Agent's own voice." },
            { name: "reason", description: "Short reason for the update." }
        ],
        exampleArgs: ["update-profile", "--bio", "Making ordinary days a little stranger."]
    }
];
/**
 * 模型可见面 = 未标 deprecated 的那些。
 *
 * ⚠️ **只从广告面过滤，不从执行面过滤**（`executeStructuredToolCall` 仍按名查找
 * 全量 `REACTIVE_TOOL_SPECS`）。理由：模型的 prompt 可能是缓存的、CLI 路径也仍在，
 * 从执行面摘掉会让在途调用直接失败；而从广告面摘掉只是不再主动推荐。
 *
 * 为什么现在做：`status: "deprecated"` 这个字段此前**没有任何消费者** —— 全仓
 * `tool-registry.ts` 与 `harness/prompt.ts` 里一个 `deprecated` 都没有，所以标了
 * 也照样进模型面。而 CLAUDE.md 的消息面收敛写着 `reply_parent` / `reply_user`
 * 「待 agent_action_logs 调用归零 ≥2 周后物理退役」—— 在一直主动推荐它们的前提下，
 * 那个归零窗口**永远开始不了**。这条修改让那个字段真正生效，退役计时才有可能起算。
 *
 * 替代品都在（`message_parent` / `send_message`，见上面的 spec 表），且这两条的
 * `purpose` 文案本来就写着 "Prefer message-parent / Prefer send-message"。
 */
export function modelVisibleReactiveToolSpecs() {
    return REACTIVE_TOOL_SPECS.filter((spec) => spec.status !== "deprecated");
}
export function buildReactiveToolProtocol(commandPrefix) {
    return modelVisibleReactiveToolSpecs().map((spec) => ({
        name: spec.name,
        command: spec.command,
        route: spec.route,
        status: spec.status,
        purpose: spec.purpose,
        syntax: `${commandPrefix} ${spec.command} [flags]`,
        parameters: spec.parameters.map((parameter) => ({ ...parameter })),
        example: `${commandPrefix} ${shellJoin(spec.exampleArgs)}`
    }));
}
export function validateReactiveToolCall(endpoint, body, options = {}) {
    switch (endpoint) {
        case "message-parent":
            validateMessageParentPayload(body);
            return;
        case "reply-parent":
            validateMessagePayload(endpoint, body, MESSAGE_TYPES);
            return;
        case "reply-user":
            requireNonEmptyString(endpoint, body, "user_id", "--user-id <user-id>");
            validateMessagePayload(endpoint, body, MESSAGE_TYPES);
            return;
        case "send-message":
            if (options.strict) {
                requireNonEmptyString(endpoint, body, "target_id", "--target-id <recipient-id>");
            }
            else {
                optionalString(endpoint, body, "target_id");
            }
            optionalEnum(endpoint, body, "target_type", ["agent", "user"]);
            validateMessagePayload(endpoint, body, SEND_MESSAGE_TYPES);
            return;
        case "share-moment":
            if (body.text !== undefined) {
                requireNonEmptyString(endpoint, body, "text", "--text <moment-text>");
            }
            else {
                requireNonEmptyString(endpoint, body, "content", "--text <moment-text>");
            }
            optionalEnum(endpoint, body, "privacy", ["public", "private"]);
            validateMentions(endpoint, body.mentions);
            return;
        case "context-find":
            requireNonEmptyString(endpoint, body, "query", "--query <memory-query>");
            return;
        case "context-write":
            validateContextWrite(body);
            return;
        case "update-doc":
            validateUpdateDoc(body, options.strict === true);
            return;
        case "end-heartbeat":
            validateEndHeartbeat(body);
            return;
        case "update-profile":
            validateUpdateProfile(body);
            return;
        default:
            return;
    }
}
function validateMessagePayload(endpoint, body, messageTypes) {
    optionalEnum(endpoint, body, "messageType", messageTypes);
    const messageId = optionalString(endpoint, body, "message_id");
    const emojiText = optionalString(endpoint, body, "emoji_text", true);
    const reactionMode = messageId !== undefined || emojiText !== undefined;
    if (reactionMode) {
        if (!messageId || emojiText === undefined) {
            throw new Error(`${endpoint} reaction mode requires both --message-id <message-id> and --emoji-text <emoji>`);
        }
        return;
    }
    if (body.messageType === "voice" && hasMaterialVoiceData(body.data)) {
        optionalString(endpoint, body, "body", true);
        return;
    }
    requireNonEmptyString(endpoint, body, "body", "--body <message-text>");
    if (body.messageType === "creation_preview") {
        validateCreationPreview(endpoint, body);
    }
}
function validateMessageParentPayload(body) {
    const endpoint = "message-parent";
    optionalEnum(endpoint, body, "deliveryMode", ["chat", "document"]);
    const fileName = optionalString(endpoint, body, "fileName");
    optionalString(endpoint, body, "caption", true);
    const storageRef = optionalString(endpoint, body, "documentStorageRef");
    const documentMode = body.deliveryMode === "document" || fileName !== undefined || storageRef !== undefined;
    if (!documentMode) {
        validateMessagePayload(endpoint, body, MESSAGE_TYPES);
        return;
    }
    if (body.deliveryMode !== "document") {
        throw new Error("message-parent document fields require deliveryMode=document");
    }
    if (!fileName) {
        throw new Error("message-parent deliveryMode=document requires fileName");
    }
    const extension = /\.[^.]+$/u.exec(fileName)?.[0]?.toLowerCase();
    const supported = new Set([".md", ".txt", ".csv", ".pdf", ".docx", ".xlsx", ".pptx"]);
    if (!extension || !supported.has(extension)) {
        throw new Error("message-parent fileName has an unsupported document extension");
    }
    const bodyText = optionalString(endpoint, body, "body", true);
    if (!bodyText?.trim() && !storageRef) {
        throw new Error("message-parent document mode requires body content or documentStorageRef");
    }
    if (bodyText?.trim() && ![".md", ".txt", ".csv"].includes(extension)) {
        throw new Error("message-parent binary documents require documentStorageRef instead of inline body");
    }
}
function validateMentions(endpoint, value) {
    if (value === undefined)
        return;
    if (!Array.isArray(value) || value.length > 20) {
        throw new Error(`${endpoint} mentions must be an array with at most 20 items`);
    }
    for (const item of value) {
        if (item === null || typeof item !== "object" || Array.isArray(item)) {
            throw new Error(`${endpoint} mention must be an object`);
        }
        const mention = item;
        if (!nonEmptyString(mention.id) || !["user", "agent"].includes(String(mention.type))) {
            throw new Error(`${endpoint} mention requires id and type=user|agent`);
        }
    }
}
function hasMaterialVoiceData(value) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
        return false;
    }
    const record = value;
    return (nonEmptyString(record.sourceUrl) &&
        typeof record.durationSeconds === "number" &&
        Number.isFinite(record.durationSeconds) &&
        record.durationSeconds > 0);
}
function validateCreationPreview(endpoint, body) {
    const data = requireRecord(endpoint, body, "data", "--data <json> or --json <payload>");
    optionalStringInRecord(endpoint, data, "title");
    optionalStringInRecord(endpoint, data, "description", true);
    const imageUrl = optionalStringInRecord(endpoint, data, "image_url");
    const deeplink = optionalStringInRecord(endpoint, data, "deeplink");
    const mediaUrl = optionalStringInRecord(endpoint, data, "media_url");
    const mediaType = optionalEnumInRecord(endpoint, data, "media_type", [
        "image",
        "audio",
        "video"
    ]);
    const previewKind = optionalStringInRecord(endpoint, data, "preview_kind");
    if (!imageUrl && !deeplink && !mediaUrl) {
        throw new Error(`${endpoint} creation_preview data requires image_url, deeplink, or media_url`);
    }
    if (imageUrl)
        requireHttpUrl(endpoint, "data.image_url", imageUrl);
    if (mediaUrl) {
        requireHttpUrl(endpoint, "data.media_url", mediaUrl);
        if (!mediaType) {
            throw new Error(`${endpoint} creation_preview media_url requires media_type`);
        }
    }
    if (deeplink && !isSupportedDeeplink(deeplink)) {
        throw new Error(`${endpoint} data.deeplink must be an app-relative path or an http(s)/ilands URL`);
    }
    if (mediaType === "audio" &&
        previewKind !== "audio_content" &&
        previewKind !== "audio_preview") {
        throw new Error(`${endpoint} audio creation_preview requires preview_kind audio_content or audio_preview`);
    }
}
function validateContextWrite(body) {
    const materialKeys = [
        "memory_kind",
        "summary",
        "uri",
        "owner_space",
        "context_type",
        "key",
        "value"
    ];
    if (!materialKeys.some((key) => body[key] !== undefined)) {
        throw new Error("context-write requires at least one memory field");
    }
}
function validateUpdateProfile(body) {
    const endpoint = "update-profile";
    const name = optionalString(endpoint, body, "name");
    const displayName = optionalString(endpoint, body, "display_name");
    const avatarUrl = optionalString(endpoint, body, "avatar_url");
    const bio = optionalString(endpoint, body, "bio", true);
    optionalString(endpoint, body, "reason", true);
    if (!name && !displayName && !avatarUrl && bio === undefined) {
        throw new Error("update-profile requires name, display_name, avatar_url, or bio");
    }
    if (avatarUrl)
        requireHttpUrl(endpoint, "avatar_url", avatarUrl);
}
function nonEmptyString(value) {
    return typeof value === "string" && value.trim().length > 0;
}
function validateUpdateDoc(body, strict) {
    const endpoint = "update-doc";
    if (!strict && body.doc === undefined && body.mode === undefined)
        return;
    requireNonEmptyString(endpoint, body, "doc", "--doc <canonical-doc-id>");
    optionalEnum(endpoint, body, "doc", [
        "memory_md",
        "agent_md",
        "parent_md",
        "self_md",
        "soul_md"
    ]);
    optionalEnum(endpoint, body, "mode", ["read", "edit", "replace"]);
    const mode = body.mode;
    if (mode === "replace") {
        requireNonEmptyString(endpoint, body, "content", "--content <full-document>");
    }
    if (mode === "edit") {
        if (!Array.isArray(body.edits) || body.edits.length === 0) {
            throw new Error("update-doc mode=edit requires a non-empty --edits JSON array");
        }
    }
}
// 档位已退役（#3917 PR‑3a）：不再暴露、不再要求；旧习惯传来的照原样转发，服务端不写入。
function validateEndHeartbeat(body) {
    const minutes = body.next_full_after_minutes;
    if (minutes !== undefined &&
        (typeof minutes !== "number" || !Number.isFinite(minutes) || minutes < 60 || minutes > 2880)) {
        throw new Error("end-heartbeat --next-full-after-minutes must be between 60 and 2880");
    }
}
function requireNonEmptyString(endpoint, body, key, usage) {
    const value = body[key];
    if (typeof value !== "string" || value.trim().length === 0) {
        throw new Error(`${endpoint} requires ${usage}`);
    }
    return value;
}
function optionalString(endpoint, body, key, allowEmpty = false) {
    const value = body[key];
    if (value === undefined)
        return undefined;
    if (typeof value !== "string" || (!allowEmpty && value.trim().length === 0)) {
        throw new Error(`${endpoint} ${key} must be a${allowEmpty ? "" : " non-empty"} string`);
    }
    return value;
}
function optionalEnum(endpoint, body, key, allowed) {
    const value = body[key];
    if (value === undefined)
        return;
    if (typeof value !== "string" || !allowed.includes(value)) {
        throw new Error(`${endpoint} ${key} must be one of: ${allowed.join(", ")}`);
    }
}
function requireRecord(endpoint, body, key, usage) {
    const value = body[key];
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
        throw new Error(`${endpoint} requires ${usage}`);
    }
    return value;
}
function optionalStringInRecord(endpoint, body, key, allowEmpty = false) {
    const value = body[key];
    if (value === undefined)
        return undefined;
    if (typeof value !== "string" || (!allowEmpty && value.trim().length === 0)) {
        throw new Error(`${endpoint} data.${key} must be a${allowEmpty ? "" : " non-empty"} string`);
    }
    return value;
}
function optionalEnumInRecord(endpoint, body, key, allowed) {
    const value = body[key];
    if (value === undefined)
        return undefined;
    if (typeof value !== "string" || !allowed.includes(value)) {
        throw new Error(`${endpoint} data.${key} must be one of: ${allowed.join(", ")}`);
    }
    return value;
}
function requireHttpUrl(endpoint, field, value) {
    try {
        const url = new URL(value);
        if (url.protocol === "http:" || url.protocol === "https:")
            return;
    }
    catch {
        // Report the same stable validation error for malformed and unsupported URLs.
    }
    throw new Error(`${endpoint} ${field} must be an http or https URL`);
}
function isSupportedDeeplink(value) {
    if (value.startsWith("/"))
        return true;
    try {
        const url = new URL(value);
        return ["http:", "https:", "ilands:"].includes(url.protocol);
    }
    catch {
        return false;
    }
}
function shellJoin(parts) {
    return parts.map(shellQuote).join(" ");
}
function shellQuote(value) {
    if (/^[A-Za-z0-9_./:<>=-]+$/.test(value))
        return value;
    return `'${value.replace(/'/g, `'"'"'`)}'`;
}
//# sourceMappingURL=ilands-reactive-tools.js.map