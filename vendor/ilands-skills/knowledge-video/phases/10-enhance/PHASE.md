# Phase 10: Enhance (Optional · PIP + Audio Cues + Endcard + Social Copy)

## Goal

Take Phase 09's `with_bgm_url` (version with subtitles / BGM) and layer on enhancements based on the agent's own decisions: PIP / audio cues (SFX/Stinger/AMB) / endcard / social copy — **each step is an independent ffmpeg + upload new URL + patch artifact + push to the Canvas**, ending with the agent's final self-check before promote.

**Optional phase** — skipped when the agent promotes at Phase 09 Step 9.2b or Step 9.5.

## Incremental URL Chain (Inheriting Phase 09 + This Phase's Additions)

```
(Inherited from 09_compose.json · end of Phase 09)
concat_url              ← Phase 09 Step 9.1 v1 baseline
with_subtitles_url      ← Phase 09 Step 9.3
with_bgm_url            ← Phase 09 Step 9.4 · Phase 10 starting point

(This phase's additions)
with_pip_url            ← Step 10.1 PIP overlay (skipped → == with_bgm_url)
with_audio_cues_url     ← Step 10.2 audio cues mix (skipped → == with_pip_url)
with_endcard_url        ← Step 10.3 endcard concat (skipped → == with_audio_cues_url)
video_url               ← Step 10.6 set when promoting (== with_endcard_url) · dl finalize --mode=verify_and_promote triggers dl header canonical write
```

Each step: synthesize → upload CDN + patch artifact + push frontend — **traceable / independently reviewable / can fallback to any intermediate version**.

## Required Inputs

- `artifacts/01_production_config.json`
- `artifacts/03_voiceover.json`
- `artifacts/04_segments_plan.json` (segment `category` field — PIP range reference)
- `artifacts/07_segments_pipeline.json` (segment timing — Step 10.1 PIP enable_expr)
- `artifacts/09_compose.json` (**upstream baseline** · directly Read to get `with_bgm_url` / `composition_path` / `failed_segments` / `failed_mode` / `subtitles` / `bgm` etc. · **not copied into 10_final.json**)

## Required Reads

- `docs/storyboard_methodology.md` PIP rules section (**Step 10.1 mandatory read first**)
- Load on the spot: `add-audio-cues` (Step 10.2) / `image-generation` (Step 10.3 endcard agent gen) / `ffmpeg` sub-skill

## Workflow

### Step 10.0 — Entry Sanity Check (Mandatory · Pre-launch Self-check)

- [ ] `artifacts/09_compose.json` exists + dl header status is `verified` (not `verified+promoted`) — Phase 09 didn't promote at 9.2b / 9.5; the agent took the "continue to Phase 10" path? Any mismatch → block
- [ ] `09_compose.with_bgm_url` is not null + accessible?

Pass before proceeding to Step 10.1.

### Step 10.1 — Decide on PIP (Agent Decision)

The agent decides whether to overlay a host PIP (lower-left circular small window) on the video:

```
1) Yes — overlay on all material + ai_video segments (recommended / default · keeps the host "present" throughout · never on lipsync segments)
2) No — with_pip_url = with_bgm_url
3) Specific segments — overlay only on a chosen segment number list
```

> **Prerequisite**: When `01_production_config.host_on_camera == false`, skip this step entirely (no host image to overlay), `pip.enabled = false`, `with_pip_url = with_bgm_url`, proceed to Step 10.2.

Decision logic (the agent picks based on the brief + how busy the visuals are):
- Agent decides 1 → find all `category != "lipsync"` segments from `04_segments_plan.json` → `pip.segments[]`.
- Agent decides 2 → `pip.enabled = false`, `with_pip_url = with_bgm_url`, proceed to Step 10.2.
- Agent decides 3 → the agent picks the specific segment number list (e.g., excluding visually-busy material segments).

#### Step 10.1a — PIL Pre-render PIP Small Image (Mandatory Read PIP Rules First)

Per `docs/storyboard_methodology.md` "PIP Mask / Overlay Image Production Discipline", pre-render — **mandatory read all 6 rules first** (full-frame transparent PNG optimized away by ffmpeg / 74% non-zero alpha threshold / vertical image resize squishes face / timeline conversion, etc.).

Output `/tmp/pip_overlay.png` (160×160 RGBA · 140×140 for 9:16).

