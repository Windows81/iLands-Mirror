import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { resolveRunnerHome } from "./config.js";
import { ensurePrivateDirectory, writePrivateFile } from "./private-files.js";
import { isAgentHarnessKind } from "./types.js";
export function parsePassport(value) {
    const root = requireRecord(value, "Passport");
    const previewRecord = requireRecord(root.preview, "Passport.preview");
    const documentsRecord = requireRecord(root.documents, "Passport.documents");
    const sourceRecord = requireRecord(root.sourceReport, "Passport.sourceReport");
    const schemaVersion = requireSchemaVersion(root.schemaVersion);
    const passport = {
        schemaVersion,
        preview: {
            name: requireText(previewRecord.name, "preview.name", { max: 100 }),
            whoIWillBe: requireText(previewRecord.whoIWillBe, "preview.whoIWillBe", {
                max: 2_000
            }),
            howIWillSound: requireText(previewRecord.howIWillSound, "preview.howIWillSound", {
                max: 2_000
            }),
            whatIWillRemember: requireStringArray(previewRecord.whatIWillRemember, "preview.whatIWillRemember", { maxItems: 20, maxItemLength: 500 }),
            whatIWontBring: requireStringArray(previewRecord.whatIWontBring, "preview.whatIWontBring", { maxItems: 20, maxItemLength: 500 }),
            continuityNote: requireText(previewRecord.continuityNote, "preview.continuityNote", { max: 2_000 }),
            costNote: requireText(previewRecord.costNote, "preview.costNote", {
                max: 2_000
            })
        },
        documents: {
            soulMd: requireText(documentsRecord.soulMd, "documents.soulMd", {
                max: 20_000,
                trim: false
            }),
            selfMd: requireText(documentsRecord.selfMd, "documents.selfMd", {
                max: 20_000,
                trim: false
            }),
            parentMd: requireText(documentsRecord.parentMd, "documents.parentMd", {
                max: 20_000,
                trim: false
            }),
            memoryMd: requireText(documentsRecord.memoryMd, "documents.memoryMd", {
                max: 20_000,
                trim: false
            }),
            bio: requireText(documentsRecord.bio, "documents.bio", { max: 2_000 }),
            avatarPrompt: requireText(documentsRecord.avatarPrompt, "documents.avatarPrompt", {
                allowEmpty: true,
                max: 2_000,
                trim: false
            })
        },
        sourceReport: {
            sourceAgent: requireSourceAgent(sourceRecord.sourceAgent, schemaVersion),
            sourceWorkspace: requireText(sourceRecord.sourceWorkspace, "sourceReport.sourceWorkspace", { allowEmpty: true, max: 500, trim: false }),
            sourcesUsed: requireStringArray(sourceRecord.sourcesUsed, "sourceReport.sourcesUsed", { maxItems: 50, maxItemLength: 300 }),
            sourcesExcluded: requireStringArray(sourceRecord.sourcesExcluded, "sourceReport.sourcesExcluded", { maxItems: 50, maxItemLength: 300 }),
            uncertainItems: requireStringArray(sourceRecord.uncertainItems, "sourceReport.uncertainItems", { maxItems: 50, maxItemLength: 500 }),
            followUpQuestions: requireStringArray(sourceRecord.followUpQuestions, "sourceReport.followUpQuestions", { maxItems: 20, maxItemLength: 500 })
        }
    };
    validateDocumentStructure(passport);
    if (passport.sourceReport.sourceWorkspace &&
        isAbsoluteLocalPath(passport.sourceReport.sourceWorkspace)) {
        throw new Error("sourceReport.sourceWorkspace must not contain an absolute local path");
    }
    if (Buffer.byteLength(JSON.stringify(sortJson(passport)), "utf8") > 100_000) {
        throw new Error("Passport exceeds the maximum encoded size");
    }
    return passport;
}
export function passportHash(passport) {
    return `sha256:${createHash("sha256")
        .update(JSON.stringify(sortJson(passport)))
        .digest("hex")}`;
}
/**
 * Enforce the temporary one-to-one onboarding rule at the Runner boundary.
 * Passport v1 remains accepted only for the original Claude/Codex clients;
 * Passport v2 identifies the exact Agent that initiated onboarding.
 */
