# Phase 09: Compose (v1 Baseline + Subtitles + BGM · Agent Can Skip Subtitles / BGM)

## Goal

Combine Phase 08's N `assembly_url` segments into a v1 baseline with voiceover; after the v1 self-check passes, **strongly recommend** doing subtitles + BGM (each step is an independent ffmpeg + upload new URL + patch artifact · the agent can skip either). At the Phase 09 exit, the agent decides to promote this version as final / enter Phase 10 for more enhancements (PIP / audio cues / endcard / social copy).

**What this phase does NOT do**: PIP / audio cues (SFX/Stinger/AMB) / endcard / social copy — all in Phase 10.

## Incremental URL Chain (Core Design)

```
concat_url           ← Step 9.1  v1 baseline (concat + voiceover only)
with_subtitles_url   ← Step 9.3  subtitle burn (skipped → == concat_url)
with_bgm_url         ← Step 9.4  BGM mix (skipped → == with_subtitles_url)
video_url            ← set when promoting (== with_bgm_url) · dl finalize --mode=verify_and_promote triggers dl header canonical write
```

Each step: synthesize → upload CDN + patch artifact + push frontend — **traceable / independently reviewable / fallback-friendly**.

## Required Inputs

- `artifacts/01_production_config.json` (`aspect_ratio` / `host_character_url`)
- `artifacts/03_voiceover.json` (`voiceover_url` · `corrected_srt_url` · `T_voice`)
- `artifacts/07_segments_pipeline.json` (each `done` segment's `assembly_url`)

## Required Reads

- `docs/storyboard_methodology.md`
- Load on the spot: `audio-transcription` (Step 9.3 re-ASR) / `create-subtitles` (burn styling) / `music-generation` / `search-audio` (Step 9.4 BGM) / `ffmpeg` sub-skill

## Workflow

### Step 9.0 — Compose-ready Gatekeeper Check (Mandatory · Pre-launch Self-check)

Before entering actual phase work, **must** check whether `artifacts/07_segments_pipeline.json` is truly compose-ready, three Parts:

#### Part 1 · JSON Invariant Check (Cheap · Read-only on Artifact)

- [ ] All segments `status ∈ {done, failed}` (no `pending` / `raw_ready` / `raw_approved` remaining)?
- [ ] All `done` segments' `assembly_url` is not null + starts with `https://...` CDN URL?
- [ ] If `online_url` still exists, is `online_url == assembly_url` (compatibility alias)?
- [ ] All `done` segments' `actual_duration` is not null? Precise ±0.05s verified in Part 2
- [ ] **`Σ post_processing.trim_to[done segments] ≈ T_voice ±0.05s`**? If failed segments cause total duration shortfall, go back to Phase 08 to add blackpad assembly clip or redo that segment
- [ ] When `01_production_config.host_on_camera == false`: no segment with `category == "lipsync"` remaining?

#### Part 2 · Assembly Clip Spec Check (Mandatory · ffprobe Streaming Probe)

Phase 08 already handled precise trimming, audio stripping, and spec standardization; Phase 09 only verifies, does not re-fix per-segment. Must first ffprobe probe each segment's `assembly_url` (streaming / no download):

```bash
for SEG_N in $(jq -r '.segments[] | select(.status == "done") | .segment_number' artifacts/07_segments_pipeline.json); do
  ASSEMBLY_URL=$(jq -r ".segments[] | select(.segment_number == $SEG_N) | .assembly_url" artifacts/07_segments_pipeline.json)
  ffprobe -v error -show_entries format=duration -show_streams -of json "$ASSEMBLY_URL"
done
```

- [ ] **Target resolution** (hard constraint): all segments `W×H` == `aspect_ratio` standard resolution (16:9 → `1920×1080` · 9:16 → `1080×1920`)? Any mismatch → **block, send back to Phase 08**
- [ ] All segments `fps / pix_fmt / SAR` consistent and concat copy-compatible? Any mismatch → **block, send back to Phase 08**
- [ ] All segments have no audio stream? Any with audio → **block, send back to Phase 08**
- [ ] Each segment `duration ≈ post_processing.trim_to ±0.05s`? Any mismatch → **block, send back to Phase 08**

Check passes (Part 1 ✓ + Part 2 ✓) before proceeding to Step 9.1.

### Step 9.1 — Concat Assembly Clips → v1 Baseline (Full Voiceover Overlay)

Read `07_segments_pipeline.json.segments[]` filtered for `status == "done"`, in ascending `segment_number` order. **Phase 09 no longer trims / normalizes per-segment**; if an assembly clip doesn't meet spec, go back to Phase 08.

1. Download / fetch each segment's `assembly_url` to local.
2. Concat video streams → `concat_video_only.mp4` (no audio track).
3. Overlay the full `voiceover_url` at the end → `concat_v1.mp4`.

```bash
# Download all done segments' assembly_url
for SEG_N in $(jq -r '.segments[] | select(.status == "done") | .segment_number' artifacts/07_segments_pipeline.json); do
  ASSEMBLY_URL=$(jq -r ".segments[] | select(.segment_number == $SEG_N) | .assembly_url" artifacts/07_segments_pipeline.json)
  dl fetch --mode=raw --max-bytes=500000000 "$ASSEMBLY_URL" -o /tmp/assembly_seg_$SEG_N.mp4
done

cat > /tmp/concat_list.txt <<EOF
file '/tmp/assembly_seg_1.mp4'
file '/tmp/assembly_seg_2.mp4'
... (skip failed segments)
EOF
ffmpeg -y -f concat -safe 0 -i /tmp/concat_list.txt -c copy /tmp/concat_video_only.mp4
```

#### Overlay Full Voiceover at the End → `concat_v1.mp4`

```bash
VOICEOVER_URL=$(jq -r '.voiceover_url' artifacts/03_voiceover.json)
ffmpeg -y \
  -i /tmp/concat_video_only.mp4 \
  -i "$VOICEOVER_URL" \
  -map 0:v:0 -map 1:a:0 \
  -c:v copy \
  -c:a aac -b:a 192k -ar 48000 -ac 2 \
  -shortest \
  /tmp/concat_v1.mp4
```

#### Failed Segment Handling

Phase 09 by default only consumes segments with `status == "done"` and `assembly_url`. If the agent accepted black padding for a segment in Phase 08, generate a same-spec blackpad `assembly_url` in Phase 08 and mark it as `done`; Phase 09 does not add segments here on the fly, to avoid timeline rule forks.

#### Upload v1 → CONCAT_V1_URL

```bash
CONCAT_V1_URL=$(dl upload-media /tmp/concat_v1.mp4 | jq -r '.url')
```

### Step 9.2 — Write 09_compose.json + Push Frontend + Self-Check v1 (Mandatory Self-Gate)

#### Step 9.2a — Write Artifact (Intermediate State · Verify)

```jsonc
{
  "concat_url": "<CONCAT_V1_URL>",
  "with_subtitles_url": null,
  "with_bgm_url": null,
  "video_url": null,                    // only set when promoting (== some URL in the chain)
  "duration": 187.4,                    // ffprobe measured · ≈ T_voice ±0.1s
  "composition_path": "assembly_copy",  // Phase 08 already standardized spec; Phase 09 only concat copy
  "failed_segments": [],                // failed segment numbers not entering compose
  "failed_mode": null,                  // if failed segments need black padding, Phase 08 should generate blackpad assembly_url first
  "subtitles": { "enabled": false, "burned": false, "srt_url": null, "style": null },
  "bgm": { "enabled": false, "tracks": [], "switches": [], "target_lufs": -22 },
  "quality_tier": "normal",
  "created_at": "<ISO 8601>",
  "notes": null
}
```

> **Does not copy upstream fields** — topic / language / aspect_ratio / host_character_url / voice_id / voice_vendor / visual_style are in `01_production_config.json`; voiceover_url / corrected_srt_url / T_voice are in `03_voiceover.json`. This phase reads upstream artifacts directly when needed, **does not copy into this artifact** (DRY · avoids drift · halves schema).

**Push to frontend**:

```bash
dl artifact write --slot=compose --content-type=application/json --content-file=artifacts/09_compose.json
dl artifact finalize --slot=compose --mode=verify
```

#### Step 9.2b — Self-Check v1

```
v1 baseline completed (pure concat + voiceover · no subtitles / no BGM / no PIP):
[<CONCAT_V1_URL>]

- Duration: <duration>s · aspect: <aspect_ratio>
- Segments: N done / M failed (list failed segment numbers if any; need black padding → go back to Phase 08 to generate blackpad assembly_url)
- Audio track: pure voiceover
- Visuals: pure segment concatenation

Self-check the v1 baseline:
- Visuals concat cleanly, voiceover is in sync, duration ≈ T_voice?
- The video holds together as a coherent piece serving the persona / brief?
- Any failed segment leaving a gap that must be addressed?
```

Decision logic:
- v1 is good and the agent judges no enhancements are warranted → patch `video_url = concat_url` + `with_subtitles_url = concat_url` + `with_bgm_url = concat_url` (chain sync) → re-push + `dl artifact finalize --slot=compose --mode=verify_and_promote` → **skill ends** (**Phase 10 not entered**)
- v1 is good and subtitles + BGM would improve it (**strongly recommended** for knowledge videos) → proceed to Step 9.3
- A segment is wrong → go back to Phase 08
- A failed segment needs filling → go back to Phase 08 to redo that segment or generate a blackpad assembly_url

### Step 9.3 — Decide on Subtitles (Agent Can Skip · Burning Strongly Recommended)

The agent decides whether and how to burn subtitles (subtitles significantly improve completion rate for knowledge videos, so default toward burning):

```
1) Burn single-language — re-ASR to generate display SRT then burn onto video (default styling follows visual_style)
2) Burn bilingual — only available when 01_production_config.language is bilingual; re-ASR then burn
3) Don't burn · sidecar SRT — use 03_voiceover.corrected_srt_url as sidecar
4) Skip · no subtitles — subtitle_url=null
```

Decision logic (the agent picks based on the brief + format):
- The agent decides to skip burning (option 3 / 4) → `subtitles.burned = false`, `with_subtitles_url = concat_url` (same file · no re-upload), proceed to Step 9.4
- The agent decides to burn (option 1 / 2 — the default for knowledge explainers; option 2 only when the language is bilingual) → `subtitles.burned = true`, run as follows:

#### Display SRT Must Be Re-ASR'd (**Do Not Reuse `corrected_srt_url`**)

`03_voiceover.corrected_srt_url` is **TTS-script anchored** — the script may spell out `H100` as `H one hundred` / `GPT-4` as `GPT four` / `3.14` as `three point one four` for TTS accuracy. Burning these to screen = bug.

Re-ASR:

```bash
dl transcribe --audio-url="<03_voiceover.voiceover_url>" --output-format=srt --out=/tmp/display.srt
DISPLAY_SRT_URL=$(dl upload-media /tmp/display.srt | jq -r '.url')
```

Agent takes the new SRT and **only does typo check**:

| ❌ Prohibited | ✅ Keep ASR Output As-Is |
|---|---|
| Add punctuation (periods / commas / question marks / quotes) | ASR's unpunctuated stream as-is |
| Merge short sentences / change SRT time block divisions | ASR produces N lines, keep N lines |
| Normalize numbers / model names / abbreviations to TTS script form | `H100` stays `H100` · `GPT-4` stays `GPT-4` · `3.14` stays `3.14` |
| Change capitalization / spacing | ASR output as-is |
| Change jargon to "more standard" form | Whatever the voiceover narrated, subtitles display that |

Only fix: ASR misheard homophones / missing words / extra words.

#### Burn Onto concat_v1 → with_subtitles.mp4

```bash
# Input concat_v1.mp4, output with_subtitles.mp4 (audio track untouched)
ffmpeg -y -i /tmp/concat_v1.mp4 \
  -vf "subtitles=/tmp/display.srt:force_style='<style by visual_style>'" \
  -c:v libx264 -preset fast -crf 18 -pix_fmt yuv420p \
  -c:a copy \
  /tmp/with_subtitles.mp4

WITH_SUBTITLES_URL=$(dl upload-media /tmp/with_subtitles.mp4 | jq -r '.url')
```

#### Patch Artifact + Push

```jsonc
"subtitles": { "enabled": true, "burned": true, "srt_url": "<DISPLAY_SRT_URL>", "style": "<...>" },
"with_subtitles_url": "<WITH_SUBTITLES_URL>"
```

```bash
dl artifact write --slot=compose --content-type=application/json --content-file=artifacts/09_compose.json
dl artifact finalize --slot=compose --mode=verify
```

> Load `create-subtitles` skill for styling details (font / stroke / shadow / bilingual layout).

### Step 9.4 — Decide on BGM (Agent Can Skip · Strongly Recommended)

The agent decides whether and how to add BGM (BGM is standard for knowledge / explainer videos and brings rhythm to life, so default toward adding it):

```
1) Custom-gen — use music-generation to generate based on a mood / style description
2) Library search — use search-audio to find 1-3 CC license candidates to audition and pick
3) Multi-track — split the video by ACT and use different BGM for each
4) Skip · no BGM — with_bgm_url = with_subtitles_url
```

Decision logic (the agent picks based on the brief + the video's tone):
- The agent decides to skip BGM (option 4) → `bgm.enabled = false`, `with_bgm_url = with_subtitles_url` (same file · no re-upload), proceed to Step 9.5
- Option 1 → load `music-generation` skill to generate 1-2 candidates → audition → the agent picks the best fit / regenerates
- Option 2 → load `search-audio` skill to search candidates → audition → the agent picks
- Option 3 → decide cut points (ACT boundaries) + repeat flow 1 / 2 for each

**Constraint**: Only 1 BGM track playing at any time (switch between dual tracks via silence · no crossfade overlay).

**Volume discipline**: voiceover loudnorm `I=-16 LUFS` · BGM target `-22 LUFS` (≈ 6 dB below voice · range -18 to -24).

#### BGM Mix → with_bgm.mp4 (Input is with_subtitles_url's local file `/tmp/with_subtitles.mp4`)

```bash
ffmpeg -y \
  -i /tmp/with_subtitles.mp4 \
  -i <bgm_track.mp3> \
  -filter_complex "
    [0:a]loudnorm=I=-16:TP=-1.5:LRA=11[voice];
    [1:a]loudnorm=I=-22:TP=-1.5:LRA=11[bgm];
    [voice][bgm]amix=inputs=2:duration=first:dropout_transition=2[aout]
  " \
  -map 0:v -map "[aout]" \
  -c:v copy \
  -c:a aac -b:a 192k -ar 48000 -ac 2 \
  /tmp/with_bgm.mp4

WITH_BGM_URL=$(dl upload-media /tmp/with_bgm.mp4 | jq -r '.url')
```

Multi-track scenario: `[bgm]atrim` slice + `concat` rejoin + `volume=if(between(t,...),1,0)` to control ACT switching.

#### Patch Artifact + Push

```jsonc
"bgm": {
  "enabled": true,
  "tracks": ["<bgm_url_1>", "<bgm_url_2>"],
  "switches": [{ "at": 0, "url": "<bgm_url_1>" }, { "at": 92.3, "url": "<bgm_url_2>" }],
  "target_lufs": -22
},
"with_bgm_url": "<WITH_BGM_URL>"
```

```bash
dl artifact write --slot=compose --content-type=application/json --content-file=artifacts/09_compose.json
dl artifact finalize --slot=compose --mode=verify
```

### Step 9.5 — Phase 09 Exit Self-Gate (Self-Check the Subtitles + BGM Version)

```
Phase 09 complete. Current composite version: [<with_bgm_url>]

Incremental URL chain:
- concat_url:         <CONCAT_V1_URL>   (v1 baseline)
- with_subtitles_url: <...>             (subtitles burned / skipped → == concat_url)
- with_bgm_url:       <...>             (BGM mixed / skipped → == with_subtitles_url)

Subtitles: <burned / sidecar / none>
BGM: <N tracks / none>

Self-check, then the agent decides the exit path:
1) Accept this baseline and add optional Phase 10 enhancements — PIP / audio cues / endcard / social copy (recommended when they'd improve the piece)
2) Finalize now and skip Phase 10 — set video_url = with_bgm_url, then end the skill
3) Revise subtitles — return to Step 9.3
4) Revise BGM — return to Step 9.4
5) Keep as draft — do not promote; let outer orchestration decide
```

- If the agent chooses 1 → enter `phases/10-enhance/PHASE.md` without promoting `compose`.
- If the agent chooses 2 → patch `video_url = with_bgm_url` → push again + `dl artifact finalize --slot=compose --mode=verify_and_promote` → **end the skill** without entering Phase 10.
- If the agent chooses 3 / 4 → return to the matching step.
- If the agent chooses 5 (its quality bar isn't met after attempts) → do not call `verify_and_promote`; end with the dl header still `verified`, no canonical snapshot, and let outer orchestration decide.

### Step 9.6 — Self-check (Mandatory · Run Before Entering Phase 10 (path 1) or Promoting (path 2))

- [ ] `with_bgm_url` is accessible (`curl -I` 200)?
- [ ] ffprobe `with_bgm_url` duration ≈ `T_voice ±0.1s`?
- [ ] ffprobe `width × height` == `01_production_config.aspect_ratio` standard resolution?
- [ ] ffprobe `r_frame_rate` / `pix_fmt == yuv420p` / `codec == h264` / audio `aac / 48000 / stereo`?
- [ ] Run `ffmpeg -i <with_bgm_url> -af ebur128 -f null -` to verify voice integrated LUFS ≈ -16 ±2 / TP ≤ -1 dBTP / LRA 8-12?
- [ ] Subtitles (if burned): spot-check frame to visually verify correct display?

Any failure → fix the corresponding Step.

## Output Artifact: `artifacts/09_compose.json`

Format per Step 9.2a. **Field descriptions**:

- `slot`: always `"compose"`
- **JSON content does not write status** — artifact lifecycle managed by dl header state machine: all pushes during work use `--mode=verify`; when the agent promotes at 9.2b or 9.5, use `--mode=verify_and_promote`
- **Incremental URL chain**:
  - `concat_url`: Step 9.1 v1 baseline
  - `with_subtitles_url`: Step 9.3 after subtitle burn (skipped → == `concat_url`)
  - `with_bgm_url`: Step 9.4 after BGM addition (skipped → == `with_subtitles_url`)
  - `video_url`: set when promoting (== last non-null URL in the chain · typically `with_bgm_url`)
- `duration`: ffprobe measured ≈ `T_voice ±0.1s`
- `composition_path`: `"assembly_copy"` (Phase 08 already standardized spec; Phase 09 doesn't do per-segment reencode)
- `failed_segments[]` + `failed_mode`: failed segment numbers not entering compose; black padding must be produced in Phase 08 as `assembly_url`
- `subtitles`: `{ enabled, burned, srt_url, style }` — `srt_url` is the re-ASR'd display SRT; when not burning, `srt_url` can be filled with `corrected_srt_url`
- `bgm`: `{ enabled, tracks[], switches[], target_lufs }` — `target_lufs` defaults to -22
- `quality_tier`: inherited from `07_segments_pipeline.json.quality_tier` + degradation from critical operations in this phase
- `created_at` / `notes`: audit trail

## Next Phase Entry

The agent decides at Step 9.5:

- **1) Accept current baseline** → read `phases/10-enhance/PHASE.md`
- **2) Finalize now and skip Phase 10** → `verify_and_promote` → end the skill (**do not enter Phase 10**)

Phase 10 consumes the same `artifacts/09_compose.json` as upstream baseline (inheriting `with_bgm_url` as Phase 10's starting point).