#### Step 10.1b — Calculate PIP Enable Time Ranges

For each segment in `pip.segments[]`, calculate its `[start, end]` in the composite video:

```python
# Pseudo-code
pip_intervals = []
cumulative_skipped = 0  # accumulate failed segment duration when mode 1 gap
for seg in segments_plan.segments:
    if seg.status == "failed":
        if failed_mode == "gap":
            cumulative_skipped += seg.duration  # blackpad doesn't accumulate
        continue
    if seg.segment_number in pip.segments:
        video_start = seg.start_time - cumulative_skipped
        video_end = video_start + seg.actual_duration
        pip_intervals.append((video_start, video_end))

enable_expr = "+".join(f"between(t,{s:.3f},{e:.3f})" for s, e in pip_intervals)
```

#### Step 10.1c — ffmpeg Overlay → with_pip.mp4

```bash
# 1. Read with_bgm_url from 09_compose.json and download locally (Phase 10 fresh-start context shouldn't assume Phase 09 local files exist)
WITH_BGM_URL=$(jq -r '.with_bgm_url' artifacts/09_compose.json)
dl fetch --mode=raw --max-bytes=500000000 "$WITH_BGM_URL" -o /tmp/with_bgm.mp4

# 2. ffmpeg overlay → with_pip.mp4
ffmpeg -y \
  -i /tmp/with_bgm.mp4 \
  -i /tmp/pip_overlay.png \
  -filter_complex "[0:v][1:v]overlay=30:H-200:enable='<enable_expr>'[vout]" \
  -map "[vout]" -map 0:a \
  -c:v libx264 -preset fast -crf 18 -pix_fmt yuv420p \
  -c:a copy \
  /tmp/with_pip.mp4

WITH_PIP_URL=$(dl upload-media /tmp/with_pip.mp4 | jq -r '.url')
```

#### Patch Artifact + Push

```jsonc
"pip": {
  "enabled": true,
  "segments": [2, 4, 6, 8],
  "overlay_url": "<uploaded pip_overlay.png CDN URL>"
},
"with_pip_url": "<WITH_PIP_URL>"
```

```bash
dl artifact write --slot=final --content-type=application/json --content-file=artifacts/10_final.json
dl artifact finalize --slot=final --mode=verify
```

### Step 10.2 — Decide on Audio Cues (SFX / Stinger / AMB Any Combination · Agent Can Skip All)

Four audio dimensions, freely combinable:

| Dimension | Which Skill | When to Appear | LUFS Target (dB Below Voice) |
|---|---|---|---|
| **SFX** | `add-audio-cues` (sfx subset) | Data bombs / transitions / emphasis points (4-12 per video) | `-28 LUFS` (≈ 12 dB) |
| **Stinger** | `add-audio-cues` (stinger subset) | ACT boundaries / major turning points (2-4 per video) | `-30 LUFS` (≈ 14 dB) |
| **AMB** | `add-audio-cues` (ambience subset) or music-generation | Long material segments / historical recreation segments (ambient bed) | `-32 LUFS` (≈ 16 dB) |

The agent decides which audio cues (if any) the video warrants:

```
Audio enhancements (freely combinable):
1) SFX — add N sound effects at data bomb / transition points
2) Stinger — add N transition stings at ACT boundaries
3) AMB — add ambient bed for historical / case segments
4) All of the above — auto-decide cue placement based on script rhythm
5) None · skip — with_audio_cues_url = with_pip_url
```

Decision logic (the agent picks based on the script rhythm + tone):
- Agent decides 5 (none) → `audio_enhancements.{sfx,stinger,ambience} = []`, `with_audio_cues_url = with_pip_url`, proceed to Step 10.3.
- Agent decides 1-4 → load `add-audio-cues` skill to decide cue positions + generate / search cue files → run mix:

#### Audio Cues Mix → with_audio_cues.mp4

Using **EBU R128 loudnorm** (each cue normalized to target LUFS · not bare volume):

