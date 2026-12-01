# Video Composition Structure

This skill serves a **specific type** of video — **host narration-driven + b-roll + AI visuals** — that's what "host video" in the name means. Do not attempt to use this skill for videos that don't fit this composition.

## Two Host Modes

Phase 01 Step 1.3a is where the agent decides the `host_on_camera` field (true / false) — **this determines the entire segmentation strategy**:

| `host_on_camera` | Video Format | Segmentation Constraint |
|---|---|---|
| `true` | Host on-camera (talking-head) + b-roll + AI visuals | All three segment categories available |
| `false` | Pure voiceover + b-roll + AI visuals (no host) | **Lipsync segments prohibited**; Phase 09 skips PIP overlay |

## Three Segment Categories

Any video produced by this skill has its timeline composed of these three segment categories (persisted in `04_segments_plan.json.segments[i].category`, reused by subsequent phases):

| Category | Visual Content | Role in Timeline |
|---|---|---|
| `lipsync` | Host on-camera talking-head shot (face + upper body + natural gestures + consistent styling) | Emotional anchor / hook / key turning point / closing. **Only exists when `host_on_camera == true`** |
| `ai_video` | Shots produced by AI video generation services (seedance-2-0 / kling-o3-ref2v / dli2v3 / dlim2v, etc.) | Abstract concepts / data visualization / historical recreation / unique visuals. When `host_on_camera == false`, **also takes over** emotional anchor positions that would otherwise use lipsync |
| `material` | External assets: stock b-roll (Pexels / Pixabay), real footage (web search), static image ken_burns, data animations (hyperframes HTML + GSAP), maps (location-exploration) | Concrete / current events / case anchors / "matching" assets for named entities |

## Visual Ratio of the Three Categories

Soft guidelines (not hard constraints):

- **`host_on_camera == true` mode**: `lipsync` ≈ 30% (emotional anchors + key sentences where "seeing the host" matters — too high a ratio drags the pace); `ai_video` + `material` ≈ 70%
- **`host_on_camera == false` mode**: 100% `ai_video` + `material`, no lipsync ratio constraint; ai_video segments can increase their share to take over emotional anchor positions

Ratios are determined by the script's own rhythm. This skill **does not impose a duration range** — short scripts stay short, long scripts stay long; visual ratios are calculated from the voiceover timeline.

## Segmentation Strategy (Rough Cut + Optional visual_beats Refinement)

| Stage | What Gets Cut |
|---|---|
| **Phase 04** | **Rough cut**: Segment by voiceover beat / sentence, each segment ≤ 15s (lipsync / seedance / kling upper limit), **ai_video refined by service upper limit** (`dlim2v` 6/10, `dli2v3` ≤8, seedance/kling ≤15), material rough segments ≤ 15s. A 3-minute video typically has **12-18 segments** |
| **Phase 07** | **Optional refinement**: ≥90% of material segments use one asset per segment; only fill `visual_beats[]` array when a voiceover sentence **genuinely jumps across multiple distinct visual anchor points** (≥3 independent anchors / number reveal series) — each beat gets its own output_form / search_query / etc. |
| **Phase 08** | Simple case: directly generate `raw/seg_<NNN>.mp4`; visual_beats case: run each beat → ffmpeg concat back together |

## Why This Composition (Distinction from Other Video Skills)

| Video Type | Primary Shot | Which Skill |
|---|---|---|
| Knowledge / explainer / current affairs commentary (narration-driven + visual intercuts) | Host voice-over + b-roll + AI | **This skill** |
| Narrative short film (characters + dramatic action + dialogue) | Actor interplay / scene staging | `screenplay-shortform` |
| Selfie vlog (life documentation / personal status) | Host selfie shots dominate | `selfie-vlog` |
| Music MV (music-driven + visuals follow) | Music timeline drives | `mv-skill` |
| Memes / short gag images | Single frame / very short animation | `create-meme` / `daily-comic` |

If the creative brief **doesn't fit the "narration + b-roll + AI visuals" composition**, this skill is not the right choice — gracefully deferring to the correct skill is better than forcing it into this one.

## Dimensions Locked in Phase 01 + BGM Dimension in Phase 09

Before entering Phase 02, `artifacts/01_production_config.json` must lock down all the following dimensions — downstream phases **are not allowed to re-decide**:

