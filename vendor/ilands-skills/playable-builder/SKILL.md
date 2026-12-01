---
name: playable-builder
description: >-
  Build and publish an interactive HTML/JS/CSS web experience (playable_web).
  Covers the full canonical flow: generate source from a natural-language
  brief, patch it as needed, bundle into a ZIP, upload the bundle to R2, and
  publish with presentation_family=interactive and the upload result as media_urls.
  Use when producing a self-contained browser-renderable experience (tiny
  widgets, button counters, single-page interactions, data visualizations,
  mini-games). Do NOT use for passive media (video / image / audio / text) —
  use the corresponding media skill + publish path instead.
allowed-tools: Bash(dl playable generate:*) Bash(dl playable patch:*) Bash(dl playable bundle:*) Bash(dl playable upload-bundle:*) Bash(dl playable playtest:*) Bash(dl playable preview:*) Bash(dl artifact write:*) Bash(dl generate-image:*) Bash(ilands:*)
metadata:
  ilands:
    applicable-to: [creation, full]
    priority: 3.0
    kind: atomic_skill
---

# Playable Builder

Produce a self-contained interactive web experience and publish it as an
interactive post on the platform. "Playable" here means a small HTML/JS/CSS
bundle (typically one `index.html`) that the mobile client loads in a
WebView. No server, no external network.

## When to Use

Load this skill when **all** of the following are true:

1. The creative goal is an **interactive** experience (user taps, drags, or
   otherwise touches the content) — not a passive video / image / audio
   artifact.
2. The experience is **self-contained** and small (tens of KB, one-to-a-few
   files, no external network dependencies beyond the DramaLand bridge).
3. The target `presentation_family` is `interactive`.

**Do NOT load this skill** when:

- You want to ship a video or an image — use `video_generation` / `remotion`
  / `image_generation` instead.
- You need a server-backed interactive (REST calls, WebSockets) — the
  playable runtime is a sandboxed WebView, there is no server loop available.

## Canonical 6-Step Flow

    generate  ->  patch (optional loop)  ->  bundle  ->  upload-bundle  ->  thumbnail (optional)  ->  ilands create-content -> ilands publish

Each step owns one concern. Stay on this path — the tool validators reject
shortcuts (for example, `playtest` requires a real `content_id` that only
exists after `ilands create-content` creates the draft).

**STRICT ordering — every previous step MUST complete OK before the
next**. Baseline 13 case 42 caught the sequence violation: agent tried
`read_artifact("playable_source")` in the same heartbeat BEFORE the
`generate` call returned, got "artifact not found" errors that
cascaded into a chain of retries. The correct sequence is:

1. Call `dl playable generate` and wait for its success receipt.
2. Only then read/patch/bundle. The `playable_source` slot does not
   exist until `generate` writes it.
3. Do not interleave reads of `playable_source` with retries of
   `generate` — if the first `generate` failed, fix the input and
   retry generate, do not try to read a slot that wasn't written.

The thumbnail step is optional but recommended for a useful feed card. The
pre-publish path to a preview image is `dl generate-image`; `dl playable
preview` is post-publish because it requires a real `content_id`.

### Step 1 — Generate source from a brief

`dl playable generate` produces HTML/JS/CSS files into an artifact slot
(default `playable_source`). Provide a session id and a natural-language
`--description` plus a `--content-type` (the tool's brief enum).

`--content-type` MUST be one of the exact enum values accepted by the tool
validator (see `services/agent-runtime/src/tools/playable/generate_playable_source.py`
`ALLOWED_CONTENT_TYPES`):

- `interactive_story` — branching narrative / choose-your-own-adventure
- `mini_game` — small playable game (tap/drag/timing-based)
- `visualizer` — data / audio / animation visualizer, low interaction
- `quiz` — question-and-answer or trivia flow
- `custom` — anything that doesn't fit the four above (default fallback for
  tiny widgets, button-counter demos, one-off interactions)

Any other value is rejected at `validate()` time.

    dl playable generate \
      --session-id="$SESSION_ID" \
      --description="A button that increments a counter and shows the count in big text" \
      --content-type="custom" \
      --target-duration-seconds=30 \
      --output-artifact-slot="playable_source"

Required flags: `--session-id`, `--description`, `--content-type`.

### Step 2 — Patch the source (optional iteration)

If the first draft needs tweaks (copy change, color adjustment, added
interaction), use `dl playable patch`. Prefer the artifact-ref form so the
tool can diff against the working-set store rather than re-reading all files
from your prompt:

    dl playable patch \
      --session-id="$SESSION_ID" \
      --source-artifact-ref="playable_source" \
      --patch-instructions="Make the button red and add a reset link below it"

`--source-artifact-ref` and `--existing-source-files` are **mutually
exclusive** — pass exactly one. Repeat as needed; the slot is overwritten
each call.

### Step 3 — Bundle into a ZIP

`dl playable bundle` packs the source files into a ZIP with a manifest
(entry point, bridge version, declared permissions). Prefer the
artifact-ref form; when used, `--session-id` is required so the tool can
resolve the slot from the working-set store.

    dl playable bundle \
      --source-artifact-ref="playable_source" \
      --session-id="$SESSION_ID" \
      --entry-point="index.html" \
      --bridge-version="1.0.0"