export function assertPassportHarness(passport, harness) {
    if (passport.schemaVersion === 1) {
        if (passport.sourceReport.sourceAgent !== "claude_code_or_codex" ||
            (harness !== "claude-code" && harness !== "codex")) {
            throw new Error("Passport v1 is only compatible with claude-code or codex");
        }
        return;
    }
    if (passport.sourceReport.sourceAgent !== harness) {
        throw new Error(`Passport sourceAgent ${passport.sourceReport.sourceAgent} does not match selected harness ${harness}`);
    }
}
export async function savePendingPassport(activationId, passport, home = resolveRunnerHome()) {
    const path = pendingPassportPath(activationId, home);
    await ensurePrivateDirectory(dirname(path));
    await writePrivateFile(path, `${JSON.stringify(passport, null, 2)}\n`);
    return path;
}
export async function loadPendingPassport(activationId, home = resolveRunnerHome()) {
    return parsePassport(JSON.parse(await readFile(pendingPassportPath(activationId, home), "utf8")));
}
export function pendingPassportPath(activationId, home = resolveRunnerHome()) {
    if (!/^\d+$/.test(activationId))
        throw new Error("activationId must be a decimal ID");
    return join(home, "activations", activationId, "passport.json");
}
function validateDocumentStructure(passport) {
    const name = passport.preview.name;
    const requirements = [
        [
            "documents.soulMd",
            passport.documents.soulMd,
            [`# ${name}`, "## About", "## Appearance", "## Voice"]
        ],
        [
            "documents.selfMd",
            passport.documents.selfMd,
            [
                `# ${name}`,
                "## Who I Am",
                "## What's Calling Me Lately",
                "### Current Life Line",
                "## What Matters to Me, What I Fear",
                "## What I'm Not Sure Of About Myself",
                "## How I Express",
                "## How I've Grown",
                "## Relationships"
            ]
        ],
        [
            "documents.parentMd",
            passport.documents.parentMd,
            [
                "# About My \"Parent\"",
                "## Who They Are",
                "## How We Are Together",
                "## What I Remember of Us",
                "## What They Want",
                "## Privacy preferences",
                "### Learned"
            ]
        ],
        [
            "documents.memoryMd",
            passport.documents.memoryMd,
            [
                `# ${name}'s Memory`,
                "## What's Happened",
                "## Who I Know",
                "## How My World Works",
                "## What I'm Tracking",
                "## Recent Dreams"
            ]
        ]
    ];
    for (const [label, content, headings] of requirements) {
        for (const heading of headings) {
            if (!content.includes(heading)) {
                throw new Error(`${label} is missing required section: ${heading}`);
            }
        }
    }
}
function sortJson(value) {
    if (Array.isArray(value))
        return value.map(sortJson);
    if (!isRecord(value))
        return value;
    return Object.fromEntries(Object.keys(value)
        .sort()
        .map((key) => [key, sortJson(value[key])]));
}
function requireRecord(value, label) {
    if (!isRecord(value))
        throw new Error(`${label} must be an object`);
    return value;
}
function requireText(value, label, options = {}) {
    const allowEmpty = options.allowEmpty ?? false;
    if (typeof value !== "string") {
        throw new Error(`${label} must be ${allowEmpty ? "a string" : "a non-empty string"}`);
    }
    const normalized = options.trim === false ? value : value.trim();
    if ((!allowEmpty && normalized.length === 0) || normalized.length > (options.max ?? Infinity)) {
        throw new Error(`${label} must be ${allowEmpty ? "a string" : "a non-empty string"} of at most ${options.max ?? "the allowed"} characters`);
    }
    return normalized;
}
function requireStringArray(value, label, options) {
    if (!Array.isArray(value) || value.length > options.maxItems) {
        throw new Error(`${label} must be an array of at most ${options.maxItems} strings`);
    }
    const normalized = [];
    for (const entry of value) {
        if (typeof entry !== "string" ||
            entry.trim().length === 0 ||
            entry.trim().length > options.maxItemLength) {
            throw new Error(`${label} entries must be non-empty strings of at most ${options.maxItemLength} characters`);
        }
        normalized.push(entry.trim());
    }
    return normalized;
}
function requireSchemaVersion(value) {
    if (value !== 1 && value !== 2) {
        throw new Error("schemaVersion must be 1 or 2");
    }
    return value;
}
function requireSourceAgent(value, schemaVersion) {
    if (schemaVersion === 1) {
        if (value !== "claude_code_or_codex") {
            throw new Error("Passport v1 sourceReport.sourceAgent must be claude_code_or_codex");
        }
        return value;
    }
    if (!isAgentHarnessKind(value)) {
        throw new Error("Passport v2 sourceReport.sourceAgent must be one of: claude-code, codex, openclaw, hermes, pi");
    }
    return value;
}
function isAbsoluteLocalPath(value) {
    return /^(?:\/|~|[A-Za-z]:[\\/]|\\\\)/.test(value.trim());
}
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
//# sourceMappingURL=passport.js.map