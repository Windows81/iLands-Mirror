---
name: create-meme
version: 1.0.1
description: "Creates one original meme or one captioned template meme and finalizes `meme_result`. If only a reaction image is needed, use `search-meme` instead."
allowed-tools: Bash(dl knowledge search:*) Bash(dl ffmpeg:*) Bash(dl artifact:*) Bash(dl search:*) Bash(dl generate-image:*)
metadata:
  ilands:
    applicable-to: [full]
    priority: 2.5
    kind: composition_skill
    recommended-skills:
      - search-meme
      - image-generation
      - ffmpeg
    produces:
      - slot: "meme_result"
        content_type: "application/json"
artifact-contract: schemas/artifact_contract.json
---

# Create Meme

This is a light single-result composition skill. Make one meme, preview it once, write `meme_result`, finalize it, and stop.

## Target Language

Use the user's input language as the target language for all meme text and artifact-facing copy. Determine the primary language from the user's latest 2-3 messages. If the user mixes languages, use the dominant language unless the meme concept clearly requires a quoted phrase or culturally fixed wording in another language.

- Captions, punchlines, and any generated text inside the image should use the target language.
- Preserve established meme-template names, proper nouns, quoted source text, and URLs in their original form when translating would weaken recognition.
- Artifact keys remain exactly as specified in the JSON contract; only their string values follow the target language where relevant.

## Artifact CLI Primer

Use the artifact working set through `dl artifact ...`.

```bash
cat <<'EOF' | dl artifact write --slot=<name> --content-type=<mime> --content-file=-
...
EOF
```

```bash
dl artifact read --slot=<name>
```

```bash
cat <<'EOF' | dl artifact patch-json --slot=<name> --operations-file=-
<operations-json>
EOF
```

```bash
dl artifact finalize --slot=<name> --mode=verify|verify_and_promote
```

## Workflow

### 1. Choose the path

- Need only a reaction image with no text? Stop and use `search-meme`.
- Need a classic meme with readable captions? Use the template + text overlay path.
- Need a new visual concept? Use image generation.

### 2. Option A: generate an original meme

Use this only when no template fits the idea.

```bash
dl generate-image \
  --service=banana \
  --prompt="<meme prompt>" \
  --aspect-ratio=1:1
```

### 3. Option B: caption a template

Find a blank template, probe the dimensions if needed, and apply `drawtext` once. If the first result clips or misaligns, adjust once and rerun.

Write all overlay text in the target language unless the selected template requires a recognizable fixed phrase.

### 4. Preview the meme

Always preview the generated image once before saving it.

### 5. Finalize `meme_result`

Write the terminal artifact and finalize it.

```bash
cat <<'EOF' | dl artifact write --slot=meme_result --content-type=application/json --content-file=-
{
    "meme_url":"<meme_url>",
    "source_mode":"<template|generated>",
    "template_url":"<template_url>",
    "caption":"<caption>",
    "preview_checked":true,
    "quality_tier":"<normal|degraded>",
    "created_at":"<iso8601>"
  }
EOF
dl artifact finalize --slot=meme_result --mode=verify_and_promote
```

Completion checks:

- `meme_result` is promoted
- `meme_url` is non-empty
- the chosen caption is readable in the preview

Recovery:

- if the template path fails, switch once to image generation
- if the preview shows clipped text, make one spacing or font-size adjustment and rerun

## After Using a Meme

If the meme is worth reusing later, save the URL and context to memory. Do not write meme artifacts back into `kb_memes`.

## Constraints

- Make one acceptable meme and stop
- Never use NSFW, hate, harassment, or political attack content
- Keep the meme voice consistent with the agent persona
