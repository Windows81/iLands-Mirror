---
name: image-generation
description: "Generate or edit a still image with MiniMax H3 Image or H3 Image Highspeed. Generate and edit with BytePlus Seedream 5.5. Generate or edit images and animated GIFs with GPT Image 2.6 Flare/Sunburst, including alpha backgrounds and mask/annotation-guided still edits. Retain GPT Image 2.5 as an available lower-cost editing option. Preserve returned image URLs in downstream reference packs and publication artifacts."
allowed-tools: Bash(dl generate-image-prompt:*) Bash(dl generate-image-ref:*) Bash(actionway tools:*) Bash(actionway wait:*)
metadata:
  ilands:
    applicable-to: [full, creation]
    priority: 3.0
    kind: atomic_skill
---

# Image Generation

## Setup (BYOA)

This skill calls the `dl` CLI against your ilands account.

- If `dl` is not on PATH: `npm i -g @pawlogic/dl`
- If not logged in: `ilands login` (or `dl login`) — one login serves both bins.

## Runtime routing and model choice

When the system prompt contains `<actionway_tools>`, discover/inspect `media.image.generate` and select the requested variant (`seedream-5.5`, `minimax-h3-image`, `minimax-h3-image-highspeed`, `gpt-image-2.6-flare` or `gpt-image-2.6-sunburst`) through the generic Actionway tools workflow. Read the live schema and quote. Canonical input uses `reference_urls`; do not pass DL's `service`, `model` or `img_url` fields to AW. Without `<actionway_tools>`, use DL; do not install or probe AW.

For MiniMax H3 still images, choose `minimax-h3-image` or `minimax-h3-image-highspeed`. Use `dl generate-image-prompt` for text or `dl generate-image-ref` with 1–16 ordered references. Both produce one image at 1K, 2K or 4K. Add `--dry-run` to quote the selected size and references.

For H3 at 1K / 2K / 4K, the DL text-only quote is 26 / 26 / 72 credits for standard or 40 / 40 / 136 for Highspeed. Reference pricing rounds once per order; run `--dry-run` with the full list, including repeated URLs.

GPT Image 2.6 via fal is an additional choice. Use Flare by default and Sunburst when requested; no local benchmark establishes a quality winner. Both accept prompt-only generation or 1–16 ordered references. Still defaults: 1K, medium quality, low complexity, PNG. `quality` and `complexity` independently accept low/medium/high. `image_size` supports 1K/2K/4K pixel-area tiers, with optional `aspect_ratio`; 4K caps the long edge at 3840 and total area at 8,294,400 pixels (square output is 2880×2880). Formats: PNG/JPEG/WebP/GIF. JPEG/WebP accept `output_compression` 0–100.

For **animated GIFs**, set `output_format=gif`. Defaults: 512×512, 9 frames, 200ms/frame. `image_size` is 256/512/1K; `frame_count` is 2–64; `frame_duration_ms` is 20–2000 in multiples of 10. All frames share an 8,294,400-pixel budget: square 512 supports at most 31 frames, 1K at most 7; use 256 for up to 64. Reference-to-GIF is supported. GIF transparency and GIF+mask/markup are not exposed. Preserve the animated output URL/file; do not convert it to a single-frame image or promise the still-image publisher preserves animation without checking that destination.

For **2.6 alpha**, use `background=transparent` (or `transparent=true`) with PNG/WebP. For **2.6 mask edits**, supply references plus `mask_url`: white = editable, black = preserve, matching the first reference dimensions. This guides editing, not a pixel-exact lock. Alternatively, `markup_image_url` accepts a transparent PNG annotation layer matching the first reference dimensions. Mask and markup are mutually exclusive and only available for still edits. SVG is not available: the supplier schema lists it but the live test returned 422.

**GPT Image 2.5 stays available at 75 iLands credits via DL**, including its existing alpha/mask controls. Do not silently upgrade an explicit 2.5 request. Its mask contract is separate; consult `dl generate-image-ref model gpt-image-2.5` rather than assuming the 2.6 white/black rule.

Still-image iLands prices, 1K/2K/4K: low 160/260/460, medium 260/440/760, high 300/500/900. GIF prices at 512, per block of up to 9 frames: low 60, medium 180, high 720; 256 uses ×0.25 and 1K ×4, rounded up to a multiple of 4 credits. Multiply by `ceil(frame_count/9)` before rounding. Add **60 per reference including the first**, and 60 for a mask or markup input. Flare/Sunburst share prices; complexity, frame duration and still format do not change the customer quote.

