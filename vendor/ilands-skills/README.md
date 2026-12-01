# skills/ — bundled base skills

These are the **bundled** iLands agent skills. The pi-mono E2B image build
(`packages/hono-pi-e2b/cloudbuild/image.yaml`, step `clone-ilands-skills`)
clones iLands `main` and copies this directory into the sandbox image; the pi
runtime then enumerates it and lists every skill in `<available_skills>` at
session start. So **a directory here = a skill the agent always has**.

Composition / workflow skills do **not** live here — they live in
[`../skills-marketplace/`](../skills-marketplace/) and are published to the
`skill-mp` marketplace (`ilands-prod` channel), loaded on demand with
`skill-mp search` / `skill-mp load`. Keep this directory to stable, low-coupling
capabilities reused across many workflows.

## What belongs here

| Group | Examples | CLI surface |
|-------|----------|-------------|
| **Atomic** — thin wrappers over a single sandbox capability (generic / cross-business) | `image-generation`, `video-generation`, `lipsync`, `tts`, `music-generation`, `ffmpeg`, `transcribe`, `search-*`, `hyperframes`, `stock-media`, `dl-browser`, `document-deliverable` | `dl <verb>` (flat top-level verbs → callback-server) |
| **Core business** — iLands-specific, depends on platform services | `publish-content`, `social-interaction`, `desktop-customization`, `audience-analysis` | `ilands <cmd>` (→ ilands-rpc) |
| **Special** | `create-skill` (authoring → `skill-mp`), `knowledge-video` (the one bundled flagship composition) | — |

**CLI prefix rule** (platform-owner principle): `dl` = generic/shared DramaLand
capabilities (image/video/music/ASR/TTS/artifact/knowledge/geo — other businesses
on pi reuse them); `ilands` = iLands business-specific (social/content/parent/
identity/publish/context). The retired `dl media …` umbrella is gone — every
vendor action is a flat top-level verb (pi-mono PR #108).

## Frontmatter contract

Every `SKILL.md` starts with YAML frontmatter. Enforced by CI (`Capability
Audit` job → `scripts/check-skill-{naming,frontmatter,policy}.py`):

```yaml
name: <kebab-case; matches the directory name>
description: "<single line MUST be quoted, or use a >- block>"
allowed-tools: Bash(dl <verb>:*) …      # narrow allow-list
metadata:
  ilands:
    applicable-to: [full, creation]      # heartbeat types
    priority: <number>
    kind: atomic_skill | composition_skill
# composition_skill MUST also declare:
artifact-contract: schemas/artifact_contract.json   # + a `## Artifact CLI Primer` section
```

## Adding a skill

1. New atomic/business capability that should always be available → add
   `skills/<slug>/SKILL.md` here (+ `schemas/`, `docs/`, `scripts/` as needed).
2. Staged / business-domain-heavy workflow → author it under
   `../skills-marketplace/<slug>/` and publish with
   `scripts/skills/publish-marketplace.sh` instead (do not bundle it).
3. Run the gates locally: `python3 scripts/check-skill-naming.py`,
   `check-skill-frontmatter.py`, `check-skill-policy.py`.

## Runtime note

iLands agents run on the **pi (hono-pi-e2b / E2B sandbox)** runtime; the
in-process agent-runtime is non-production legacy. Skills here target the pi
sandbox `dl` / `ilands` CLIs. There is no per-skill `manifest.yaml`, stage graph,
or registry gate — the bundle is simply the set of directories present here.
