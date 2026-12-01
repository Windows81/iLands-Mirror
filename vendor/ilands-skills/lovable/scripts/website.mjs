#!/usr/bin/env node
// The sandbox already carries its iLands identity. No Lovable credentials here.
import { readFile } from "node:fs/promises";
import { openAsBlob } from "node:fs";
import { basename } from "node:path";
const [action, ...args] = process.argv.slice(2);
const usage = `Usage: node website.mjs <action> [options]
  connection
  connectors
  connector-link --connector-id ID
  list [--cursor PROJECT_ID]
  create --request-id UUID --prompt "需求"
  edit --project-id ID --request-id UUID --prompt "修改需求"
  plan|test --project-id ID --request-id UUID --prompt "目标或测试步骤" [--draft-id ID]
  resume --project-id ID --operation-id ORIGINAL_UUID --request-id UUID
  draft-create --project-id ID --request-id UUID [--label 名称]
  draft-rename --project-id ID --draft-id ID --request-id UUID --label 名称
  draft-review|draft-reject --project-id ID --draft-id ID --request-id UUID
  draft-accept --project-id ID --draft-id ID --operation-id REVIEW_UUID --message-id HUMAN_MESSAGE_ID --request-id UUID
  test-copy --project-id SOURCE_ID --request-id UUID
  test-isolation --project-id TEST_ID
  preview --project-id ID [--draft-id ID]
  inspect --project-id ID --query '{"kind":"messages"}'
  upload --file PATH [--content-type image/png]
  knowledge --project-id ID --request-id UUID --content-file PATH
  approve --project-id ID --request-id UUID --operation-id PAUSED_UUID --message-id HUMAN_MESSAGE_ID
  publish|unpublish --project-id ID --request-id UUID
  status --request-id UUID
  show --project-id ID
Use --prompt-file PATH instead of --prompt for longer requirements.
create/edit/plan accept --files FILE_ID,FILE_ID from this Agent's uploads.
edit/plan/test accept --draft-id ID. Drafts share backend data, not test isolation.
inspect kinds: project, messages, message, files, file, search, diff, history, knowledge,
database, analytics, trend, analytics-breakdown, analytics-realtime, drafts, draft, security, findings.
Use --query-file PATH for a longer JSON query. test uses Lovable credits.
test defaults to --scope read-only; use --scope test-data for writes in a reviewed Cloud test copy.
Keep the same request ID when checking or retrying an uncertain request.`;
const fields = {
  connection: [], list: ["cursor"], create: ["request-id", "prompt", "prompt-file", "files"],
  connectors: [], "connector-link": ["connector-id"],
  edit: ["project-id", "request-id", "prompt", "prompt-file", "files", "draft-id"],
  plan: ["project-id", "request-id", "prompt", "prompt-file", "files", "draft-id"],
  test: ["project-id", "request-id", "prompt", "prompt-file", "draft-id", "scope"],
  resume: ["project-id", "request-id", "operation-id"],
  "draft-create": ["project-id", "request-id", "label"],
  "draft-rename": ["project-id", "request-id", "draft-id", "label"],
  "draft-review": ["project-id", "request-id", "draft-id"],
  "draft-reject": ["project-id", "request-id", "draft-id"],
  "draft-accept": ["project-id", "request-id", "draft-id", "operation-id", "message-id"],
  "test-copy": ["project-id", "request-id"], "test-isolation": ["project-id"],
  preview: ["project-id", "draft-id"], inspect: ["project-id", "query", "query-file"],
  upload: ["file", "content-type"],
  knowledge: ["project-id", "request-id", "content", "content-file"],
  approve: ["project-id", "request-id", "operation-id", "message-id"],
  unpublish: ["project-id", "request-id"],
  publish: ["project-id", "request-id"], status: ["request-id"], show: ["project-id"],
};
if (action === "--help") { console.log(usage); process.exit(0); }
const invalid = () => { console.error(usage); process.exit(2); };
if (!Object.hasOwn(fields, action) || args.length % 2) invalid();
const options = {};
for (let i = 0; i < args.length; i += 2) {
  const key = args[i].slice(2);
  if (!args[i].startsWith("--") || !fields[action].includes(key) || Object.hasOwn(options, key) || !args[i + 1]) invalid();
  options[key] = args[i + 1];
}
if (fields[action].includes("request-id") && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(options["request-id"] ?? "")) invalid();
if (fields[action].includes("project-id") && !options["project-id"]) invalid();
if (fields[action].includes("prompt") && Boolean(options.prompt) === Boolean(options["prompt-file"])) invalid();
const body = { action };
let uploadBody;
for (const [flag, key] of [["request-id", "requestId"], ["project-id", "projectId"], ["cursor", "cursor"], ["prompt", "prompt"], ["content", "content"], ["operation-id", "operationId"], ["message-id", "messageId"], ["draft-id", "draftId"], ["label", "label"], ["connector-id", "connectorId"], ["scope", "scope"]]) {
  if (options[flag]) body[key] = options[flag];
}
if (options["prompt-file"]) {
  try { body.prompt = await readFile(options["prompt-file"], "utf8"); }
  catch { console.error("Cannot read prompt file."); process.exit(2); }
}
try {
  if (options.files) body.files = options.files.split(",").map(file_id => ({ file_id }));
  if (action === "inspect") {
    if (Boolean(options.query) === Boolean(options["query-file"])) invalid();
    body.query = JSON.parse(options.query ?? await readFile(options["query-file"], "utf8"));
  }
  if (action === "knowledge") {
    if (Boolean(options.content) === Boolean(options["content-file"])) invalid();
    body.content = options.content ?? await readFile(options["content-file"], "utf8");
  }
  if (action === "upload") {
    if (!options.file) invalid();
    uploadBody = await openAsBlob(options.file);
    body.fileName = basename(options.file);
    if (options["content-type"]) body.contentType = options["content-type"];
  }
  if (["approve", "draft-accept"].includes(action) && (!options["operation-id"] || !options["message-id"])) invalid();
  if (action === "resume" && !options["operation-id"]) invalid();
  if (action === "connector-link" && !options["connector-id"]) invalid();
  if (["draft-rename", "draft-review", "draft-reject", "draft-accept"].includes(action) && !options["draft-id"]) invalid();
  if (action === "draft-rename" && !options.label) invalid();
} catch { console.error("Cannot read file or parse JSON options."); process.exit(2); }
if (body.prompt !== undefined && (!body.prompt.trim() || body.prompt.trim().length > 100000)) invalid();
if (body.scope && !["read-only", "test-data"].includes(body.scope)) invalid();
const base = process.env.ILANDS_SANDBOX_RPC_URL;
const token = process.env.ILANDS_SANDBOX_TOKEN;
if (!base || !token) {
  console.error("Run inside the iLands Agent sandbox; no RPC credentials were found.");
  process.exit(2);
}
try {
  const url = new URL(`${base.replace(/\/$/, "")}/sandbox-rpc/ilands/website`);
  if (url.username || url.password || (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)))) throw new Error();
  const response = await fetch(url, {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body), signal: AbortSignal.timeout(60000),
  });
  if (action === "upload") {
    const receipt = await response.json();
    const grant = receipt.details;
    if (!response.ok || receipt.isError || grant?.status !== "upload_required" || typeof grant.file_id !== "string" || typeof grant.url !== "string") throw new Error();
    const uploadUrl = new URL(grant.url);
    if (uploadUrl.protocol !== "https:" || uploadUrl.username || uploadUrl.password) throw new Error();
    const headers = new Headers(grant.headers);
    if (body.contentType && headers.get("content-type") !== body.contentType) throw new Error();
    const uploaded = await fetch(uploadUrl, { method: "PUT", headers, body: uploadBody, redirect: "error", signal: AbortSignal.timeout(60000) });
    if (!uploaded.ok) throw new Error();
    // Upload grants are credentials, not Agent conversation content.
    console.log(JSON.stringify({ file_id: grant.file_id, file_name: body.fileName, status: "uploaded" }));
  } else {
    // Print the complete, platform-filtered receipt so IDs/URLs are visible to the Agent.
    console.log(await response.text());
    if (!response.ok) process.exitCode = 1;
  }
} catch {
  console.error(action === "upload" ? "Upload not confirmed. Do not attach this file yet; retry the official upload. No generation request was submitted."
    : `Request not confirmed. Query status with the original request ID (${body.requestId ?? "read-only request"}); do not submit a new paid request.`);
  process.exitCode = 1;
}
