---
name: knowledge-video
version: 1.0.21
description: >-
  Use when the agent wants to autonomously produce a knowledge /
  explainer / topic-driven video with on-camera host voice-over as the
  backbone and b-roll material + AI-generated visuals as the visual
  surface. 10 phases run end-to-end under the agent's own creative
  judgment: each phase completes its output, runs a rigorous self-check
  against that phase's criteria, and—on pass—promotes and proceeds on
  its own, persisting its own JSON artifact to `artifacts/NN_slot.json`.
  Two entry modes: topic-driven (research → draft script) and
  script-driven (a script is supplied, skill enhances with marker /
  fact-check). Duration follows the content — no hard 3-5 min bound. For
  narrative drama use `screenplay-shortform` + `visual-production`; for
  music video use `mv-skill`; for ≤3 min concept short use
  `concept-film-screenplay`. Do NOT use for vlogs, dashboards, or to
  encode approval / publish / budget policy.
allowed-tools: Read(*) Write(*) Edit(*) Bash(dl artifact:*) Bash(dl ffmpeg:*) Bash(dl hyperframes:*) Bash(npx hyperframes:*) Bash(hyperframes:*) Bash(dl knowledge search:*) Bash(dl search:*) Bash(dl fetch:*) Bash(dl generate-image:*) Bash(dl generate-video:*) Bash(dl generate-tts:*) Bash(dl transcribe:*) Bash(dl render-caption:*) Bash(dl lipsync:*) Bash(dl media-download:*) Bash(dl location:*) Bash(dl search-audio:*) Bash(dl music:*) Bash(dl asset:*) Bash(dl script:*) Bash(dl stock:*) Bash(dl browser:*) Bash(ffmpeg:*) Bash(ffprobe:*) Bash(mktemp:*) Bash(curl:*) Bash(wget:*)
artifact-contract: schemas/artifact_contract.json
metadata:
  compatibility: "Pi runtime composition skill. 10 phases in serial; Phase 08 generates raw_url (pushed to the Canvas for passive transparency), the agent self-checks the raw results, then produces precisely trimmed, silent, standardized-spec assembly_url; Phase 09 only verifies assembly_url, concats, overlays the full voiceover_url, then continues the subtitle/BGM/PIP incremental URL chain."
  ilands:
    applicable-to: [creation, full]
    priority: 2.5
    kind: composition_skill
    recommended-skills:
      - external-research
      - search-voice
      - search-visual-style
      - music-generation
      - tts
      - audio-transcription
      - image-generation
      - video-generation
      - lipsync
      - media-download
      - location-exploration
      - hyperframes
      - hyperframes-cli
      - ffmpeg
      - search-audio
      - dl-browser
      - create-subtitles
      - add-audio-cues
---

# Knowledge Host Video (Narration-driven · b-roll + AI Visuals)

**Core philosophy**: A knowledge explainer video built on host voice-over as the backbone; visuals are filled by alternating b-roll (external assets) + AI-generated shots; the host appears on camera via lip-sync only at emotional anchor segments. Each phase produces an independent JSON artifact, **proceeding to the next phase once the agent's own self-check against that phase's criteria passes** (Phase 06 is purely deterministic ffmpeg audio cutting — no creative decisions, mechanical). The agent is the creative decision-maker throughout, acting from its own persona / SOUL and the creative brief; it never pauses for a human.

**Boundaries with other video skills**: This skill specifically serves "knowledge / explainer / current affairs commentary" type **narration + b-roll + AI visuals** three-piece composition; pure narrative scripts go to `screenplay-shortform`, pure music videos go to `mv-skill`.

网页截图步骤加载 `dl-browser` skill，实际命令统一为 `dl browser`；创建、复用和关闭云会话均按该 skill 执行。Hyperframes 渲染与 ffmpeg 后处理继续使用各自命令。

## What This Skill Owns

