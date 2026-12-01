# Storyboard Methodology

The complete methodology for transforming `02_script.json` into a producible segment list, reused across Phase 04 / 05 / 07 / 08. This file is the methodology reference for these phases — **phase-specific step authority resides in each PHASE.md** — this file only carries strategy / formats / decision tables.

## Phase View (Which Phase Does What)

This skill splits the storyboard into 5 independent phases (each phase has its own artifact + self-check gate):

| Phase | What It Does | Self-Check Gate |
|---|---|---|
| **04 segment_plan** | Cut **rough segments** (≤15s) based on corrected SRT, decide category / service / start_time / duration / references placeholders / subtitle / title. **Does not write prompts, generate keyframes, cut audio, or decide host_pip (the agent decides that at Phase 10 Step 10.1)** | ✅ Structure self-check |
| **05 keyframes** | Generate all lipsync first-frames + ai_video multi-ref images via image-gen; **lipsync first-frame requires the agent's self-check** | ✅ First-frame self-check |
| **06 audio_slices** | ffmpeg cut audio slices + seedance real-person `dl asset register` | ❌ Mechanical (purely deterministic) |
| **07 requests** | Write video prompts (lipsync short form / seedance timestamp / non-seedance 7-element) + material refinement params + assemble each segment's complete request payload + `provider_request_duration` | ✅ Request body self-check (last self-check before spending money) |
| **08 video_generation** | **5 Stages**: Setup → Raw Generation (subagent runs raw, no download) → **Raw Self-Check Loop** (the agent self-checks **all** segments' raw visuals, each pass marks `raw_approved`) → **Finalize All** (generate precisely trimmed, silent, standardized-spec `assembly_url`, `online_url` as compatibility alias) → Final Review; local artifact incremental patch + `dl artifact write/finalize` re-push after each segment for real-time Canvas progress | ✅ Raw self-check · ✅ Final self-check |
| **09 compose** | Gatekeeper check → Step 9.1 concat `assembly_url` + overlay full voiceover producing `concat_url` → self-check v1 (can promote and end here) → Step 9.3 subtitles (strongly recommended · re-ASR for display SRT) producing `with_subtitles_url` → Step 9.4 BGM (strongly recommended · LUFS -22) producing `with_bgm_url` → exit self-gate (can promote / enter Phase 10) | ✅ v1 self-gate · ✅ Exit self-gate |
| **10 enhance** *(optional)* | Step 10.1 PIP producing `with_pip_url` → Step 10.2 audio cues (SFX/Stinger/AMB · LUFS) producing `with_audio_cues_url` → Step 10.3 endcard producing `with_endcard_url` → Step 10.4 social copy (no new video URL) → Step 10.6 final promote self-gate (can choose any URL in the chain as `video_url`) | ✅ Final promote |

## Core Invariants

- **Three-way category**: Each segment's `category` is one of `lipsync` / `ai_video` / `material`. **When `01_production_config.json.host_on_camera == false`, `lipsync` is prohibited** — no host on camera for this video
- **`host_on_camera == false` path**: 04_segments_plan only has ai_video + material; Phase 05 skips lipsync first-frame sub-gate; Phase 08 has no Line A; Phase 10 skips PIP entirely (Step 10.1 skipped)
- **Phase 04 is the rough cut stage** (≤ 15s per segment, **cut by voiceover beat / sentence, not by visual changes**); visual changes within a material segment (one 12s segment needing 3 different assets) are decided by **Phase 07's `visual_beats[]` field** when writing prompts. A 3-minute video typically has 12-18 segments, **not 50+**
- **Per-segment duration limit by service**: lipsync ≤ 15s / seedance/kling ≤ 15s / **`dlim2v` = 6 or 10s, pick one** / **`dli2v3` ≤ 8s** / material rough segment ≤ 15s / rendered_animation ≤ 15s
- **`start_time` + `duration` dual fields, both read directly from SRT** — `start_time` is the SRT start time of the first word in that segment (**not accumulated from Σ duration**); `duration` = next segment's start_time − this segment's start_time (last segment = T_voice − start_time). **Precise decimals (e.g., start_time=4.23s, duration=2.81s), not integers** — integer rounding is a provider-side requirement; Phase 07 uses `provider_request_duration = max(ceil(duration), provider_min)` to round up for submission
- **Hard boundaries + consistency** (Phase 04 self-check + Phase 08 final self-check must both pass):
  - `start_time[0] === 0` (first segment must start at 0)
  - `start_time[N-1] + duration[N-1] ≈ T_voice ±0.05s` (last segment must end at voiceover end)
  - `start_time` sequence strictly increasing
  - `start_time[i] + duration[i] ≈ start_time[i+1] ±0.01s` (adjacent sanity check)
- **No end_time stored** — `end_time = start_time + duration` is derived. SRT-anchored dual fields written independently mean a single segment error only affects that segment, doesn't cascade
- **Prompts are written and locked in Phase 07**; Phase 08 submits verbatim. **Do not rewrite prompts in Phase 08 / 09**
- **References system**: Phase 04 lists placeholders (`references_placeholders: ["keyframe", "audio1", "image1", "asset1"]` subset); Phase 05 / 06 realize them (keyframe URL / audio URL / asset_id); Phase 07 assembles into request payload. Convention element_id: `keyframe` = primary keyframe / `image1` `image2` = multi-ref / `audio1` = lipsync driving voice slice (**only lipsync segments cut audio**) / `asset1` = seedance real-person asset
- **Voiceover unified replacement path**: Phase 08 Step 8.4 takes approved raw and generates `assembly_url` (precise trim + `-an` + standardized spec); Phase 09 Step 9.1 only concats `assembly_url`, then overlays the full `voiceover_url` as the sole audio track at the end. `post_processing` only contains `trim_to`, **no `audio_replace` / `audio_url` fields**. **Lipsync segment `request.audio_url` only serves as lipsync sub-skill driving voice input** (sub-skill output video carrying driving voice is a side effect; assembly will strip it)
- **Two URLs per segment**: `raw_url` is the agent's self-check source for raw visuals / original audio / trace back; `assembly_url` is precisely trimmed, silent, standardized-spec concatenation input. `online_url` if retained is merely an alias for `assembly_url`
- **Material segments cut by visual elements, not by sentences** — if one sentence mentions 5 different visual things, that's 5 segments
- **Lipsync single segment ≤15s** (`dlai2v_pro` upper limit); voiceover with continuous narration > 15s must be split into multiple lipsync segments
- **Service must come from sub-skill's real menu** — load `video-generation` / `lipsync` skill docs on the spot
- **Ratio ≈70% material+AI / ≈30% lipsync** (soft suggestion)

## Provider Params Format for the Three Segment Categories

### Category: `lipsync`

**Lipsync is image + audio driven** — must first have a first-frame image (**subject (person / anthropomorphic character / animal etc.) + scene**), then feed the trimmed voice sub-segment. Whether the background can "naturally move" is guided by short background motion descriptions in the prompt (rain falling / waves rising / leaves gently swaying). Subject type is not limited to "host" — `dlai2v_pro` can drive lip movements for human faces / animal faces / anthropomorphic characters.

```json
// Written in Phase 04 (service locked, references_placeholders listed):
{
  "service": "dlai2v_pro",
  "references_placeholders": ["keyframe", "audio1"]
}
```

```json
// Request payload assembled in Phase 07 (references realized, prompt locked):
{
  "segment_number": 1,
  "category": "lipsync",
  "service": "dlai2v_pro",
  "request": {
    "image_url": "<Phase 05 first_frame_url>",
    "audio_url": "<Phase 06 audio_slice URL>",
    "prompt": "A <concise identity anchor> speaks <naturally|passionately> to camera with exact lip synchronization to the provided audio, subtle head nods and shoulder motion, <background description>, small conversational hand gestures, natural breathing motion, high quality, natural lighting, no subtitles",
    "out_path": "artifacts/generated/seg_001.mp4"
  },
  "post_processing": { "trim_to": 4.23 }
}
```

**Unified prompt template** — choose between `naturally` or `passionately` based on emotional intensity; other wording stays the same:

```
A <concise identity anchor> speaks <naturally|passionately> to camera with exact lip synchronization to the provided audio, subtle head nods and shoulder motion, <background description>, small conversational hand gestures, natural breathing motion, high quality, natural lighting, no subtitles
```

**Mode selection**:

- **Default `naturally`** — most cases, calm narration / explanation / analysis
- **`passionately`** — emotionally heavy / Hook / emphasis / Climax / turning point

The two modes only swap one word; the rest of the template is **exactly the same**.

> **Lipsync prompts do not append `<visual_style>`** — visual_style was already verbatim appended during Phase 05 first-frame keyframe stage (visual style is "baked into" the first-frame), and lipsync models drive lip movement based on the first-frame; re-appending visual_style in the prompt is redundant + destabilizes `dlai2v_pro`. **ai_video / material prompts still append visual_style** (to maintain visual style cross-segment consistency).

#### Key Rules

- **`<concise identity anchor>` is a brief identity anchor**: Keep only the most critical identity, outfit, or signature features from host persona / reference frame; don't pile on a long appearance checklist
- **Prompt must explicitly state speaking to camera / explaining**, with lip sync precisely matching `audio_url`, and include natural head, shoulder, gesture / breathing movements
- **Mode selection**: Default Natural; if the voiceover for this segment is a Hook / emotional anchor / Climax / emphasis / turning point → Passionate
- **`<background description>` must be ≤ 1 sentence** — short phrase / half sentence, **use only 1 key phrase**, **don't pile on multiple details**. Reason: lipsync model prompts that are too long become unstable; too many background details steal attention from the subject. Specific wording is freely chosen by the agent per scene, **this skill does not provide a template table** (to avoid template-style prompts making all video backgrounds look the same)

#### Prompt Engineering Reference

Lipsync prompts are simpler than ai_video — essentially one unified template `"A <subject> speaks <naturally|passionately> with ..."`, followed by background / micro-movements / quality / lighting. **Do not copy seedance timestamp storyboards or shot-by-shot 7-element checklists** — `dlai2v_pro` is a talking-head model; complex prompts actually destabilize it.

**Other rules**:

- First frame is a **scene shot**, not just a portrait — contains scene / props / lighting in a narrative beat. **Verbatim append** `01_production_config.json.visual_style` at the end
- Outfit can change segment-to-segment (science ACT wears lab coat / case-study ACT wears trench coat); visual continuity relies on face + signature accessories, not clothes
- Only 1 visible subject (the host themselves / anthropomorphic character / animal, pick one). Group shots / multi-subject scenes go to `ai_video` or `material`
- aspect_ratio matches `01_production_config.json.aspect_ratio`
- **First-frame image must pass the agent's self-check** — Phase 05 Step 5.4 self-check (a lipsync first-frame that fails means don't proceed to Phase 06) — wrong first-frame ruins the entire lipsync segment