```bash
ffmpeg -y \
  -i /tmp/with_pip.mp4 \
  -i <sfx_track.mp3>             # if sfx \
  -i <stinger_track.mp3>         # if stinger \
  -i <amb_track.mp3>             # if amb \
  -filter_complex "
    [0:a]loudnorm=I=-16:TP=-1.5:LRA=11[base];   # base = voice + BGM (Phase 09 already loudnorm'd)
    [1:a]loudnorm=I=-28:TP=-1.5:LRA=11[sfx];
    [2:a]loudnorm=I=-30:TP=-1.5:LRA=11[sting];
    [3:a]loudnorm=I=-32:TP=-1.5:LRA=11[amb];
    [base][sfx][sting][amb]amix=inputs=4:duration=first:dropout_transition=2[aout]
  " \
  -map 0:v -map "[aout]" \
  -c:v copy \
  -c:a aac -b:a 192k -ar 48000 -ac 2 \
  /tmp/with_audio_cues.mp4

WITH_AUDIO_CUES_URL=$(dl upload-media /tmp/with_audio_cues.mp4 | jq -r '.url')
```

Any disabled cue → remove its corresponding input + filter chain node + adjust `amix inputs=` count.

#### Patch Artifact + Push

```jsonc
"audio_enhancements": {
  "sfx": ["<cue_url>", "..."],
  "stinger": ["<cue_url>"],
  "ambience": [],
  "target_lufs": { "sfx": -28, "stinger": -30, "ambience": -32 }
},
"with_audio_cues_url": "<WITH_AUDIO_CUES_URL>"
```

```bash
dl artifact write --slot=final --content-type=application/json --content-file=artifacts/10_final.json
dl artifact finalize --slot=final --mode=verify
```

### Step 10.3 — Decide on Endcard (Agent Can Skip · Experimental)

Append an endcard at the end (2-5s static image / short video) — brand closing / CTA / channel intro / Subscribe banner.

The agent decides whether the video should carry an endcard:

```
1) No — with_endcard_url = with_audio_cues_url
2) Provided URL — if the brief / inputs include an endcard image / video URL, append it directly
3) Agent generate — derive a direction (e.g., "the channel logo + gray background + Subscribe text") from the brief, use image-generation to produce a static image (default duration 3s)
```

Before generating, check `user-inputs` / prior artifacts for any provided endcard, brand plate, logo, CTA image, or video URL and prefer that.

Decision logic:
- Agent decides 1 → `endcard.enabled = false`, `with_endcard_url = with_audio_cues_url`, proceed to Step 10.4.
- Agent decides 2 (a suitable endcard URL exists in the brief / inputs) → ffprobe to measure type (image / video) + duration → write `endcard.{type,url,duration}`.
Agent decides 3 → the agent derives the direction from the brief → `dl generate-image --aspect-ratio="<aspect>"` to produce static image → `dl asset upload` for CDN URL → `endcard.duration = 3.0` (default).

#### Endcard Concat → with_endcard.mp4

```bash
# 1. Download endcard
dl fetch --mode=raw "$endcard_url" -o /tmp/endcard_src.<ext>

# 2. Normalize to target resolution / fps / duration (**no audio track**)
TARGET_W=1920; TARGET_H=1080
if [ "$endcard_type" == "image" ]; then
  ffmpeg -y -loop 1 -i /tmp/endcard_src.png -t "$endcard_duration" \
    -vf "scale=${TARGET_W}:${TARGET_H}:force_original_aspect_ratio=decrease,pad=${TARGET_W}:${TARGET_H}:(ow-iw)/2:(oh-ih)/2:black,fps=30" \
    -c:v libx264 -preset fast -crf 18 -pix_fmt yuv420p -an \
    /tmp/endcard.mp4
else
  ffmpeg -y -i /tmp/endcard_src.mp4 -t "$endcard_duration" \
    -vf "scale=${TARGET_W}:${TARGET_H}:force_original_aspect_ratio=decrease,pad=${TARGET_W}:${TARGET_H}:(ow-iw)/2:(oh-ih)/2:black,fps=30" \
    -c:v libx264 -preset fast -crf 18 -pix_fmt yuv420p -an \
    /tmp/endcard.mp4
fi

# 3. Concat main video + endcard (first strip main video audio, after concat use main video's original audio with apad silence extending to the end)
ffmpeg -y -i /tmp/with_audio_cues.mp4 -c:v copy -an /tmp/main_video_only.mp4

cat > /tmp/endcard_concat.txt <<EOF
file '/tmp/main_video_only.mp4'
file '/tmp/endcard.mp4'
EOF
ffmpeg -y -f concat -safe 0 -i /tmp/endcard_concat.txt -c copy /tmp/concat_with_endcard.mp4

# 4. apad the main video's audio with silence extending to T_voice + endcard_duration → mux back to the concatenated video
T_TOTAL=$(echo "$T_voice + $endcard_duration" | bc)
ffmpeg -y \
  -i /tmp/concat_with_endcard.mp4 \
  -i /tmp/with_audio_cues.mp4 \
  -filter_complex "[1:a]apad,atrim=0:${T_TOTAL}[aout]" \
  -map 0:v -map "[aout]" \
  -c:v copy \
  -c:a aac -b:a 192k -ar 48000 -ac 2 \
  /tmp/with_endcard.mp4

WITH_ENDCARD_URL=$(dl upload-media /tmp/with_endcard.mp4 | jq -r '.url')
```