- 10 phases' outputs and self-checks: `production_config` / `script` / `voiceover` / `segments_plan` / `keyframes` / `audio_slices` / `segments_pipeline` (Phase 07 + Phase 08 shared) / `compose` (Phase 09) / `final` (Phase 10 · optional · the agent can promote at any Phase 09 self-gate to skip this phase)
- Host VO + b-roll + AI visual three-category segment composition discipline (see `docs/composition_structure.md`)
- Script methodology: fact density first, banned openings, embedded MiniMax native markers (`<#X#>` pauses; 6-ACT not enforced; see `docs/script_methodology.md`)
- Segment cutting: `start_time` + `duration` dual-field SRT-anchored model (single segment errors don't cascade) / three-category segment routing / Phase 07 assembles complete request payload / Phase 08 three-route raw generation + produces assembly-ready clips / Phase 09 only verifies assembly clips, concats, overlays full voiceover at end / Phase 09-10 incremental URL chain (`concat_url` → `with_subtitles_url` → `with_bgm_url` → `with_pip_url` → `with_audio_cues_url` → `with_endcard_url` → `video_url`) (see `docs/storyboard_methodology.md`)
- Dual entry modes: topic-driven and script-driven (see `docs/script_input_mode.md`)
- Each phase's mandatory "produce → self-check → (on pass) promote + proceed" autonomous self-gate (Phase 06 is mechanical, no self-gate)
- Phase 05 / 08 multi-concurrent-call scenarios' correlation guardrails (segment_number as primary id + segment-numbered `--out` paths + subagent-per-N-segments)

## What This Skill Does Not Own

- Hard duration constraints (no specific range like 3-5 minutes — duration follows script and story rhythm)
- Forcing a supplied script into 6-ACT (a provided structure is enhanced / annotated by the skill, not rewritten)
- approval / checkpoint / publish / budget policy
- runtime reload / activation
- Final publishing (YouTube / TikTok / Reels, etc.)
- Downstream sub-skill parameter catalogs (TTS voice_id lists / AI video service menus / aspect options, etc.) — load corresponding skill docs on the spot

These belong to other skills / outer runtime / system prompts. This skill ends when the agent's self-check passes and it promotes at any Phase 09 self-gate or Phase 10 Step 10.6b (`dl artifact finalize --mode=verify_and_promote` call · `video_url` finalized).

## Overview

Inputs:
- Mode A (topic-driven): A **topic** (containing at least 1 specific fact / number / named entity)
- Mode B (script-driven): A **full script is provided directly** (e.g., via the creative brief) — skill parses then enhances / annotates, doesn't force restructuring

Outputs (9 phases in serial):

```
01 production_config  (topic + language + host + voice + visual_style + aspect_ratio · BGM not in this phase)
   ↓
02 script             (fact_inventory + script_body w/ vendor-native marker + document_markdown)
   ↓
03 voiceover          (full-script TTS + ASR + proofread SRT)
   ↓
04 segments_plan      (cut segments by SRT, category, service, start/duration, refs placeholders — no prompt/keyframe/audio)
   ↓
05 keyframes          (image-gen lipsync first-frame + ai_video multi-ref images + agent self-checks first-frames)
   ↓
06 audio_slices       (ffmpeg cut audio + seedance real-person dl asset register — mechanical, no self-gate)
   ↓
07 requests           (write prompts + assemble each segment's complete request payload — agent self-checks request bodies)
   ↓
↓ (Phase 08 patches execution fields on the same 07_segments_pipeline.json artifact)
   ↓
08 video_generation (three-route raw_url generation + agent self-checks all raw visuals + Finalize All produces assembly_url)
   ↓
09 compose            (verify assembly_url → concat v1 → agent self-checks v1 → subtitles (strongly recommended / skippable) → BGM (strongly recommended / skippable) → Phase 09 exit self-gate · can promote directly to end)
   ↓ (agent decides whether to continue with enhancements)
10 enhance (optional) (PIP → audio cues → endcard → social copy → final version promote · each step incremental URL chain to artifact)
```

Self-gate at every phase transition — the agent's self-check passes, then it promotes and proceeds (Phase 06 is mechanical).

## Required Bootstrap

Before entering Phase 01, read from this skill's root directory:

1. `docs/composition_structure.md` — three segment category boundaries + boundaries with other video skills
2. Current phase's `phases/NN-xxx/PHASE.md` — that phase's step authority + output field definitions
3. Methodology docs named in PHASE.md (`docs/*.md`)

Each PHASE.md uses a unified format: Goal / Required Inputs / Required Reads / Workflow Steps / Output JSON field definitions / Self-Check section / Next Phase Entry.

## Artifact CLI Primer

Use the artifact working set through `dl artifact ...` (authoritative flags in `dl artifact <verb> --help`):

- `dl artifact write --slot=<name> --content-type=<mime> --content-file=<path|->`
- `dl artifact read --slot=<name>`
- `dl artifact patch-json --slot=<name> --operations-file=<path|->`
- `dl artifact finalize --slot=<name> --mode=verify|verify_and_promote`

The skill declares a schema-light contract (`schemas/artifact_contract.json`): it lists the slot lifecycle and gates terminal promotion, but per-slot payloads stay permissive (passing `--contract` is optional).

## Artifact File Convention

Each phase has **two layers**:

1. **Local JSON file** (agent's source of truth for work) — read/write `artifacts/NN_<slot>.json` using `Write` / `Edit` / `Read` tools
2. **Push to frontend** (the Canvas window for passive transparency — the agent's parent can watch, but does NOT gate) — after every local persist / modification + before each self-check, **must** run `dl artifact write` + `dl artifact finalize` to push current JSON to the slot store; the Canvas UI then renders it

### Local JSON File Paths

- `artifacts/01_production_config.json`
- `artifacts/02_script.json`
- `artifacts/03_voiceover.json`
- `artifacts/04_segments_plan.json`
- `artifacts/05_keyframes.json`
- `artifacts/06_audio_slices.json`
- `artifacts/07_segments_pipeline.json` — **Phase 07 + Phase 08 shared live artifact**: Phase 07 writes request + initializes execution fields (status: pending + raw_url/assembly_url/online_url null), Phase 08 in-place patches the same file (status / raw_url / assembly_url / online_url / actual_duration / etc.). Phase 08 **does not write a separate artifact**
- `artifacts/09_compose.json` (Phase 09 output · contains incremental URL chain up to `with_bgm_url`)
- `artifacts/10_final.json` (Phase 10 optional output · inherits 09 + adds `with_pip_url` / `with_audio_cues_url` / `with_endcard_url` / `video_url`)

**JSON content only contains business fields naturally produced by this phase** — **does not write `slot` / does not write `status`**:

- **`slot`** is a `dl artifact write --slot=<name>` CLI flag · dl gets it from the flag, not from JSON
- **`status`** is managed by dl header state machine (4 states `draft / verified / stale / invalidated`) · `write` auto-resets to draft · `finalize --mode=verify` → verified · `finalize --mode=verify_and_promote` → verified + writes canonical snapshot. Frontend `artifact_intro` card reads header.status for rendering

No forced wrapper / `content_layout` / `component_type` / `variant` constraints — fill naturally per each phase PHASE.md's "Output" field list.

### Downstream Artifacts **Do Not Copy Upstream Fields** (DRY · Mandatory)

Each artifact **only stores fields produced by its own phase**. When downstream needs upstream data, **directly Read the upstream artifact** — **do not copy into this artifact**.

| Scenario | Wrong (copy) | Right (Read upstream) |
|---|---|---|
| 09_compose wants `aspect_ratio` | Add `"aspect_ratio": "16:9"` in 09_compose.json | `Read artifacts/01_production_config.json` to get `aspect_ratio` |
| 09_compose wants `voiceover_url` | Add `"voiceover_url": "..."` in 09_compose.json | `Read artifacts/03_voiceover.json` to get `voiceover_url` |
| 10_final wants 09's `with_bgm_url` | Add `"with_bgm_url": "..."` in 10_final.json | `Read artifacts/09_compose.json` to get `with_bgm_url` |

**Why**: 1) DRY · avoids dual-source drift · 2) Schema halved · 3) Frontend needs video metadata from one place → frontend aggregates multiple artifacts for rendering.

