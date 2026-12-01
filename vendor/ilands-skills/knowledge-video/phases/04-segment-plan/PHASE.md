# Phase 04: Segment Plan (Segmentation · Category · Service · Timing)

## Goal

Cut the voiceover into N segments based on corrected SRT word-level timestamps, decide each segment's `category` / `service` / `start_time` / `duration` / `references` placeholders, and persist as `artifacts/04_segments_plan.json`.

**What this phase does NOT do**:

- ❌ Does not write video prompts (left to Phase 07)
- ❌ Does not generate keyframes (left to Phase 05)
- ❌ Does not cut audio (left to Phase 06)
- ❌ Does not run `dl asset register` (left to Phase 06)
- ❌ Does not calculate `provider_request_duration` (left to Phase 07, because it's calculated based on provider limits)

## Required Inputs

- `artifacts/01_production_config.json`
- `artifacts/02_script.json` (contains `script_body`)
- `artifacts/03_voiceover.json` (contains `corrected_srt_url` + `T_voice`)

## Required Reads

- `docs/composition_structure.md` (three segment category decision table + lipsync ratio soft suggestion)
- `docs/storyboard_methodology.md` "Service Selection Priority" section (for choosing ai_video service) + "AI Fallback Duration Quick Reference" section (for ai_video segment duration limits) + "Category: `material`" section (rough cut strategy + visual_beats refinement is Phase 07's job)

## Workflow

### Step 4.0 — Segment Planning Execution Mode (recommended)

Phase 04 segment planning is a complex reasoning task. For non-trivial scripts, prefer launching a `gemini-3.1-pro` sub-agent to draft `segments[]`.

Give the sub-agent only: `production_config`, `script_body`, corrected SRT/word timestamps, `T_voice`, this PHASE's constraints, and the relevant rules from `docs/composition_structure.md` / `docs/storyboard_methodology.md`.

The sub-agent should return a JSON-ready `segments[]` draft with category/service/start_time/duration/title/subtitle/references_placeholders plus notes for ambiguous cuts. The main agent remains responsible for validation, artifact writing, the Canvas push, and the self-check.

### Step 4.1 — Read SRT Word-level Timestamps

Download and parse `03_voiceover.json.corrected_srt_url` for each word's `start` / `end` timestamps. The subsequent segmentation algorithm **reads word timestamps directly, not by accumulating durations**.

### Step 4.2 — Decide Segment Cuts (By Visual Elements, Not Just by Sentence)

**First read `01_production_config.json.host_on_camera`**:

- `host_on_camera == true` → segmentation can include lipsync / ai_video / material, all three categories
- `host_on_camera == false` → **lipsync category is prohibited**; only ai_video + material (script positions that would normally use lipsync for emotional anchors / hooks / host attitude → switch to ai_video or material); Phase 10 Step 10.1 PIP is entirely skipped

Scan script + SRT sentence by sentence / beat by beat:

- **lipsync** (only when `host_on_camera == true`): for emotional anchors / hooks / key turning points / host attitude
- **ai_video**: for abstract concepts / number reveals / historical recreations / unique visuals (when `host_on_camera == false`, also takes over emotional anchor positions from lipsync)
- **material**: for concrete items / current events / case anchors / "matching" assets for named entities

**Phase 04 is the rough cut stage · cut by voiceover beat / sentence, not by visual element changes**:

Visual changes within a material segment (one 12s segment needing 3 different assets) are decided by **Phase 07's `visual_beats[]` field** when writing prompts; Phase 04 only cares about **rough segment** beat boundaries.

**Per-segment duration limit by service** (reference `docs/storyboard_methodology.md` "AI Fallback Duration Quick Reference"):

| Category | Service | Per-segment Limit |
|---|---|---|
| `lipsync` | `dlai2v_pro` (fixed) | ≤ 15s |
| `ai_video` | `seedance-2-0` / `seedance-2-0-fast` / `kling-o3-ref2v` | ≤ 15s |
| `ai_video` | `dlim2v` | **6s or 10s, pick one** (planned ≤6→6 / 7-10→10 / >10 split segment) |
| `ai_video` | `dli2v3` | **≤ 8s** |
| `material` | n/a | ≤ 15s (rough segment convention; internal visual changes refined in Phase 07 via `visual_beats[]`) |
| `material` w/ `rendered_animation` form | n/a | ≤ 15s (hyperframes has no hard limit; aligned with others) |

**Rough cut discipline**:

- Cut rough segments, **don't force-cut for visual changes** — one voiceover sentence / beat per segment. 3-minute video typically 12-18 segments (not 50+)
- Segment length per the limits above: `lipsync` single segment 6-12s is common; `ai_video` by service (`dlim2v` 6/10, `dli2v3` ≤8, seedance/kling 5-12s); `material` 5-12s is common
- **Ratio (only when `host_on_camera == true`) ≈30% lipsync / ≈70% material+ai_video** (soft suggestion); when `host_on_camera == false`, all ai_video + material, no ratio constraint

Segmentation granularity reference `docs/composition_structure.md` "Decision Guide for Which Category for Which Script Sentence" table. Material segment `output_form` / `source_priority` / `visual_beats` segmentation are all decided in **Phase 07** — this phase doesn't worry about them.

### Step 4.3 — Calculate `start_time` + `duration` for Each Segment

**Algorithm** (per segment, **not derived from Σ duration accumulation**):

1. Decide the first word of this segment (in SRT) → that word's `start` field = `start_time`
2. Decide the last word of this segment (i.e., the word before the next segment's first word) → use **next segment's start_time** minus this segment's start_time = duration (last segment: `duration = T_voice − start_time`)
3. Verify:
   - `start_time[0] === 0` (first segment must start at 0)
   - `start_time` sequence strictly increasing
   - `start_time[i] + duration[i] ≈ start_time[i+1] ±0.01s` (adjacent sanity check)
   - `start_time[N-1] + duration[N-1] ≈ T_voice ±0.05s` (last segment reaches the end)

**Why not accumulate**: SRT-anchored dual fields written independently mean a **single segment error only affects that segment, doesn't cascade to all downstream segments**. If any segment is changed in a later gate, re-cutting only affects that segment.

### Step 4.4 — Assign `service` + `references` Placeholders for Each Segment

Each segment fills these fields (**`text` left empty / not written** — that's Phase 07's job):

| Field | Content |
|---|---|
| `segment_number` | 1, 2, 3, ... ascending |
| `category` | `lipsync` / `ai_video` / `material` |
| `start_time` | Precise decimal calculated in Step 4.3 (first segment === 0) |
| `duration` | Precise decimal calculated in Step 4.3, **per-segment limit by category + service per table above** (material rough segment ≤15s) |
| `title` | One-sentence role label (e.g., "Hook · host lipsync" / "ACT 2 · case material" / "Data chart · AI gen") |
| `subtitle` | Voiceover text fragment for this segment (copied directly from SRT) — the agent uses this in the Step 4.6 self-check to judge if segmentation is accurate |
| `service` | From sub-skill's real menu: lipsync fixed `dlai2v_pro`; ai_video per service priority table + duration limits; **material segments don't fill this** (output_form / source_priority / visual_beats all decided in Phase 07) |
| `references_placeholders` | **Placeholders**: see table below |

> Material segment `output_form` / `source_priority` / `visual_beats` are decided by Phase 07; this phase doesn't write them. `host_pip` is decided by the agent at Phase 10 Step 10.1 (recommended default: overlay on all material + ai_video · never on lipsync); Phase 04 doesn't write it.

**`references_placeholders` determined by category**:

| Category | references_placeholders |
|---|---|
| `lipsync` | `["keyframe", "audio1"]` — keyframe realized by Phase 05, audio1 realized by Phase 06 (lipsync driving voice slice, fed to `dl lipsync --audio-url=`) |
| `ai_video` | `[]` (no independent audio cut · Phase 09 Step 9.1 overlays full voiceover at end); seedance real-person segments add `["asset1"]`; multi-ref services can add `["image1", "image2"]` ... |
| `material` | `[]` (no independent audio cut · Phase 09 Step 9.1 overlays full voiceover at end); "keep original audio" use case (e.g., documentary ambient sound) moves to Phase 10 Step 10.2 ambience track |

> **Audio handling discipline**: Voiceover is replaced in Phase 09 Step 9.1 at the end using the full `voiceover_url`; Phase 06 / Phase 08 do not do audio mux. **`audio1` placeholder exists only for lipsync segments** — to feed lipsync sub-skill driving voice slice (sub-skill output video carrying driving voice is a side effect; Phase 09 will strip it). ai_video / material don't have `audio1`.

### Step 4.5 — Self-check (Mandatory)

- [ ] `start_time[0] === 0`?
- [ ] `start_time` sequence strictly increasing?
- [ ] `start_time[i] + duration[i] ≈ start_time[i+1] ±0.01s`?
- [ ] `start_time[N-1] + duration[N-1] ≈ T_voice ±0.05s`?
- [ ] Every segment's `category` ∈ {lipsync, ai_video, material}?
- [ ] **If `01_production_config.json.host_on_camera == false`: no segment has `category == "lipsync"`**? (`host_pip` is no longer decided in this phase; the agent decides it at Phase 10 Step 10.1)
- [ ] Every ai_video segment's `service` comes from sub-skill's real menu? lipsync segments have service fixed as `dlai2v_pro`?
- [ ] **Every segment's `duration` ≤ category + service corresponding limit**:
  - lipsync ≤ 15s
  - ai_video w/ seedance / kling ≤ 15s
  - ai_video w/ **`dlim2v` = 6s or 10s pick one** (not arbitrary value)
  - ai_video w/ **`dli2v3` ≤ 8s**
  - material ≤ 15s (rough segment; internal visual changes refined in Phase 07 via `visual_beats[]`)
- [ ] Rough segment awareness: **No segment is a "fine-grained ≤3s segment for visual changes"**? If so, merge back into rough segment (refinement left to Phase 07 visual_beats)
- [ ] `references_placeholders` filled per category table (material segments no longer have `output_form` / `source_priority` fields; those are Phase 07's)?

Any failure → fix the corresponding segment.

### Step 4.6 — Write + Self-Check (Mandatory, Before Entering Phase 05)

#### Step 4.6a — Write Artifact Locally + Push to Frontend

**Local** use `Write` tool to persist `artifacts/04_segments_plan.json` (format per Output Artifact below).

**Push to frontend** (intermediate state → verify):

```bash
dl artifact write --slot=segments_plan --content-type=application/json --content-file=artifacts/04_segments_plan.json
dl artifact finalize --slot=segments_plan --mode=verify
```

> After the self-check passes (Step 4.6b) → `dl artifact finalize --slot=segments_plan --mode=verify_and_promote` to enter Phase 05.

#### Step 4.6b — Self-Check the Segmentation

Read the just-written artifact and evaluate the segmentation:

```
Written to artifacts/04_segments_plan.json.
Segmentation structure (rough version; each segment only has subtitle + timing + service + refs placeholders; prompt / keyframe / audio left to later phases) ↓

Segment 1: Hook · host lipsync — subtitle: "This video covers…"
  start: 0.00s · duration: 4.23s · service: dlai2v_pro · refs placeholders: keyframe, audio1
Segment 2: ACT 2 · case material — subtitle: "The Strait of Hormuz…"
  start: 4.23s · duration: 8.0s · category: material · refs placeholders: (output_form / visual_beats decided in Phase 07)
Segment 3: Data chart · AI gen — subtitle: "Global energy consumption…"
  start: 7.04s · duration: 5.04s · service: seedance-2-0 · refs placeholders: image1
... total N segments
Last segment end = start[N-1] + duration[N-1] = <T>s (voiceover T_voice = <T_voice>s, deviation <±0.05s>) ✓

Self-check — is the structure sound?
- Each segment's category / service / duration fits the voiceover beat and the persona's pacing?
- All Step 4.5 hard boundaries pass (start[0]===0, strictly increasing, adjacency ±0.01s, last end ≈ T_voice ±0.05s)?
- Rough-cut discipline held (no fine-grained ≤3s visual-change segments; 12-18 segments for a 3-min video)?
```

If the self-check fails → change the offending segment's category / duration / cut, or re-cut (go back to Step 4.2), re-`Write`, re-push, re-check.

**Do not read `phases/05-keyframes/PHASE.md` before the self-check passes.**

## Output Artifact: `artifacts/04_segments_plan.json`

```json
{
  "voiceover_url_ref": "artifacts/03_voiceover.json#voiceover_url",
  "corrected_srt_url_ref": "artifacts/03_voiceover.json#corrected_srt_url",
  "T_voice": 187.42,
  "segments": [
    {
      "segment_number": 1,
      "category": "lipsync",
      "title": "Hook · host lipsync",
      "subtitle": "This video covers…",
      "start_time": 0,
      "duration": 4.23,
      "service": "dlai2v_pro",
      "references_placeholders": ["keyframe", "audio1"]
    },
    {
      "segment_number": 2,
      "category": "material",
      "title": "ACT 2 · case material",
      "subtitle": "The Strait of Hormuz carries 30% of global maritime oil…",
      "start_time": 4.23,
      "duration": 8.5,
      "references_placeholders": []
    },
    {
      "segment_number": 3,
      "category": "ai_video",
      "title": "Data chart · AI gen",
      "subtitle": "Global energy consumption…",
      "start_time": 7.04,
      "duration": 5.04,
      "service": "seedance-2-0",
      "references_placeholders": ["image1"]
    }
  ]
}
```

**Field descriptions**:

- `slot`: always `"segments_plan"`
- `voiceover_url_ref` / `corrected_srt_url_ref`: Pointer fields to 03_voiceover.json; downstream can read these URLs — actual URLs not duplicated in this artifact (avoids desync)
- `T_voice`: Copied from 03_voiceover.json, serves as sanity-check anchor for this phase's segmentation budget
- `segments[]`: Segment array, ascending by `segment_number`
  - `segment_number`: 1, 2, 3, ... ascending
  - `category`: `"lipsync"` / `"ai_video"` / `"material"`
  - `title`: One-sentence role label; the agent uses this at the self-check to track each segment's intent
  - `subtitle`: Voiceover text fragment for this segment (copied directly from SRT)
  - `start_time` / `duration`: Precise decimals, read directly from SRT word timestamps, **not accumulated**
  - `service`: lipsync fixed `"dlai2v_pro"`; ai_video per priority table + duration limits (`dlim2v` 6/10 / `dli2v3` ≤8 / seedance/kling ≤15); material doesn't fill this field
  - `references_placeholders`: String array listing element_id placeholders (Phase 05/06 realize them into complete references[] structure)

> **Material segments no longer have an `output_form` field** — this is decided in Phase 07 when writing prompts (`still_image` / `video_clip` / `rendered_animation` / `screenshot_citation`, pick one). Phase 07 also decides whether to use `visual_beats[]` (multiple visual transitions within one segment).
>
> **`host_pip` field removed from Phase 04** — decided by the agent at Phase 10 Step 10.1 (recommended default: overlay on all material + ai_video · never on lipsync).

## Next Phase Entry

After the self-check passes, read:

    phases/05-keyframes/PHASE.md

Enter next phase.