### Category: `ai_video`

```json
{
  "service": "seedance-2-0",
  "prompt": "<complete prompt written per prompting template + visual_style verbatim appended at end>"
}
```

**Prompt Engineering Reference** (do not re-copy in this skill):

- **seedance family** (`seedance-2-0` / `seedance-2-0-fast`) → load `skills/visual-production/docs/video_prompting_seedance.md`
  - Format: **timestamp storyboard** — `[duration + style overview] + [multiple timestamp storyboard segments, each containing shot size / camera movement / action / props / dialogue] + [optional tail: consistency lock / negative prompts / single or multi-shot declaration]`
  - Duration → timestamp granularity (soft suggestion): 4-6s → 1-2 timestamps; 7-10s → 2-3; 11-15s → 3-4
- **non-seedance** (`kling-o3-ref2v` / `dlim2v` / `dli2v3` / `dlai2v` etc.) → load `skills/visual-production/docs/video_prompting_non_seedance.md`
  - Format: **Shot-by-shot 7-element checklist** — top segment overview line + each shot `[time]/shot size/camera move/feel/action+props+dialogue/transition` + ending `Style:` line

This skill does not reproduce these two docs — load them on the spot before writing ai_video prompts in Phase 07.

**Other rules**:

- Prompts are locked in Phase 07 (written into request.prompt); Phase 08 submits verbatim
- `seedance-*` with real-person reference → Phase 04 adds `asset1` to that segment's `references_placeholders`; Phase 06 runs `dl asset register` to get asset_id; Phase 07 prompt uses `@asset1` reference, request payload adds `asset_ids`
- **No audio mux** — ai_video segment voiceover replacement happens in Phase 09 unified step; Phase 08 Line B runs and first gets `raw_url`, after the raw self-check passes Step 8.4 generates silent `assembly_url`