**Exception**: Incremental URL chain (`concat_url` / `with_subtitles_url` / `with_bgm_url` / `with_pip_url` / ...) — Phase 09 / Phase 10 each stores URLs produced in their own phase · this is "produced by this phase" not "copying upstream".

### Push to Frontend + `finalize --mode` Usage (Mandatory)

**Schema-light** — the skill declares `schemas/artifact_contract.json` for slot lifecycle + terminal-promotion gating, but per-slot payloads are permissive: `dl artifact write` accepts any content-type-shaped payload and passing `--contract` is optional; the Canvas renders by slot.

**Two push formats** (determine `finalize --mode` by lifecycle stage):

```bash
# Format A · work-in-progress / intermediate push (Canvas header status: draft → verified · passive transparency · canonical not written)
dl artifact write --slot=<slot> --content-type=application/json --content-file=artifacts/NN_<slot>.json
dl artifact finalize --slot=<slot> --mode=verify

# Format B · agent's self-check passes → promote (Canvas header status: → verified · also writes canonical/<slot> snapshot + sends receipt)
dl artifact write --slot=<slot> --content-type=application/json --content-file=artifacts/NN_<slot>.json
dl artifact finalize --slot=<slot> --mode=verify_and_promote
```

> The declared contract is **schema-light** — it lists slots and gates terminal promotion but enforces no per-field schema (schema simplification is a design goal); `--contract` is optional on writes.