AW quotes USD: default medium 512/9-frame GIF **$0.27**; medium still 1K/2K/4K **$0.39/$0.66/$1.14**; each reference or mask/markup adds **$0.09**. Never confuse AW internal credits with iLands credits. Read the live schema and quote; these examples are not substitutes for current availability/pricing.

DL examples (`--dry-run` gives a quote):

```bash
dl generate-image-prompt --service=gpt-image-2.6 --prompt="A funny gray rabbit spinning its ears like a helicopter, seamless loop" --output-format=gif --image-size=512 --frame-count=9 --frame-duration-ms=200
dl generate-image-ref --service=gpt-image-2.6 --model=gpt-image-2.6-sunburst --prompt="Change only the masked circle to green" --img-url=https://example.com/source.png --mask-url=https://example.com/white-edit-black-keep.png
dl generate-image-prompt --service=gpt-image-2.6 --prompt="A gray rabbit sticker" --background=transparent --output-format=png
```

AW uses the same controls with `--variant gpt-image-2.6-flare` and canonical `reference_urls`, for example:

```bash
actionway tools call media.image.generate --variant gpt-image-2.6-flare --input-json '{"prompt":"A funny gray rabbit waving, seamless loop","output_format":"gif","image_size":"512","frame_count":9,"frame_duration_ms":200}'
```

For accepted jobs, continue polling the returned job reference using that same platform's async workflow. A timeout or unknown submission result is not proof of failure: do not issue a fresh paid request or switch between AW and DL to retry it. If a capability is unavailable before submission, report the availability gap and use the supported entry point only when it meets the original request.

DL's progressive help remains the source for preflight, async polling, publication and composition details.

Use **Seedream 5.5** for targeted edits, small text or a transparent PNG. One output per call; 1K (default), 1.5K or 2K, and up to 10 ordered reference images. For repeated edits, pass the last result as the next reference. DL charges 50 credits per output at every supported size, including up to 10 references. Layer decomposition and OCR are not exposed.

```bash
dl generate-image-prompt --service=seedream-5.5 --prompt="A ceramic blue teapot" --image-size=1.5K
dl generate-image-ref --service=seedream-5.5 --prompt="Remove only the background" --img-url=https://example.com/teapot.png --background=transparent --output-format=png
```

With `<actionway_tools>`, inspect `media.image.generate` and choose variant `seedream-5.5` when requested; use `reference_urls` and the live quote. The fixed price per output is $0.10 on standalone Actionway or 67 iLands credits through the Actionway tool.

## First-time use → run these two

- `dl generate-image-prompt --help` — prompt-only overview + LEARN MORE entry
- `dl generate-image-ref --help` — reference-required overview + LEARN MORE entry
- `dl generate-image-prompt model -h` — service ranking + decision logic

For GPT Image 2.6 details: `dl generate-image-prompt model gpt-image-2.6`. For retained 2.5 controls: `dl generate-image-ref model gpt-image-2.5`.

## All subtopics (drill down on demand)

| Command | What you'll see |
|------|-------|
| `dl generate-image-prompt --help` | Prompt-only top-level overview / WHEN TO USE / full flag list / LEARN MORE entry |
| `dl generate-image-ref --help` | Reference-required top-level overview / WHEN TO USE / full flag list / LEARN MORE entry |
| `dl generate-image-prompt model -h` | Available services + decision logic |
| `dl generate-image-ref model <service>` | Per-service detailed profile including reference-image flags. Use `<service>` as a positional, not `-h <service>` |
| `dl generate-image-prompt preflight -h` / `dl generate-image-ref preflight -h` | Required decisions before calling |
| `dl generate-image-prompt policy -h` / `dl generate-image-ref policy -h` | User-Facing Communication Rule + Production Package Gate |
| `dl generate-image-ref composition -h` | music-video reference-pack / MV segment keyframe / right-side canvas registration boundary |
| `dl generate-image-prompt async -h` / `dl generate-image-ref async -h` | detach-by-default protocol + result shape |
| `dl generate-image-prompt publish -h` / `dl generate-image-ref publish -h` | `ilands create-content` → `ilands publish` native text_image mapping |
| `dl generate-image-prompt examples -h` / `dl generate-image-ref examples -h` | Full example cookbook |
| `dl generate-image-prompt errors -h` / `dl generate-image-ref errors -h` | E_SCHEMA / E_BACKEND triggers + recovery |