#### Service Selection Priority

| Shot Type | Primary Service | Fallback | Notes |
|---|---|---|---|
| Real-person host reference ai_video / complex scene / multi-reference / strong character consistency need | `seedance-2-0` (4-15s) | `kling-o3-ref2v` | seedance real-person reference **must** first `dl asset register` (see `skills/visual-production/docs/video_prompting_seedance.md`) |
| Same seedance capability but tight budget / preview | `seedance-2-0-fast` | `kling-o3-ref2v` | Still in the top-tier family, not "lower tier"; just defaults to draft / preview |
| Simple ai_video (abstract animation / single first-frame / no real-person reference / normal camera movement) | `dlim2v` (6s or 10s, pick one) | `dli2v3` (≤ 8s) | Creative / stylized / not complex scenes use these two; cheaper |
| **lipsync segment (fixed)** | **`dlai2v_pro` (max 15s)** | — | lipsync skill uses this service exclusively; do not downgrade to regular `dlai2v` |

**Two principles**:

1. **When choosing between two, seedance takes priority** — seedance has the most stable overall quality; kling-ref is same tier but fallback position
2. **Don't use seedance / kling for simple shots** — abstract animation / stylized shots are perfectly fine with grok / veo; saves tokens and money

**seedance real-person reference hard constraints** (policy intercept):

- Real-person reference (real actors / known IP characters / user-uploaded real-person images, regardless of whether main character or any human face appearing in the shot) → **prohibit passing real-person reference images via bare `image_urls` / `ref_video_url`**
- Must first `dl asset register` each real-person character as an asset, get `asset_id`, reference via `--ark-asset-ids=asset_xxx`, use `@assetN` placeholder in prompt
- No real person (pure scene / objects / cartoon / landscape) → can directly use `image_urls`, no asset register needed
- Skipping asset register → upstream policy intercept or uncontrollable generation, **don't gamble**

### Category: `material` (Routed by `output_form` · `source_priority` Freely Combined Tool Chain)

Material segments split into **two layers**:

1. **`output_form`** (enum of 4 types, hard constraint) — determines Phase 08 ffmpeg recipe, **this layer cannot be relaxed**
2. **`source_priority`** (free-form array, soft constraint) — agent freely combines sub-skill tool chains, mutual fallback

#### `output_form` — 4 Types

| `output_form` | Phase 08 ffmpeg Pipeline | Applicable Scenarios | Default source_priority |
|---|---|---|---|
| `still_image` | scale → ffmpeg zoompan + `ken_burns_effect` | Historical archives / named entity images / static scenes / maps / any content where "an image can explain it" | `["dl stock search --type=image", "dl search + dl fetch (Wikimedia / NASA / Library of Congress)", "location-exploration static_map / streetview" (map segments), "dl-browser scrape" (when all else fails)]` |
| `video_clip` | crop / pad / scale → trim (with optional `source_seek`) | Dynamic scenes / generic mood b-roll / named entity event footage / current events | `["dl stock search --type=video", "dl search + dl fetch (news / documentary / NASA / Internet Archive)", "media-download (13 social media platforms / Vimeo / Mazwai)"]` |
| `rendered_animation` | hyperframes render (local `npx hyperframes render` or remote `dl hyperframes`) | Numbers / trends / comparisons / timelines | `["hyperframes (local npx) → hyperframes (remote dl)"]` — hyperframes tool chain only |
| `screenshot_citation` | dl browser screenshot → scale → ffmpeg zoompan + burn `citation_text` | **Fair-use citation**: X / Reddit / news articles / data dashboards / Wikipedia screenshots | `["dl-browser"]` — dl-browser tool chain only + compliance hard rules (see below) |

#### `source_priority` Free Combination + Optional `visual_beats[]` Segmentation

Agent writes the `source_priority` array **freely per scene** when writing requests in Phase 07; each entry is "tool combination + site hint" text; Phase 08 tries them in order, falling back to the next on failure. **No fixed sub-skill chain is enforced** — agent flexibly combines `dl stock-media` ↔ `dl search` ↔ `dl-browser` ↔ `media-download`.

**`visual_beats[]` optional field** — material segments can have multiple visual transitions internally:

- **Default: don't fill** (≥90% of material segments): one asset covers the entire segment
- **Fill** (≤10%): only when a voiceover sentence **genuinely jumps across multiple distinct visual anchor points** (≥3 independent anchors / number reveal series)
- Each `visual_beats[i]` contains `duration` + its own `output_form` + required fields for that form; `source_priority` / `aspect_ratio` are shared at segment level
- `Σ visual_beats[i].duration = segment.duration ±0.05s`
- `rendered_animation` / `screenshot_citation` forms **do not support visual_beats** (one composition / screenshot per segment)
- Phase 08 execution: run each visual_beat by output_form → output `raw/seg_<NNN>_beat_<i>.mp4` → ffmpeg concat → `raw/seg_<NNN>.mp4`
- **Fallback unit = visual_beat** (single beat failure runs fallback within that beat's source_priority; other beats unaffected; all beats fail before escalating to segment-level)

##### Key Strategy (mandatory): Re-searching with different queries within stock-media is the preferred retry path

**dl stock-media (direct API, covering Pexels / Pixabay / Openverse) is far more efficient than dl search + dl fetch / dl-browser scraping**. So `still_image` / `video_clip` form `source_priority` arrays follow this principle:

- `source_priority[0]` is `dl stock search` → when nothing is found, **first retry 2-3 times within stock-media with different queries** (synonyms / near-synonyms / add modifiers like cinematic / aerial / closeup / slow motion / vintage / etc.), rather than **immediately jumping to `source_priority[1]`**
- **Prefer matching the final video orientation**: 16:9 asset searches add `landscape / horizontal / wide / 16:9`, 9:16 adds `vertical / portrait / mobile / 9:16`; if stock results include width/height metadata, prefer orientation-matched assets. Aspect ratio is not a hard block; semantically more accurate but mismatched orientation is still acceptable, subsequent assembly defaults to crop; when the agent judges content preservation matters more, use `aspect_handling: "pad"`
- Only after 2-3 query changes all return 0 hits (stock-media truly has no assets) fallback to `source_priority[1]`'s `dl search + dl fetch` (general web, covering Wikimedia / NASA / Internet Archive and other long-tail sources)
- **`dl-browser` is not a stock scraping tool** — `dl-browser` only serves `screenshot_citation` form; `still_image` / `video_clip` stock scraping goes through `dl stock search` (direct API)

Query change example:

```
Original query: "ocean waves crashing"
Not found → try synonyms: ["ocean waves slow motion", "sea waves breaking", "rough sea cinematic", "stormy ocean aerial"]
Still not found → fallback to source_priority[1]: dl search "ocean waves CC0 stock video"
```

Example `still_image` segment ("Apollo 11 lunar landing"):

```jsonc
{
  "category": "material",
  "output_form": "still_image",
  "request": {
    "search_query": "Apollo 11 lunar module surface",
    "source_priority": [
      "dl stock search --type=image --query='Apollo 11 lunar' (Pexels/Pixabay/Openverse triple fallback)",
      "dl search 'Apollo 11 site:commons.wikimedia.org' + dl fetch",
      "dl search 'Apollo 11 NASA public domain' + dl fetch"
    ],
    "ken_burns_effect": "zoom_in",
    "selected_source_url": "<filled by agent after search, self-checked in Phase 08 raw stage>"
  }
}
```

Example `video_clip` segment (named entity "Strait of Hormuz satellite"):

```jsonc
{
  "category": "material",
  "output_form": "video_clip",
  "request": {
    "search_query": "Hormuz Strait satellite footage 2024",
    "source_priority": [
      "dl search 'Hormuz Strait satellite' (Reuters / NASA / government public)",
      "dl stock search --type=video --query='strait of hormuz aerial' (fallback generic strait video)",
      "media-download (social media post)"
    ],
    "selected_source_url": "...",
    "source_seek": 5.0,
    "source_duration": 3.0
  }
}
```

Example `screenshot_citation` segment (X post citation):

```jsonc
{
  "category": "material",
  "output_form": "screenshot_citation",
  "request": {
    "source_url": "https://x.com/some_user/status/123",
    "source_priority": ["dl-browser"],
    "wait_selector": "article",
    "hide_selectors": ["[data-testid=login-prompt]", "#cookie-consent"],
    "citation_text": "X @some_user · 2026-04-12",
    "ken_burns_effect": "zoom_in"
  }
}
```

Example `rendered_animation` segment (data animation):

```jsonc
{
  "category": "material",
  "output_form": "rendered_animation",
  "request": {
    "composition_html_path": "artifacts/compositions/seg_012.html",
    "duration_in_frames": 90, "fps": 30, "width": 1920, "height": 1080,
    "input_props": {...},
    "source_priority": ["hyperframes (local npx) → hyperframes (remote dl)"]
  }
}
```

#### Decision Principles (Which output_form to Choose)

| Script Sentence Characteristics | Recommended output_form |
|---|---|
| Historical archive / named entity (matching image of person / place / thing) / static scene / map view | `still_image` ← **preferred**, image search is faster and has broadest coverage compared to video search |
| Dynamic scene / generic mood b-roll / current events footage / real event material | `video_clip` |
| Number reveal / trend / comparison / timeline | `rendered_animation` |
| Fair-use citation: X / Reddit / news article / data dashboard / Wikipedia screenshot | `screenshot_citation` ← **last resort**, many compliance constraints + single video ≤25% duration share |

#### General Decision Principles

- If a script sentence **names a proper noun** (location / person / event / number), the material must **specifically** correspond — "Strait of Hormuz" cannot be satisfied with generic ocean footage
- Copyright priority: CC > government public > NASA public > fair-use short citation
- **Material segments' `references_placeholders` do not include `audio1`** — material doesn't cut independent audio slices; voiceover is uniformly overlaid in Phase 09 Step 9.1; "keep original audio" requirements move to Phase 10 Step 10.2 ambience track
- Splitting one sentence into multiple short material segments is better than hiding 5 visuals in one long segment — **material single segment recommended ≤3s** (`rendered_animation` exception: can extend to ≤10s since the information density needs time to digest)

### External Asset General Post-Processing (mandatory · applies to `still_image` / `video_clip` / `screenshot_citation` all three forms)

External assets almost always **don't match** `01_production_config.aspect_ratio`, **video sources often have a full 30s but only 3s is needed**. Phase 08 raw stage must process according to the recipe below, so what the agent self-checks in Step 8.3 is already at the target aspect:

#### Video Source Segment Extraction (`source_seek` + `source_duration`)

Only needed for `video_clip` form. When the video source is longer than the segment's needed duration, cut from a certain second of the source:

```bash
ffmpeg -y -ss <request.source_seek> -i <input> -t <request.source_duration> \
  -c copy artifacts/generated/raw/seg_<NNN>_pre_aspect.mp4
```

`source_seek` is decided by the agent when writing the request in Phase 07 (based on the actual content of the retrieved material, filled together with `selected_source_url`).

#### Aspect Ratio Handling (crop / pad / scale)

Determined by `production_config.aspect_ratio` and the asset's actual aspect ratio for ffmpeg processing:

| Target Aspect | Asset Aspect | Default Processing | Alternative |
|---|---|---|---|
| 16:9 | 16:9 | scale to 1920×1080 | — |
| 16:9 | 9:16 (tall vertical) | crop center strip both sides + scale | pad with black bars + scale |
| 16:9 | 4:3 / other landscape | crop top and bottom bars + scale | pad with black bars |
| 9:16 | 9:16 | scale to 1080×1920 | — |
| 9:16 | 16:9 (landscape) | crop center strip top and bottom + scale | pad with black bars |

**Default is crop** (looks better than black bars). If the agent's Step 8.3 self-check finds crop removed key content → take the "change prompt" path and re-generate + add `aspect_handling: "pad"` to the request (makes agent take the pad branch).

ffmpeg crop + scale recipe (16:9 target, 9:16 tall vertical asset):

```bash
ffmpeg -y -i <input> -vf "crop=ih*16/9:ih,scale=1920:1080" -c:a copy <output>
```

ffmpeg pad + scale recipe (alternative):

```bash
ffmpeg -y -i <input> -vf "scale=1080:-2,pad=1920:1080:(ow-iw)/2:0:black" -c:a copy <output>
```

`still_image` form also needs aspect handling — scale + crop/pad to target aspect before zoompan.

### `screenshot_citation` Detailed Sub-skill Chain

通过 `dl-browser` skill 使用 `dl browser` 操作云浏览器；本地渲染仍按 Hyperframes 等对应 skill 执行。典型网页截图场景：

- X / Reddit / Hacker News / forum posts: screenshot citation ("As one user noted on Reddit r/...")
- NYT / WSJ / academic PDF abstract pages: screenshot citing article viewpoints ("As reported by NYT on date X...")
- Data dashboards / charts (fred.stlouisfed.org / OurWorldInData / flightradar / marinetraffic, etc.): screenshot real-time data
- Wikipedia infobox / historical archive pages: screenshot as reference anchor
- Interactive maps (OpenStreetMap / Google Maps / custom tiles): when `location-exploration static_map` can't get a suitable view, this supplements (this scenario can also go in `still_image` form's source_priority backend rather than `screenshot_citation`, depending on whether fair-use citation is needed)