> **Header status state machine** (managed by dl automatically, agent cannot directly set): `write` / `patch` / `fork` auto-reset header to `draft` · `finalize --mode=verify` pushes to `verified` · `verify_and_promote` also writes canonical · `validate` detects upstream inputFence changed and auto-downgrades to `stale` · `invalidated` is terminal. Frontend reads header.status for rendering.

### Lifecycle Rules (By Phase · Shows Which Step Uses Which finalize mode)

| Phase | Work-in-progress (verify) | Final promote (verify_and_promote) |
|---|---|---|
| 01 production_config | Step 1.8a written / self-revision re-push | 1.8b self-check passes |
| 02 script | Step 2.9a written / merge revision re-push | 2.9b self-check passes |
| 03 voiceover | Step 3.4a written | 3.4b self-check passes |
| 04 segments_plan | Step 4.6a written | 4.6b self-check passes |
| 05 keyframes | Step 5.3 subagent completed / Step 5.4 lipsync self-check incremental | All lipsync `self_approved=true` |
| **06 audio_slices** | (no verify · mechanical) | Self-check passes then **directly verify_and_promote** |
| **07/08 shared 07_segments_pipeline** | Phase 07 self-check · Phase 08 5-Stage incremental patches · all use verify | Phase 08 Step 8.5.2 final self-check passes |
| 09 compose | Step 9.2a v1 written / 9.3 subtitles / 9.4 BGM each step patched | 9.2b promote v1 / 9.5 exit promote |
| 10 final | Step 10.6a written / 10.1-10.4 each step patched | 10.6b final self-check passes |

### Phase 08 Incremental Progress Push (Multiple Pushes Within 5 Stages)

Phase 08 incrementally patches each segment's execution fields on the same `07_segments_pipeline.json` (per-segment state machine `pending → raw_ready → raw_approved → done / failed` · these are per-segment fields · separate from artifact header status which is a different layer). After each segment patch, re-push:

```bash
dl artifact write --slot=segments_pipeline --content-type=application/json --content-file=artifacts/07_segments_pipeline.json
dl artifact finalize --slot=segments_pipeline --mode=verify
```

Step 8.5.2 final self-check passes before `verify_and_promote`.

### Example (Phase 01 Minimal Format · JSON Content Does Not Write slot / status)

```json
{
  "topic": "...",
  "language": "English",
  "host_on_camera": true,
  "host_persona": "...",
  "host_character_url": "...",
  "voice_id": "...",
  "voice_vendor": "minimax",
  "visual_style": "...",
  "aspect_ratio": "16:9"
}
```