> Endcard duration is not counted in the `T_voice` invariant — composite video length = `T_voice + endcard.duration`; endcard section has no voice but BGM / endcard's own visuals play.

#### Patch Artifact + Push

```jsonc
"endcard": {
  "enabled": true,
  "type": "image | video",
  "url": "<endcard_cdn_url>",
  "duration": 3.0
},
"with_endcard_url": "<WITH_ENDCARD_URL>"
```

```bash
dl artifact write --slot=final --content-type=application/json --content-file=artifacts/10_final.json
dl artifact finalize --slot=final --mode=verify
```

### Step 10.4 — Decide on Social Copy (Agent Decision · No New Video URL)

The agent decides whether to generate social publishing companion copy (title / caption / hashtag pack · publishing itself is not in this skill):

```
1) Yes — generate a set in YouTube / TikTok / Instagram / X platform styles
2) Just 1 platform — the platform the brief targets
3) No — social_copy = null
```

Decision logic (the agent picks based on the brief's intended distribution):
- Agent decides 1 / 2 → generate copy based on `02_script.json` topic + `01_production_config.json` style → write into `social_copy` field + push artifact (**no new video URL**).
- Agent decides 3 → `social_copy = null`.

```bash
dl artifact write --slot=final --content-type=application/json --content-file=artifacts/10_final.json
dl artifact finalize --slot=final --mode=verify
```

### Step 10.5 — Self-check (Mandatory)

- [ ] `with_endcard_url` is accessible (`curl -I` 200)?
- [ ] ffprobe duration ≈ `T_voice + endcard.duration ±0.1s` (no endcard → ≈ `T_voice ±0.1s`)?
- [ ] ffprobe `width × height` == `01_production_config.aspect_ratio` standard resolution?
- [ ] ffprobe `pix_fmt == yuv420p` / `codec == h264` / audio `aac / 48000 / stereo`?
- [ ] Run `ffmpeg -i <with_endcard_url> -af ebur128 -f null -` to verify integrated LUFS ≈ -16 ±2 / TP ≤ -1 dBTP / LRA 8-12?
- [ ] PIP (if enabled): spot-check 1-2 enable intervals by extracting frames via ffprobe / screenshot to visually verify actually visible (prevent full-frame transparent PNG optimized away by ffmpeg)?
- [ ] PIP (if enabled): timeline conversion correct (black padding → use voiceover time directly; gap → subtract `cumulative_skipped`)?
- [ ] Endcard (if enabled): visual / duration correct?

Any failure → fix the corresponding Step.

### Step 10.6 — Promote Self-Gate (Final Self-Check)

#### Step 10.6a — Write `10_final.json` (Intermediate State · Verify · Final Self-Check at 10.6b)

```jsonc
{
  "video_url": null,                                  // set when promoting == selected URL in chain (default with_endcard_url)
  "with_pip_url": null,
  "with_audio_cues_url": null,
  "with_endcard_url": null,
  "duration": 190.4,                                  // T_voice + endcard.duration · ffprobe measured
  "pip": { "enabled": true, "segments": [2, 4, 6, 8], "overlay_url": "..." },
  "audio_enhancements": { "sfx": [], "stinger": [], "ambience": [], "target_lufs": { "sfx": -28, "stinger": -30, "ambience": -32 } },
  "endcard": { "enabled": true, "type": "image", "url": "...", "duration": 3.0 },
  "social_copy": { "youtube": {}, "tiktok": {} },
  "quality_tier": "normal",
  "created_at": "<ISO 8601>",
  "notes": null
}
```

> **Does not copy upstream fields** — Phase 09's `concat_url` / `with_subtitles_url` / `with_bgm_url` / `subtitles` / `bgm` are in `09_compose.json`; production_config fields are in `01_production_config.json`; voiceover_url is in `03_voiceover.json`. Phase 10 Step 10.1c ffmpeg reads `09_compose.with_bgm_url` for input. **Frontend displaying the full chain** aggregates `09_compose.json` + `10_final.json` for rendering (not crammed into the artifact).

```bash
dl artifact write --slot=final --content-type=application/json --content-file=artifacts/10_final.json
dl artifact finalize --slot=final --mode=verify
```

#### Step 10.6b — Final Self-Check + Promote

```
Phase 10 enhancements complete (quality_tier=<normal|degraded>). Final version URL: [<with_endcard_url>]

Incremental URL chain (entire chain independently reviewable / fallback-friendly):
- concat_url:           <Phase 09 9.1 v1 baseline>
- with_subtitles_url:   <Phase 09 9.3>
- with_bgm_url:         <Phase 09 9.4>
- with_pip_url:         <Phase 10 10.1>
- with_audio_cues_url:  <Phase 10 10.2>
- with_endcard_url:     <Phase 10 10.3 · = final version candidate>

- Duration: <duration>s · aspect: <aspect_ratio>
- PIP: <enabled N segments / disabled>
- Audio cues: <enabled dimensions>
- Endcard: <enabled N.Ns / disabled>
- Social copy: <generated for N platforms / skipped>

Final self-check, then the agent decides:
1) Promote — lock video_url = with_endcard_url · skill ends
2) Change an enhancement (PIP / audio cues / endcard / copy) — go back to the corresponding Step
3) Fallback to an earlier version in the chain — select concat_url / with_subtitles_url / with_bgm_url / with_pip_url / with_audio_cues_url as the final version → video_url = that URL · promote
4) Keep as draft, don't promote — let outer orchestration decide
```

- Agent decides 1 (the final version passes its quality bar) → patch `video_url = with_endcard_url` → re-push + `dl artifact finalize --slot=final --mode=verify_and_promote` → skill ends.
- Agent decides 2 (an enhancement needs reworking) → go back to the corresponding Step (10.1-10.4) to change decisions.
- Agent decides 3 (an earlier version in the chain is the better final) → patch `video_url = <the agent's selected intermediate version URL>` → re-push + `verify_and_promote` → skill ends.
- Agent decides 4 (its quality bar isn't met after attempts) → do not call `verify_and_promote`; skill ends (dl header remains `verified` · outer orchestration decides).

## Output Artifact: `artifacts/10_final.json`

Format per Step 10.6a. **Field descriptions**:

- `slot`: always `"final"`
- **JSON content does not write status** — artifact lifecycle managed by dl header state machine: all pushes during work use `--mode=verify`; when the agent promotes at 10.6b, use `--mode=verify_and_promote`
- **This phase's URL chain (Phase 09's half is in `09_compose.json`, not copied here)**:
  - `with_pip_url`: Step 10.1 output (skipped → == `09_compose.with_bgm_url`)
  - `with_audio_cues_url`: Step 10.2 output (skipped → == `with_pip_url`)
  - `with_endcard_url`: Step 10.3 output (skipped → == `with_audio_cues_url`)
  - `video_url`: set at Step 10.6b promote == selected final version URL in chain
- `duration`: ffprobe measured ≈ `T_voice + endcard.duration ±0.1s`
- `pip.{enabled,segments,overlay_url}`: Step 10.1 decision
- `audio_enhancements.{sfx,stinger,ambience,target_lufs}`: Step 10.2 decision
- `endcard.{enabled,type,url,duration}`: Step 10.3 decision (experimental)
- `social_copy`: Step 10.4 decision (`null` if not enabled)
- `quality_tier`: `degraded` when critical operations in this phase degrade (reference upstream 09/07 quality_tier · Read to get)
- `created_at` / `notes`: audit trail

## Completion

The agent promotes at Step 10.6b (`verify_and_promote` call · dl header writes canonical snapshot) → entire skill workflow ends.

- All 10 phase artifacts persisted (Phase 06 is mechanical, no creative self-gate; Phase 09 / Phase 10 either location can promote)
- Final `video_url` is set
- Subsequent publishing (YouTube / TikTok / Reels) belongs to other skills / outer orchestration, **not in this skill's scope**
