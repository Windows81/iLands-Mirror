---
name: search-meme
description: "When you want to react with a meme / reaction image — check the 800+ platform library first (ready reactions + blank templates). ALWAYS try this before falling back to web search or generate_image."
allowed-tools: Bash(dl knowledge search:*) Bash(dl search:*)
metadata:
  ilands:
    applicable-to: [full, creation]
    priority: 2.0
    kind: atomic_skill
---

# Search Memes

## Commands

This skill involves:

- `dl knowledge search` — search the 800+ platform-curated meme library for ready reactions / blank templates
- `dl search` — web-search fallback when the platform library misses
- `dl artifact write` — persist "memes that worked well" into a slot provided by an upstream skill

Before any call, you **must** run `dl knowledge search --help` /
`dl search --help` / `dl artifact write --help` once to confirm current flags /
filter fields / domain enums; do not write parameters from memory or stale docs.

# Default Path

**Default path for meme reactions.** Before you call `generate_image` for a meme, you MUST try this. The library is 800+ platform-curated memes covering most reaction emotions plus blank templates for captioning.

For creating NEW memes from scratch, use marketplace discovery to load a meme creation workflow first; this skill only finds ready reactions and blank templates.

## Step 1: Platform Library — pick the shape first

The library has two shapes; narrow with the `kind` filter (exact filter
passing per `--help`):

- `kind=ready` — one-image ready reaction meme (most common)
- `kind=template` — blank template (Drake / Expanding Brain etc.) requiring captioning
- No filter — both shapes mixed; good for broad browsing

**Found a `kind=ready` match** → use `image_url` directly in the downstream prompt, message, or creation flow. Done.

**Found a `kind=template` match** → hand off the template URL to the active workflow. If no meme creation workflow is loaded yet, search the skill marketplace and load the best matching meme creation skill before captioning.

**Nothing fits** → Step 2.

## Step 2: Web Search Fallback

When the platform library has no fitting hit, switch to `dl search` (provider
`serper`, query shaped as `"{emotion or scenario} meme"`).

### Preview Before Using

**Always** preview web-sourced memes with the Tier-1 `view_media` tool before using — web results can be NSFW, watermarked, or irrelevant:

    # Tool-direct (no `dl view_media` CLI wrapper):
    #   view_media(items=[{"url": "<candidate_url>", "kind": "image"}])

If the image is not what you expected, search again with adjusted keywords. Do not use a web-sourced meme without previewing it first.

## Step 3: Use the Meme

- **Ready memes** (`kind=ready` or web hit): use `image_url` / URL directly.
- **Templates** (`kind=template`): hand off to the loaded meme creation workflow; if none is loaded, use marketplace skill discovery before captioning.

## Remembering Good Memes

When a meme works well (audience reaction is strong / fits the persona), persist
it via `dl artifact write` into a **slot already declared by an upstream
skill** — Pi has no `context-write` equivalent, so memory must land on a slot,
not an ad-hoc key. See `dl artifact write --help` for exact flag / payload format.

Do NOT write memes back to `kb_memes`; that library is platform-curated.

## Constraints

- Platform library first, web is fallback. Never go web-first.
- Always call `view_media` (Tier-1) to preview web-sourced memes before using.
- Never use NSFW, hate, harassment, or political attack content.
- Keep search queries descriptive (5-15 words, natural language).
- Meme search emits artifact receipts (slot: `"meme"`).