#### Workflow

```bash
# 1. 创建云会话并保存 request_id、session_ref；仅 active 后打开网页
dl browser create --timeout-minutes 5
dl browser status --session <session_ref>
# queued/creating 按回执间隔继续查询，不重复创建
dl browser open --session <session_ref> "<screenshot_params.source_url>"

# 2. Wait for key element to render (prevent capturing loading state)
dl browser wait --session <session_ref> selector "<screenshot_params.wait_selector>"  # e.g., "article" / "[data-testid='tweet']"

# 3. Hide overlays: cookie banner / signup nag / floating chat / sticky header
dl browser eval --session <session_ref> "Array.from(document.querySelectorAll('<hide_selector_1>, <hide_selector_2>')).forEach(e => e.remove())"
# e.g.: '[data-testid=login-prompt]', '#cookie-consent', '.signup-modal'

# 4. If there's a crop_selector, first get element bbox to determine crop region; otherwise full page screenshot
dl browser state --session <session_ref>
dl browser get --session <session_ref> bbox <index>   # 索引来自当前 state，可选
dl browser screenshot --session <session_ref> /tmp/shot-<segment_number>.png --full

# 5. 等 understand_media 核对截图；必要时重截，完成或无法继续时关闭
dl browser close --session <session_ref>
dl browser status --session <session_ref>
```