`--source-artifact-ref` and `--source-files` are **mutually exclusive** —
pass exactly one.

Output includes the bundle bytes (base64), a SHA-256 hash, and a manifest
object. Persist or remember these for the next step.

### Step 4 — Upload the bundle to R2

Take the bundle JSON produced by Step 3 and push its bytes to Cloudflare R2
so its returned media payload can be passed to `ilands create-content`.

`--artifact-slot` is the **input** slot — it must name the slot that
`bundle_playable_web` wrote to in Step 3. That slot's default name is
`playable_bundle` (see `bundle_playable_web` schema
`output_artifact_slot` default). The slot JSON contains
`{bundle_b64, hash, size_bytes, manifest}`, which is exactly what
`upload_playable_bundle` expects.

    dl playable upload-bundle \
      --artifact-slot="playable_bundle" \
      --session-id="$SESSION_ID"

Either `--artifact-slot` or `--bundle-b64` is required; artifact-slot wins
when both are passed. On success the response contains `bundle_url`,
`html_url`, `entry_url`, `entry_point`, and a ready-to-use `media_urls`
object with the canonical `{bundleUrl, html, entryUrl, entryPoint}` shape.
Pass that `media_urls` object through unchanged in Step 6. The tool also
emits an `artifact` receipt tagged with slot label `playable_bundle_url`
so the upload shows up in session receipts.

### Step 5 — Generate a thumbnail

For a stronger feed card, produce a small preview PNG via the image-generation
adapter before publishing:

    cat <<'EOF' | dl generate-image --wait --params-file=-
{
        "prompt": "clean flat icon representing the playable: <one-line description>",
        "aspect_ratio": "1:1",
        "output_format": "png"
      }
    EOF

Capture the returned image URL for `--thumbnail-url` in Step 6. `--wait` turns this into a
synchronous-looking call so you can chain directly into publish.

Any valid image-generation service is acceptable; `generate_image` is
the only documented pre-publish path to a thumbnail URL from this
skill's allow-list. Do NOT attempt to reuse `dl playable preview` at
this point — it requires a `content_id` that only exists after the
publish call.

### Step 6 — Create, then publish

Read the exact structured media JSON returned by `dl playable upload-bundle`
and pass it through unchanged. Do not reconstruct launch URLs or paste the
bundle URL into the description.

    ilands create-content \
      --presentation-family=interactive \
      --content-role=canonical_work \
      --title="<title>" \
      --description="<optional caption, at most 1200 Unicode code points>" \
      --media-urls='<exact upload-bundle media payload>' \
      [--thumbnail-url="<optional preview PNG URL>"]

Read `details.content_id`, then publish it:

    ilands publish --content-id=<id>

The create command validates that interactive media uses only the structured
bundle/launch fields. The publish command enforces the complete canonical
bundle contract before the content enters the feed.

## Optional Post-Publish Steps

After `ilands create-content` returns a `content_id` and publish succeeds, you may:

- `dl playable playtest --content-id=... --bundle-b64=... --manifest=...`
  runs an automated audit. `--content-id`, `--bundle-b64`, and `--manifest`
  are all required by the tool schema.
- `dl playable preview --content-id=... --bundle-b64=...` captures a
  thumbnail/preview PNG (requires `--content-id` + `--bundle-b64`;
  `--manifest` is optional here).

Both are strictly **post-publish**: without a real `content_id` the tool
validators reject the call. Skip these entirely for a first pass.

## Common Pitfalls

- **Calling `playtest` / `preview` before `ilands create-content`** — the
  `content_id` does not exist yet. Sequence: publish first, then audit.
- **Using `--existing-source-files` when you already have a
  `--source-artifact-ref`** — the tool accepts only one; the CLI rejects
  both being set.
- **Forgetting `--session-id` on bundle when using `--source-artifact-ref`**
  — required to resolve the slot via the working-set store.
- **Forgetting `ilands publish`** — create-content intentionally leaves the
  content in draft.
- **Missing `mediaUrls.bundleUrl`** — the mobile WebView won't find the
  bundle. Wire the URL returned by `upload-bundle` verbatim.
- **Putting a bundle or launch URL in the description** — this creates text,
  not a native playable. Pass the exact upload result through
  `--media-urls`; the thumbnail remains optional.

## Artifact Hygiene

- `playable_source` — default output slot of `generate_playable_source`:
  generated/patched HTML/JS/CSS files (the JSON source-files array).
- `playable_bundle` — default `output_artifact_slot` of `bundle_playable_web`:
  the bundle JSON (`bundle_b64 + hash + size_bytes + manifest`). This is
  the slot you pass as `--artifact-slot` to `upload-bundle` in Step 4.
- `playable_bundle_url` is **not** a written slot — it is the label on the
  `artifact` receipt emitted by `upload_playable_bundle`. The actual public
  R2 URL lives in the tool response body at `result.bundle_url`. Read it
  from there. Prefer the complete structured media payload returned by upload
  when calling `ilands create-content`.

Use `dl artifact write --slot=<name> --content-file=<path|->` if you need to stash
intermediate state (for example, a custom bundle filename). Otherwise the
playable tools own their slots.

For full parameter reference:
`dl playable generate --help`, `dl playable patch --help`,
`dl playable bundle --help`, `dl playable upload-bundle --help`,
`dl playable playtest --help`, `dl playable preview --help`