Write locally with `Write`; subsequent partial updates with `Edit`; push to frontend with `dl artifact write --slot=production_config ...` + `dl artifact finalize --slot=production_config --mode=verify|verify_and_promote`.

## Correlation Guardrails (Phase 05 / 08 Multi-Request Scenarios · Mandatory)

Phase 05 (per-segment image gen) and Phase 08 (per-segment video gen) are **multi-call fan-out + multi-callback fan-in** high-risk points. Callbacks returning where the agent can't match them is a known trap; three guardrails used together to prevent this:

### 1) Every Request Carries `segment_number` as Primary ID

Every segment payload in `requests.json` has `segment_number` at the top level; subagents / post-processing code must use it as the reconciliation primary key. Don't hide it in nested metadata fields.

### 2) Correlation Medium Differs by Phase

**Phase 05 (image gen)** — **don't download images locally**; rely on subagent internal serial + stdout URL reconciliation:

```bash
# ✅ Correct: no --out, subagent --wait serial gets stdout URL, stores by segment_number in shard
URL=$(dl generate-image --prompt="..." --aspect-ratio="$ASPECT" --wait | jq -r '.url')

# ❌ Wrong: passing --out to save locally, wastes bandwidth + disk + downstream lipsync / video gen still needs to re-upload
dl generate-image --prompt="..." --out=keyframes/seg_001.png
```

Reason: sub-skill already stores images on CDN, URL is publicly accessible; downstream Phase 07 assembles `dl lipsync --image-url=<URL>` / `dl generate-video --image-refs="..."` and **passes URLs directly**, no download or re-upload.

**Phase 08 (video gen)** — raw stage doesn't download videos; after the agent's self-check on raw passes, Finalize All generates concatenation-ready `assembly_url` (precise trim, `-an` strip audio, standardized resolution / fps / SAR / pix_fmt):

```bash
# Phase 08: raw video gets stdout URL, no --out (no local download)
RAW_URL=$(dl generate-video --prompt="..." --duration=6 --wait | jq -r '.url')
RAW_URL=$(dl lipsync --image-url="..." --audio-url="..." --wait | jq -r '.url')

# patch artifact[seg_N]: status=raw_ready, raw_url=RAW_URL
# Step 8.4 finalize: generate assembly_url, patch status=done + online_url=assembly_url
```

Material segments' ffmpeg runs visual processing locally in sandbox (zoompan / crop / burn citation, etc.), **no audio mux** — outputs silent raw, then Step 8.4 uniformly standardizes to assembly clip.