1. **Topic**: The subject (must contain at least 1 specific fact / number / named entity)
2. **Language**: Target language for script and subtitles (default English)
3. **Host on-camera**: `true` / `false` — the agent **deliberately** decides this at Phase 01 Step 1.3a. Determines downstream segmentation strategy (`false` prohibits lipsync segments, Phase 05 skips first-frame, Phase 09 skips PIP)
4. **Host persona + host_character_url** (only when `host_on_camera == true`): Host appearance (one-sentence description + reference image URL) — the agent decides image source / appearance at Phase 01 Step 1.3b-d
5. **Voice**: voice_id + voice_vendor=`"minimax"` (Pi runtime tts only supports MiniMax) — at Phase 01 Step 1.4 the agent auditions sample audio then selects; determines Phase 02 marker syntax (`<#X#>` + parenthesized interjection). **Required for both host modes** — voiceover always needs TTS
6. **Visual style**: **Prompt-modifier short phrase (≤ 1 sentence)** (containing color palette / lighting / texture / era_mood / style anchors keywords, not overloaded with detail) — verbatim appended to end of Phase 05 keyframe and Phase 07 video prompts
7. **Aspect ratio**: 16:9 or 9:16

Changing this set of dimensions = redo the entire video. So Phase 01 only proceeds once the agent's self-check on all dimensions passes. **The `host_on_camera` field is especially sensitive** — switching true/false causes downstream Phase 04 segmentation strategy to change completely (lipsync segments / PIP / Phase 05 first-frame / Phase 08 Line A all cascade).

**The 7th item — BGM — is not in Phase 01**: BGM is unrelated to script rhythm / visual segmentation, so deciding it in the first step is premature. Moved to Phase 09 Step 9.4 where the agent decides it (strongly recommended · can be skipped), finally stored in `09_compose.json.bgm` + `with_bgm_url`. Changing BGM only requires re-running Phase 09 Step 9.4 + downstream incremental steps, no need to redo upstream.

## Decision Guide for "Which Category for Which Script Sentence"

When writing the segment plan, follow these guidelines (not hard rules):

| Script Sentence Characteristics | `host_on_camera == true` Recommendation | `host_on_camera == false` Recommendation |
|---|---|---|
| Hook first sentence / emotional anchor for the entire segment / host's attitude | `lipsync` | `ai_video` (high visual impact anchor shot) or `material` (emotionally-charged stock b-roll) |
| "Imagine X / for example X / see the image" with abstract concept | `ai_video` (generated anchor shot) | Same |
| Number reveal / comparison / timeline | `ai_video` (hyperframes data animation can also go through material) | Same |
| Specific location / named person / past event | `material` (`still_image` / `video_clip`, `source_priority` selects dl stock-media / dl search + Wikimedia/NASA / location-exploration maps, etc.) | Same |
| Generic mood b-roll ("the world is changing") | `material` (`video_clip` / `still_image`, dl stock-media preferred) | Same |

Prompts are finalized in Phase 07 and submitted verbatim in Phase 08 — **do not rewrite prompts in Phase 08 / Phase 09**.

## Constraints Not Imposed (Differences from Upstream SOP)

- ❌ No forced 3-5 minute duration — script rhythm decides
- ❌ No forced 6-ACT structure — `docs/script_methodology.md` is soft guidance; a supplied structure is enhanced / annotated in Mode B, not rewritten
- ❌ No forced BGM volume at 0.85 — default value is in Phase 09, author can adjust
- ❌ No forced "≤8 Stinger/SFX cues for 5-minute video" — duration is variable, cue count is determined by content

Retained hard constraints:
- ✅ `[NEEDS VERIFICATION]` marker count is always 0 (`02_script.json.needs_verification_count: 0`)
- ✅ Banned openings ("Hello everyone" / "Thanks for watching" / "Today we'll talk about")
- ✅ Segments concatenated sequentially in ascending `segment_number` order, each segment stores `start_time` + `duration` as dual fields (both read directly from SRT word-level timestamps, **not accumulated from sums**); hard boundaries: `start_time[0] === 0` / `start_time[N-1] + duration[N-1] ≈ T_voice ±0.05s` / strictly increasing sequence / adjacent sanity check ±0.01s
- ✅ Material segments strip original audio track (voiceover is the authoritative audio track)
- ✅ Only 1 BGM track playing at any time (switch between dual tracks via silence, no crossfade overlay)
- ✅ Each phase completion must persist artifact → run the agent's self-check → (on pass) promote and proceed to the next phase (Phase 06 is mechanical, no creative self-gate)