Static screenshot image → Phase 08 uses `ffmpeg` zoompan recipe with `post_processing.ken_burns_effect` to animate (see [Ken Burns Effect Selection](#ken-burns-effect-selection) table). Phase 08 simultaneously burns `request.citation_text` to the lower-right in small text (sans-serif / white text / semi-transparent black background) as source attribution.

#### `screenshot_citation` Compliance Hard Constraints (must be met; violation equals disciplinary breach)

| Rule | Why |
|---|---|
| **Only screenshot public URLs** (no login) | Private content / post-login content violates privacy + unclear license |
| **Must keep source attribution visible** (username / handle / domain bar / site name) | Legal prerequisite for fair-use citation |
| **Must lock `citation_text` in Phase 07 request payload** | Phase 08 burns it into the frame + pairs with script narration source attribution |
| **Must be used for commentary / citation / education**, not as generic b-roll out of context | Fair use boundary |
| **Do not screenshot paywalled / academic paid PDF / private emails** | License red line |
| **Screenshot material in a single video ≤25% of total duration** | Prevent parasitic feel (propping up content with others' material) |
| **Do not separately crop social media avatars / user face close-ups** | Portrait rights + ToS |
| **Do not crop out timestamps / usernames and other key attribution** | Equivalent to erasing the source |

#### 云会话注意事项

- 同一任务跨截图复用 `create` 返回的 `session_ref`，逐页 `open`；操作串行执行。截图完成或失败时 `close`，再查 `status` 确认资源停止和结算进度。
- 多个截图片段交给同一子任务处理，不自造 `work1` 等会话名。同一付款 Agent 的下一台浏览器需等上一台停止且结清费用。
- 截图必须写入沙箱 `/tmp/...` 文件，然后用 `understand_media` 核对质量，不输出 base64。云浏览器不能直接读取沙箱本地 HTML；本地 HTML 动画仍使用 Hyperframes 渲染链路。
- 云操作失败时保留诊断回执并处理原会话，不直接运行本地 `browser-use` 或另起浏览器兜底。

### Ken Burns Effect Selection

| Effect | Feel | When to Use |
|---|---|---|
| `zoom_in` | Tightening, rising tension | Before a reveal, after a data bomb |
| `zoom_out` | Pulling back, expanding scope | ACT scope transition |
| `pan_left` / `pan_right` | Discovery, following | Revealing the extent of something |
| `zoom_pan` | Most cinematic, emotionally heavy | Case study anchor / emotional climax |

## PIP (Picture-in-Picture) Rules

Phase 10 optionally overlays host PIP (lower-left small circular window) on material (or ai_video) segments — **the agent decides this at Phase 10 Step 10.1**.

- Size: ≈160×160 on 1920×1080; ≈140×140 on 9:16 (1080×1920)
- Position: lower-left — `x=30, y=H-200`
- Opacity: default `1.0`; reduce to `0.9` when material visuals are busy

PIP decisions are entirely handled in Phase 10:

- **Phase 04 does not write `host_pip` field** (segment_plan stage does not preset PIP decisions)
- **At Phase 10 Step 10.1 the agent decides**, three choices:
  - `Yes — overlay on all material + ai_video segments (recommended / default)` — keep the host "present" in all "external narrative" segments
  - `No`
  - `Specific segments` (fine control: some material segments are too visually busy / some ai_video abstract animations don't need it)
- **Lipsync segments never get PIP** — the frame already has the host speaking with lip sync; overlaying PIP is redundant + visually chaotic
- **When `01_production_config.json.host_on_camera == false`**: Step 10.1 is entirely skipped (no host image to overlay)
- Segment range reference reads `04_segments_plan.json.segments[].category` — **the agent commits to the final list itself** using its creative judgment

### PIP Mask / Overlay Image Production Discipline (Practical Experience · Mandatory)

PIP images must be **pre-rendered outside ffmpeg** (using PIL / ImageMagick / etc.); ffmpeg only does the overlay. The following 6 rules are pitfalls confirmed through agent runtime testing — **follow all of them, otherwise PIP will simply disappear / distort / misalign**:

#### 1. ❌ Don't use full-frame transparent PNG · ✅ Use small-sized overlay image

```
❌ overlay_image = 1920×1080 RGBA (only 160×160 has pixels in the lower-left, rest is fully transparent)
   → ffmpeg internally optimizes / skips almost fully transparent overlays = PIP shows zero pixels
✅ overlay_image = 160×160 RGBA (exactly the PIP's own size)
   → ffmpeg `overlay=x:y` uses x / y to position in lower-left; don't rely on transparent pixels for positioning
```

Debug method: test overlay with a solid red 200×200 small image — if it shows = filter works; if not = filter config wrong; overlay doesn't show but red block does = you're passing a full-frame transparent PNG as the overlay.

#### 2. PIP Source Crop: Take a square (top + horizontally centered), don't force-squish

`01_production_config.host_character_url` is typically a vertical portrait (typical 1792×2400 / 9:16 original). Directly resizing to 160×160 = squished face. **Correct approach**:

```python
# Pseudo-code (PIL)
img = Image.open(host_character_url)
zoom = 0.7  # Take 70% width (crop tight on subject, adjustable)
sq = int(img.width * zoom)
left = (img.width - sq) // 2  # Horizontally centered
top = 0                        # Start from top (head / subject is in upper half)
crop = img.crop((left, top, left + sq, top + sq))
pip = crop.resize((160, 160), Image.LANCZOS)
```

Crop start point (`top = 0`) assumes subject is in the upper half (normal head-and-shoulders shot satisfies this); if subject is in the middle (half-body shot positioned lower), change to `top = (img.height - sq) // 2` for centered crop.

#### 3. Circular Mask + Border: PIL Pre-render, Output Small PNG

```
1. Draw a solid-color base circle (dark color, e.g., dark teal #1a4d4d) — ensures PIP has a
   backdrop even on dark backgrounds, won't "see through" to invisible edges
2. Use `ellipse` mask to crop host square image into circle and composite
   (`Image.composite(host_resized, dark_circle, ellipse_mask)`)
3. Draw white border ring (default width=3 / color #FFFFFF) — border color **should not** be warm
   (amber / gold etc.): poor visibility on dark video + stylistically jarring
4. Output 160×160 RGBA PNG (preserve transparent background so overlay area outside
   the circle doesn't block the video)
```

**74% Non-zero Alpha Threshold** (mandatory · post-render sanity check):

```python
# Pseudo-code · numpy / PIL
alpha = np.array(pip_overlay)[:, :, 3]
non_zero_ratio = (alpha > 0).sum() / alpha.size
assert non_zero_ratio >= 0.74, f"PIP overlay alpha non-zero ratio {non_zero_ratio:.2%} < 74%"
```

Below 74% means the transparent area is too large (circle + rounded rectangle typical shapes have non-zero alpha ratio above 75%) — possibly source crop misalignment / mask shape bug / entire image is essentially transparent (ffmpeg will optimize it away; this is the early warning for rule #1). **If it doesn't pass → don't proceed to Step 9.8c**, go back and debug the PIL rendering logic.

The entire PIP overlay image (including base circle + host + border) is 160×160 (or 140×140 for 9:16) — **not** full-frame; ffmpeg overlay uses `overlay=30:H-200` for positioning.

#### 4. PIP Timeline Uses "Post-edit Video Time", Not Voiceover Time

`enable='between(t,start,end)'` where `t` is the **current composite video's timeline** (the video being overlaid onto), not the original voiceover timeline. If Phase 09 Step 9.1 chose **mode 1 visual gap** (failed segments don't get black padding, letting voice naturally leak into the next segment's visuals) or there are pause cuts in between, video time will be shorter than voiceover time.

Conversion formula:

```
video_time = voiceover_time - cumulative_skipped_duration_before_this_point
```

Example: A PIP time point at voiceover 102s, if two pause segments were cut before that point (each ≈1.4s), video_time ≈ `102 - 1.416 - 1.432 ≈ 99.15s`. Without conversion → PIP switch points will be misaligned.

**When using Phase 09 Step 9.1 mode 2 black padding**, no conversion is needed (video time == voiceover time) — recommending default mode 2 is precisely to avoid this conversion pitfall.

#### 5. Resolution Standardization is a Prerequisite for PIP to Work

PIP `y = H - 200` (e.g., y=880 on 1080×Y) — if different segments have inconsistent resolutions (e.g., 752×416 / 1280×736 / 1920×1080 mixed), y=880 on a 736px-high segment goes directly off-screen = PIP only visible in some segments.

**This is exactly why Phase 09 Step 9.0 Part 2 ffprobe resolution check + Step 9.1 path B re-encode fallback exists as a hard requirement** — all segments must be normalized to target resolution before concat (16:9 → 1920×1080; 9:16 → 1080×1920), so PIP overlay y-coordinate is stable.

#### 6. ffmpeg Overlay Command Template

```bash
ffmpeg -y \
  -i base_video.mp4 \
  -i pip_overlay_small.png \   # 160×160 RGBA, not full-frame
  -filter_complex "[0:v][1:v]overlay=30:880:enable='between(t,18.9,38.2)+between(t,44.0,137.3)'[vout]" \
  -map "[vout]" -map 0:a \
  -c:v libx264 -preset fast -crf 22 -pix_fmt yuv420p \
  -c:a copy \
  output.mp4
```

Key parameters:

- `overlay=30:880` — lower-left, `x=30, y=H-200` (1080 video → y=880; 1920 vertical video → y=1720)
- `enable='between(t,...)+between(t,...)'` — plus sign chains multiple intervals, only shows during `pip.segments[]` time ranges
- `-c:a copy` — audio track not re-encoded (PIP overlay doesn't affect audio)
- Video re-encode is mandatory (overlay changed pixels) — preset fast / crf 22 balances quality and speed; final version Step 9.8 can use preset slow / crf 18

## Three-Route Video Generation + Per-Segment Post-Processing (Phase 08)

Video generation runs in **Phase 08** — must first pass Phase 04 (structure) / Phase 05 (first-frame) / Phase 07 (request body) three self-check gates. Each segment goes through **raw generation → raw self-check → assembly clip generation** three steps.

**Core concept**: This phase has **three stages** — **Raw Generation** (subagent runs raw video) + **Raw Self-Check Loop** (the agent self-checks **all** segments' raw visuals, each pass marks `raw_approved`) + **Finalize All** (generate precisely trimmed, silent, standardized-spec `assembly_url`, and patch `status: done` + `online_url = assembly_url`). Phase 09 has a gatekeeper check before starting; if not ready, sends back to Phase 08. See `phases/08-video-generation/PHASE.md` for details.

### Three Route Entries

- **Line A** (`category: "lipsync"`) → `lipsync` skill:
  - `dl lipsync --service=dlai2v_pro --image-url=<request.image_url> --audio-url=<request.audio_url> --prompt="<request.prompt>"`
  - First-frame already user-approved in Phase 05; audio slice already cut in Phase 06
- **Line B** (`category: "ai_video"`) → `video-generation` skill:
  - `dl generate-video --service=<request.service> --prompt="<request.prompt>" --duration=<request.duration> --image-refs=... --ark-asset-ids=... --out=<request.out_path>`
  - seedance real-person reference asset_id already obtained in Phase 06
- **Line C** (`category: "material"`) → routed by `output_form` (4 form types each have their own pipeline; agent freely combines tool chains in `source_priority` array with mutual fallback)

### Per-Segment Post-Processing: Phase 08 Generates Assembly / Phase 09 Only Concats

**Phase 08 Step 8.4 does all segment-level processing**. After each segment's raw is approved, it generates `assembly_url`: precisely trimmed to `post_processing.trim_to`, `-an` to strip audio, standardized resolution / fps / SAR / pix_fmt, uploaded then patched `done`.

**Phase 09 Step 9.1 only does composition** (see `phases/09-compose/PHASE.md` for details):

1. **Verify `assembly_url`** (duration / no audio / resolution / fps / SAR / pix_fmt)
2. **Concat video streams** (no audio track)
3. **Overlay the full `voiceover_url` as the sole audio track** at the end

This path guarantees:

- No AAC frame granularity drift at segment boundaries (segment-level audio already stripped)
- User can use `raw_url` to review original audio / driving audio; final concatenation only trusts `assembly_url`

### Execution Mode

Per SKILL.md "Correlation Guardrails" rule #3 — **Phase 08 defaults to subagent-per-N-segments mode**:

| Mode | When to Use | How It Works |
|---|---|---|
| **Subagent per N segments** (recommended default) | Any video with N ≥ 5 / heavy fallback branching / multiple asset registers / multiple `screenshot_citation` | Launch ceil(N/3) subagents, each handles 1-3 segments: subagent internally `--wait` serial → post-process → write shard JSON |
| **Main agent sequential** | Debug / pace control / very few segments (≤4) | One segment at a time, `--wait` blocking |

**Prohibited mode**: Main agent fan-out multiple async calls then receiving N callbacks. Callbacks coming back out of order is a known trap.

> 多个 `screenshot_citation` 片段交给同一子任务串行执行，通过 `dl browser` 复用真实云会话引用，遵循上面的云会话规则。

## AI Fallback Duration Quick Reference (material → ai_video Fallback Dedicated · Mandatory Inline)

material search fails → AI generation fallback. **Must re-select duration by service's real limits; don't rely on memory** — when fallback triggers, agent context is often already tens of thousands of tokens deep, and video-generation sub-skill docs may have been compressed away:

| service | Supported Duration | Integer? | Notes |
|---|---|---|---|
| `seedance-2-0` / `seedance-2-0-fast` | 4-15s | ✅ | **Preferred fallback** — most flexible duration range |
| `kling-o3-ref2v` | See sub-skill | - | Alternative fallback; when uncertain, load sub-skill docs on the spot |
| `dlim2v` | **6s or 10s, pick one** | ✅ | planned ≤6s → pick 6s; 7-10s → pick 10s; >10s → split segment or switch service |
| `dli2v3` | **≤8s** | ✅ | >8s → split segment or switch service |
| `dlai2v_pro` (lipsync) | ≤15s | Allows decimal | lipsync segment only, **not used as ai_video fallback** |

**Mandatory discipline**:

1. When fallback triggers, agent must **check this table first** to select service + adjust duration
2. If planned material duration (mostly ≤3s) falls above a service's minimum duration (e.g., seedance min 4s / `dlim2v` 6s / `dli2v3` ≤8s integer), **round up to service minimum + Phase 08 post-processing trims back to planned duration**
3. Do not assume service durations from memory — **this table is authoritative** (synced with video-generation sub-skill docs)
4. This table is inlined at `phases/07-requests/PHASE.md` Step 7.3 / `phases/08-video-generation/PHASE.md` Step 8.2 fallback ladder / Step 8.3 "downgrade to material" sub-flow — agent doesn't need to jump to docs on fallback critical path

## Fallback Ladder (Per-Segment)

| Scenario | Handling |
|---|---|
| seedance-2-0 generation failure / content moderation block | retry 1 time → modify prompt wording and resubmit → downgrade to `seedance-2-0-fast` → downgrade to `kling-o3-ref2v` (if scene still needs real-person ref / complexity) → change category to material (take Line C) → mark entire video `quality_tier="degraded"` |
| kling generation failure | retry 1 time → modify prompt → downgrade to simpler tier (`dlim2v` / `dli2v3`, adjust duration per AI fallback duration quick reference table) → change category to material |
| Simple ai_video (grok / veo) failure | retry 1 time → switch to another simple tier (grok ↔ veo, adjust duration per table) → change category to material |
| material not found (`source_priority` all failed) | 1) Next tool combination in `source_priority` array → 2) Change search query / search provider → 3) Switch output_form (e.g., `still_image` to `screenshot_citation`, complex visualization to ai_video using `dlim2v` / `dli2v3` + **adjust duration per AI fallback duration quick reference table**) → 4) Downgrade to generic stock (mark `quality_tier=degraded`) |
| lipsync failure | Modify first_frame_prompt and regenerate first_frame → resubmit; still fails → downgrade to material + host PIP (patch `category` + `output_form`) |
| seedance real-person asset register failure | Check `host_character_url` accessibility → retry register; still fails → switch to `kling-o3-ref2v` (kling doesn't need register) |

**Don't rewrite the entire segments_plan** — handle per-segment. Any fallback trigger modifies the corresponding segment's `request.service` (or `category` / `output_form`) + shard adds `fallback_applied`; record in `09_compose.json.notes` / `10_final.json.notes` when necessary.

## Web Scraping Tool Quick Reference

Phase 04 segment cutting (deciding material segment `output_form`) + Phase 07 writing material refinement params + `source_priority` + Phase 08 Line C may all invoke web tools. pi-mono currently has four capability layers:

### Layer 1: Stock Media API (Most Efficient, Preferred)

- `dl stock search --query="…" --type=image|video --limit=N` — **cross Pexels / Pixabay / Openverse** direct API search, default sequential fallback; **several times faster than dl-browser scraping stock sites**, high hit rate
- `dl stock download --asset-id=... --url=... --metadata-json=...` — direct CDN pull
- Belongs to `stock-media` skill; **`still_image` / `video_clip` form `source_priority` should put this first**

### Layer 2: Pure HTTP Scraping (General / Long-tail)

- `dl search --query="…" --provider=baidu|serper|parallel|tavily|brave` — 必须显式选择供应商；网页和研究型搜索优先 Parallel（fast 模式，默认 10 条、最多 20 条）；中文来源补充用 Baidu，Google 来源用 Serper，时间过滤交叉验证可用 Brave，Tavily 保留备用。完整参数见 `external-research` skill；不支持 `auto`。
- `dl fetch <url> --mode=text|markdown|raw --max-bytes=N` — single URL one-shot read, **raw mode can download binary** but limited to ≤50MB. Belongs to `external-research` skill
- `dl download-media --url=...` — **video / audio binary download (500MB limit)**, supports TikTok / IG / Twitter / Bilibili / Vimeo / Reddit / SoundCloud / Twitch / Pinterest / Dailymotion / Loom / Rutube / Streamable. **Does not support Pexels / Pixabay / Coverr direct links (platform_unsupported)** — but many free-license videos are actually hosted on Vimeo (Mazwai / some Coverr, etc.), those can use media-download. Belongs to `media-download` skill

**Video binary download selection** (this applies throughout `video_clip` form's `source_priority` array for all video scraping branches):

```
After getting a video URL:
1. First try dl fetch --mode=raw --max-bytes=50000000  → success means done (short b-roll under 50MB usually passes)
   ↓ fails: file_too_large / gateway block / site anti-bot
2. Fallback to dl download-media --url=<URL>  → 500MB limit, covers media-download skill's 13 supported platforms
   ↓ still fails: platform_unsupported / content_not_found
3. Switch to next tool combination in `source_priority` array → still nothing then switch `output_form` (e.g., `video_clip` to `still_image` + ken_burns, complex visualization to ai_video using `dlim2v` / `dli2v3` per AI fallback duration quick reference table)
```

`dl fetch --raw` is a lightweight general download (no extractor, no page parsing), suitable for **direct mp4 / mp3 links**; `dl download-media` uses dedicated platform extractors (cobalt / similar), suitable for **video pages with embedded players** (YouTube not in supported list / currently blocked by anti-bot). The two complement each other without overlap.

### 第 3 层：云浏览器网页交互

- `dl browser <subcommand> --session <session_ref>`：网页导航、元素操作、填写、截图和脚本执行；使用前加载 `skills/dl-browser/SKILL.md`，按其创建和收尾流程操作。截图保存到沙箱，再用 `understand_media` 检查；未提供 Cookie 导入导出。
- Use cases: JS-rendered pages / screenshot X / Reddit / news / charts / real-time data dashboards / complex interactions (**`screenshot_citation` form's only tool**)
- 会话内串行操作；完成、取消或失败时 `close` 并查询状态。不要按本地 daemon 的内存或启动耗时推算云端行为。
- **Not used for** Pexels / Pixabay direct link scraping (`dl stock search` Layer 1 already directly covers these)

### Layer 4: Content Understanding (Image Reading)

- `understand_media` tool — visual understanding in sandbox (hono-pi-e2b's `understand-media-tool.ts`), reads `/tmp/*.png` screenshots then judges quality / extracts text / verifies license / determines ken-burns start/end frames
- Must be used after dl browser screenshots, **don't let the main LLM read base64 pixels**
- **Only used by `screenshot_citation` form** — `still_image` / `video_clip` form raw video should not be verified with `understand_media` (the agent self-checks it in Phase 08 Step 8.3)