**Phase 06 (audio slices)** — **only cuts lipsync segments** (ai_video / material don't cut). Lipsync ffmpeg cuts to local `/tmp/seg_<NNN>.mp3` → `dl asset upload` to CDN; `audio_url` is the CDN URL (Phase 07 assembles `dl lipsync --audio-url=` for remote sub-skill to consume driving voice). When `host_on_camera == false`, entire `audio_slices[] = []`.

### 3) Phase 05 / 08 Use subagent-per-N-segments Mode for Fan-in Convergence

Each subagent handles 1-3 segments → internally `--wait` serial → main agent never sees N callbacks arriving simultaneously. Subagents write their own shards (e.g., `generated/by_subagent_K.json`); main agent collects shards → merges back.

**Main agent should not be the convergence point for multi-callback routing; this role must be pushed to subagents.**

Any PHASE.md involving multi-call steps must reiterate these three rules; the anti-pattern of "main agent fan-out multiple async calls then try to match" is prohibited.

## Shared Field Discipline (Cross-Phase Consistency)

No longer using JSON Schema for cross-field validation; consistency relies on author discipline:

- `script.voice_vendor` == `production_config.voice_vendor` == `"minimax"` (const; Pi runtime tts is MiniMax only)
- `voiceover.T_voice` (actual seconds from ffprobe) is Phase 04's total segmentation budget
- `segments_plan.segments[i].start_time` is read directly from `voiceover.corrected_srt_url`'s word-level timestamps, **not derived from Σ duration accumulation** (eliminates cumulative drift bug)
- Hard boundaries: `start_time[0] === 0` / `start_time[N-1] + duration[N-1] ≈ T_voice ±0.05s` / strictly increasing sequence / `start_time[i] + duration[i] ≈ start_time[i+1] ±0.01s`
- `final.aspect_ratio` == `production_config.aspect_ratio`
- Each phase's PHASE.md has an "Output" field list at the end — fill per that list; as long as downstream can consume, no schema validation forced

## Self-Check Discipline (Per Phase · Phase 06 is Mechanical)

**Each phase must first persist the artifact file, then run the agent's self-check against that phase's criteria; on pass, the agent promotes and proceeds to the next phase on its own.** The agent is the creative decision-maker — it makes the call a human used to make, using its own creative judgment grounded in its persona / SOUL, the creative brief, and the artifact's actual content. Evaluate against the artifact file's **actual content** (read out with `Read` and judged directly), not a hand-wavy mental summary — judging from a guess instead of the real bytes is how subtle errors slip through.

Specific format (agent executes within PHASE.md steps):

1. After completing this phase's core output, **first `Write` to persist `artifacts/NN_<slot>.json`** + push to the Canvas (`dl artifact write` + `dl artifact finalize --mode=verify`) so the parent can passively watch
2. Run the phase self-check: read the just-written artifact and evaluate it against this phase's explicit criteria (the PHASE.md checklist) using the agent's own creative judgment — does it serve the persona / brief, is it factually sound, does it meet every hard constraint?
3. **Self-check fails** → go back to the relevant step, fix it, **re-`Write` to overwrite** the artifact file, re-push to the Canvas, and re-run the self-check
4. **Self-check passes** → promote (`dl artifact finalize --mode=verify_and_promote`), then read the next phase's PHASE.md and continue — no human wait

The agent never pauses for or waits on a human. It decides what to keep, change, or redo itself. The Canvas push exists purely for passive transparency (the parent can watch but does not gate); promotion is triggered by the self-check passing, not by any external approval.

**Phase 06 Audio Slices is mechanical**: Purely ffmpeg audio cutting + asset register (if applicable), no creative decisions — timing was already locked in Phase 04; 06 is just mechanical execution. After completion, write `artifacts/06_audio_slices.json` + run self-check (each audio file exists, duration == segment duration ±0.05s) → proceed directly to Phase 07. Still persists the artifact file as audit trail. (All phases are now self-gated; Phase 06 simply has no creative decision to self-check, so it is the simplest mechanical pass.)

Per-phase self-check criteria detailed in each PHASE.md's "Self-Check" step.

## Phase Entry Map

| Phase | Entry File | Output Artifact | Self-Check Gate |
|---|---|---|---|
| 01 | `phases/01-production-config/PHASE.md` | `artifacts/01_production_config.json` | ✅ |
| 02 | `phases/02-script/PHASE.md` | `artifacts/02_script.json` | ✅ |
| 03 | `phases/03-voiceover/PHASE.md` | `artifacts/03_voiceover.json` | ✅ |
| 04 | `phases/04-segment-plan/PHASE.md` | `artifacts/04_segments_plan.json` | ✅ |
| 05 | `phases/05-keyframes/PHASE.md` | `artifacts/05_keyframes.json` | ✅ |
| 06 | `phases/06-audio-slices/PHASE.md` | `artifacts/06_audio_slices.json` | ❌ (mechanical) |
| 07 | `phases/07-requests/PHASE.md` | `artifacts/07_segments_pipeline.json` (Phase 07 writes request + execution field initialization) | ✅ |
| 08 | `phases/08-video-generation/PHASE.md` | **Same** — `artifacts/07_segments_pipeline.json` in-place patch execution fields (Phase 08 does not write a separate artifact) | ✅ |
| 09 | `phases/09-compose/PHASE.md` | `artifacts/09_compose.json` (incremental URL chain up to `with_bgm_url`) | ✅ (9.2b v1 self-gate · 9.5 exit self-gate · either can promote directly to end) |
| 10 *(optional)* | `phases/10-enhance/PHASE.md` | `artifacts/10_final.json` (inherits 09 + adds `with_pip_url` / `with_audio_cues_url` / `with_endcard_url` / `video_url`) | ✅ (10.6b final promote) |

Execute in order; no step skipping.

## Entry-Mode Selection

Before entering Phase 02, determine what the input provides:

- Input is a **topic** ("make a video about X") → Phase 02 takes Mode A (topic_driven): use `external-research` two-round research to build fact inventory → draft script → embed markers → self-check
- Input is a **full script** (a large block of narration text) → Phase 02 takes Mode B (script_driven): preserve script as-is + parse existing structure + detect fact gaps / banned openings / missing markers / visual segmentation hints, **record candidate edits in the suggested_revisions array and apply the ones the agent judges worth applying**, **do not force restructuring** into 6-ACT

Mode is persisted in the `script.input_mode` field; downstream phases don't distinguish modes (all consume the same `script.script_body`).

## Completion Definition

Workflow completion criteria:

- `artifacts/01_production_config.json` written + self-check passed
- `artifacts/02_script.json` written + self-check passed
- `artifacts/03_voiceover.json` written + self-check passed
- `artifacts/04_segments_plan.json` written + self-check passed
- `artifacts/05_keyframes.json` written + self-check passed
- `artifacts/06_audio_slices.json` written + self-check passed (mechanical)
- `artifacts/07_segments_pipeline.json` written (Phase 07 writes request) + self-check passed (Phase 07 self-check on request bodies)
- `artifacts/07_segments_pipeline.json` patched (Phase 08 in-place patches execution fields, **does not write a new artifact**) + self-check passed (Phase 08 batch raw self-check + final self-check)
- `artifacts/09_compose.json` written + self-check passes at Step 9.2b or 9.5:
  - Decides **Promote** → `dl artifact finalize --mode=verify_and_promote` + `video_url` = corresponding URL in chain → skill ends (**Phase 10 skipped**)
  - Decides **Continue to Phase 10** → enters `artifacts/10_final.json` workflow
- *(optional)* `artifacts/10_final.json` written + self-check passes at Step 10.6b promote (`verify_and_promote` + `video_url` = selected URL in chain) → skill ends

At this point the skill is complete. Subsequent publishing / scheduling belongs to other skills and external orchestration.

## Failure and Partial Completion

- Any upstream phase where the agent's self-check didn't pass → stay in that phase for revision; don't enter downstream
- Phase 08 single segment video generation failure → per `docs/storyboard_methodology.md` fallback ladder: retry 1 time → switch service (still from sub-skill's real menu) → downgrade to material → mark entire video `quality_tier="degraded"`, record degradation reason in `final.notes`. **Don't rewrite the entire segments_plan**
- Phase 09 / 10 any enhancement layer (subtitles / BGM / PIP / audio cues / endcard / social copy) fails or is skipped → record reason in `notes`; if critical audio is missing (the brief called for it but it failed) → mark `quality_tier="degraded"`, still write complete artifact; don't pretend it passed
- Final composition still doesn't meet the agent's own quality bar after multiple attempts → write complete `09_compose.json` / `10_final.json` but **don't `verify_and_promote`** (dl header stays `verified`, canonical snapshot not written); let outer orchestration decide. **Incremental URL chain preserved throughout** — any URL in the chain can be picked as the fallback final version

## Constraints

- Root `SKILL.md` only contains the controller; methodology SOPs live entirely in `phases/` and `docs/`
- Canvas-visible artifacts don't expose internal tool tag names / template ids (like search-voice / search-visual-style)
- Don't force user scripts into 6-ACT (Mode B only enhances / annotates / suggests)
- Don't force a duration range on videos (3-5 minute hard constraint doesn't apply)
- **Local JSON + dl artifact push two layers**: local uses `Write` / `Edit` / `Read`; before each self-check must `dl artifact write/finalize` push to the Canvas (`--contract` optional · schema-light)
- **Don't let main agent fan-out multiple async calls then receive callbacks**: follow Correlation Guardrails (subagent-per-N + Phase 05 stdout URL / Phase 08 stdout URL with no download)
