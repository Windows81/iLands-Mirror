# Phase 06: Audio Slices (Cut Lipsync Driving Audio + Asset Register)

## Goal

Based on each **lipsync segment's** `start_time` + `duration` from `04_segments_plan.json`, cut corresponding audio slices from the full-script voiceover (as driving audio for the lipsync sub-skill); run `dl asset register` for seedance real-person reference segments to obtain asset_id. Persist as `artifacts/06_audio_slices.json`.

**Purely deterministic operation, no creative self-gate** — timing was already locked in Phase 04; this phase is just mechanical execution. Proceed to Phase 07 after the self-check passes.

**Only cut lipsync segments** (ai_video / material segments are not cut; voiceover is uniformly overlaid in Phase 09 Step 9.1). When `host_on_camera == false`, the entire video has no lipsync segments → `audio_slices[]` is an empty array.

## Required Inputs

- `artifacts/01_production_config.json` (contains `host_character_url`)
- `artifacts/03_voiceover.json` (contains `voiceover_url`)
- `artifacts/04_segments_plan.json` (segments timing + references_placeholders)

## Required Reads

- Load `asset` skill docs on the spot (`dl asset register` usage)

## Workflow

### Step 6.1 — List Each Lipsync Segment (Skip Others)

Scan `04_segments_plan.json.segments[]`:

- **Only `category == "lipsync"`** segments get audio slices cut
- `category == "ai_video" / "material"`: skip (Phase 09 uses the full voiceover for replacement, no segment slices needed)
- The `references_placeholders` containing `"audio1"` constraint still holds — lipsync segments must have the `audio1` placeholder; Phase 04 already guarantees this

When `host_on_camera == false`, the entire video has no lipsync segments → Step 6.1 outputs an empty list → Steps 6.2 / 6.3 lipsync branch processes 0 segments → still persist artifact + push as normal (`audio_slices[] = []`) + proceed to Phase 07.

### Step 6.2 — `ffmpeg` Cut Lipsync Driving Audio + Upload to CDN

Each segment **directly uses `start_time` + `duration`** (already written by Phase 04), **no cumulative calculation needed**:

```bash
# Cut → upload to CDN (lipsync sub-skill runs on Cloud Run, cannot access sandbox local files)
ffmpeg -y -ss <start_time> -i <voiceover_url> -t <duration> -c copy /tmp/seg_<NNN>.mp3
URL=$(dl asset upload /tmp/seg_<NNN>.mp3 --kind=audio | jq -r '.url')
# Store in 06_audio_slices.json for this segment's audio_url = <CDN URL>
```

**Notes**:

- `-ss` placed before `-i` (fast seek; input-side seek is N times faster than output-side seek and doesn't lose precision for audio codec copy)
- Output filename `/tmp/seg_<NNN>.mp3` (NNN is zero-padded three-digit segment number) — local tmp path; upload to CDN immediately after cutting

> **No need to parallelize** — ffmpeg audio cutting is fast (< 1s per segment), uploading is also fast; main agent running N segments sequentially is faster than spawning subagents.

### Step 6.3 — Run `dl asset register` for Seedance Real-Person Segments

Only when a segment satisfies:

- `category === "ai_video"`
- `service ∈ {"seedance-2-0", "seedance-2-0-fast"}`
- The prompt **will** reference real-person material (including host / other real-person refs)

then run asset register (note: this phase hasn't written prompts yet, but segments_plan determined the service; host reference implies real-person by default):

```bash
dl asset register --image-url=<host_character_url> --name="<host_persona>"
```

Returns `asset_id` string. Other real-person refs (non-host) are also registered the same way.

**No real person** (pure scene / objects / landscape) → don't run register.

> Determining "whether it references a real person" is implicitly decided during Phase 04 segment cutting: if a seedance segment is only drawing abstract data / landscapes, the segment_plan wouldn't have given it an `asset1` placeholder; only seedance segments that need the host / other real persons on screen would have `asset1` in references_placeholders.

### Step 6.4 — Self-check (Mandatory)

- [ ] Every `category == "lipsync"` segment has a corresponding `audio_slices[]` entry (`audio_url` is a CDN URL starting with `https://...`)?
- [ ] No `ai_video` / `material` segment appears in `audio_slices[]` (these two categories don't cut audio)?
- [ ] Each lipsync audio's `ffprobe -v error -show_entries format=duration` measured duration == segment.duration ±0.05s?
- [ ] Each lipsync audio file size > 0 (immediately catch if ffmpeg produced empty output)?
- [ ] All segments with `references_placeholders` containing `asset1` have obtained asset_id?
- [ ] asset_id string format is valid (non-empty / not a placeholder string)?
- [ ] When `01_production_config.host_on_camera == false`: `audio_slices[]` is an empty array (no lipsync segments to cut)?

Any failure → fix the corresponding segment. Common failures:

- `start_time + duration > T_voice` → go back to Phase 04 to fix timing
- audio file size 0 → check ffmpeg stderr, commonly `-ss/-t` swapped / voiceover_url expired
- `dl asset register` error → check `host_character_url` accessibility

### Step 6.5 — Write Artifact Locally + Push to Frontend

**Local** `Write artifacts/06_audio_slices.json`:

```json
{
  "audio_slices": [
    {
      "segment_number": 1,
      "category": "lipsync",
      "audio_url": "https://r2.cdn.../audio_seg_001_<hash>.mp3",
      "duration_actual": 4.231
    },
    {
      "segment_number": 5,
      "category": "lipsync",
      "audio_url": "https://r2.cdn.../audio_seg_005_<hash>.mp3",
      "duration_actual": 6.812
    }
  ],
  "asset_registrations": [
    {
      "segment_number": 12,
      "element_id": "asset1",
      "asset_id": "asset_xxx",
      "source_image_url": "<host_character_url>",
      "name": "<host_persona>"
    }
  ]
}
```

`duration_actual` is the ffprobe measured duration (not the plan's `duration`) — Phase 07 uses this when assembling the request; if it drifts more than 0.05s from the plan, issue a warning.

**Push to frontend** (**no creative self-gate · directly verify_and_promote in one shot**):

```bash
dl artifact write --slot=audio_slices --content-type=application/json --content-file=artifacts/06_audio_slices.json
dl artifact finalize --slot=audio_slices --mode=verify_and_promote
```

**Proceed directly to Phase 07, no creative self-gate.** Self-check pass + promote completion is sufficient.

## Output Artifact: `artifacts/06_audio_slices.json`

Format per Step 6.5 complete example. **Field descriptions**:

- `slot`: always `"audio_slices"`
- `audio_slices[]`: one entry per `lipsync` segment (**lipsync only · ai_video / material don't cut audio**); empty array when `host_on_camera == false`
  - `category`: always `"lipsync"`
  - `audio_url`: CDN URL (`https://...`) — Phase 07 assembles `dl lipsync --audio-url=<URL>` for the remote sub-skill to consume
  - `duration_actual`: ffprobe measured, must match plan duration ±0.05s to pass
- `asset_registrations[]`: seedance real-person segment asset registration results — Phase 07 assembles into `--ark-asset-ids` in the request

## Next Phase Entry

After self-check passes, directly read:

    phases/07-requests/PHASE.md

**No creative self-gate** — Phase 06 is purely mechanical execution; timing was already locked in Phase 04; errors in this phase will be immediately exposed when Phase 07/08 assembles / runs video generation, so they don't need a separate creative self-check checkpoint.
