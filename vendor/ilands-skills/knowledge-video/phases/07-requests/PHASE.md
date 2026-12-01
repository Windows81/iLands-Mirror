# Phase 07: Requests (Assemble Each Segment's Complete Request Payload)

## Goal

Write video prompts + material refinement params, aggregate Phase 04/05/06 outputs into **one directly-fireable request payload per segment**, persist as `artifacts/07_segments_pipeline.json`. Each segment also initializes execution fields (status: pending + raw_url/assembly_url/online_url null) — **Phase 08 in-place patches these execution fields on the same artifact**, not writing a separate `08_xxx.json`. Phase 08 takes this file and fires segment by segment, no longer fan-in from multiple upstream sources.

This is the agent's last self-check before spending money — wrong prompts / wrong params after generation is the most expensive mistake, so the agent must scrutinize every request body itself.

## Required Inputs

- `artifacts/01_production_config.json` (`visual_style` / `aspect_ratio` — for verbatim append at prompt end)
- `artifacts/04_segments_plan.json` (segments list + timing + service + output_form)
- `artifacts/05_keyframes.json` (each segment's keyframe / ref images URL)
- `artifacts/06_audio_slices.json` (each segment's audio slice URL + asset_id)

## Required Reads

- `docs/storyboard_methodology.md` full text (three segment category provider_params formats + material `output_form` 4 types + `source_priority` free combination + external asset general post-processing + Ken Burns selection table + `screenshot_citation` compliance constraints + AI fallback duration quick reference)
- Before writing ai_video prompts, load `skills/visual-production/docs/video_prompting_seedance.md` (seedance family) + `video_prompting_non_seedance.md` (kling / grok / veo / ltx, etc.)

## Workflow

### Step 7.0 — Pre-requisite Hard Rules (Mandatory · Read Before Writing Any Request)

1. **lipsync and ai_video are two independent `dl` commands** — `dl lipsync` (lipsync segments, service fixed `dlai2v_pro`) and `dl generate-video` (ai_video segments, service ∈ seedance / kling / grok / veo / ...) **are not two modes of the same CLI**. Phase 07 request payload assembly strictly branches by `category`; Phase 08 routing selects Line A vs Line B by `category`. **Do not** write `dlai2v_pro` as `dl generate-video --service=dlai2v_pro`, and **do not** write seedance / kling as `dl lipsync` services.
2. **aspect_ratio locked to Phase 01 throughout** — every segment request payload's `aspect_ratio` field must verbatim equal `01_production_config.json.aspect_ratio`, **no defaults / no "guess from prompt"**. Aspect drift means Phase 08 video and Phase 05 keyframe have mismatched dimensions / Phase 09 concatenation produces black bars or cropping. `rendered_animation` form segment `width` / `height` must also derive from aspect_ratio: `16:9` → 1920×1080; `9:16` → 1080×1920. **External assets (`still_image` / `video_clip` / `screenshot_citation`) with wrong aspect** are handled by Phase 08 raw stage's unified ffmpeg crop/pad/scale (default crop).
3. **`Read` `skills/video-generation/SKILL.md` full text before writing ai_video prompts** — read service menus / params / limits on the spot. This skill does not reproduce them.

### Step 7.1 — Write Video Prompt for Each lipsync / ai_video Segment

Branch by `04_segments_plan.json.segments[i].category` + `.service`:

**lipsync segments** — unified template, choose between `naturally` or `passionately` based on emotional intensity (other wording stays the same):

```
A <concise identity anchor> speaks <naturally|passionately> to camera with exact lip synchronization to the provided audio, subtle head nods and shoulder motion, <background description>, small conversational hand gestures, natural breathing motion, high quality, natural lighting, no subtitles
```

> **All subjects (person / cat / dog / other) use the same set of descriptions** — including `hands resting gently` / `relaxed shoulders` / `natural breathing motion` etc. Anthropomorphized descriptions for non-human subjects work too; testing shows `dlai2v_pro` is more stable with them. **No longer conditional**.

**Mode selection**:

- **Default `naturally`** — most cases, calm narration / explanation / analysis
- **`passionately`** — emotionally heavy / Hook / emphasis / Climax / turning point

The two modes only swap one word; the rest of the template is **exactly the same** (including `subtle head nods and shoulder motion` / `small conversational hand gestures` wording + `natural lighting` + `no subtitles`).

> **lipsync prompts do not append `<visual_style>`** — visual_style was already verbatim appended during Phase 05 first-frame keyframe stage (visual style "baked into" first-frame), and lipsync models primarily drive lip movement based on first-frame; re-appending visual_style in the prompt is redundant + destabilizes `dlai2v_pro`. **ai_video / material prompts still append visual_style** (maintaining visual style cross-segment consistency).

##### Key Rules

- **`<concise identity anchor>` is a brief identity anchor**: Keep only the most critical identity, outfit, or signature features from host persona / reference frame, e.g., `the science host in a white coat`, `the analyst wearing round glasses`, `the robot narrator`; don't pile on a long appearance checklist
- **Prompt must explicitly state speaking to camera / explaining**, with lip sync precisely matching `audio_url`, including natural head, shoulder, gesture / breathing movements
- **Mode selection**: Default `naturally`; if voiceover for this segment is Hook / emotional anchor / Climax / emphasis / turning point → `passionately`
- **`<background description>` must be ≤ 1 sentence** — short phrase / half sentence, **use only 1 key phrase**, **don't pile on multiple details**. Lipsync model prompts that are too long become unstable + too many background details steal attention from subject. **This skill does not provide a template table** — choose wording freely per scene to avoid template-style prompts making all video backgrounds look the same
- **Always end with `no subtitles`** — prevent lipsync model from auto-burning subtitles onto video (subtitles are burned in Phase 09 via create-subtitles; raw video should be clean without subtitles)
- **Do not copy seedance timestamp storyboards or 7-element checklists** — `dlai2v_pro` is a talking-head model; complex prompts actually destabilize it

**ai_video segments (seedance family)** — **timestamp storyboard** format. Load `skills/visual-production/docs/video_prompting_seedance.md` on the spot for reference; duration → timestamp granularity (4-6s: one or two / 7-10s: two or three / 11-15s: three or four).

**ai_video segments (non-seedance)** — **Shot-by-shot 7-element checklist** format. Load `skills/visual-production/docs/video_prompting_non_seedance.md` on the spot for reference.

**ai_video / material segment prompts verbatim append** `01_production_config.json.visual_style` at end. **lipsync segments do not add visual_style** (already baked into Phase 05 first-frame keyframe stage).

### Step 7.2 — Write Refinement Params for Each Material Segment (Decide output_form + Optional visual_beats)

**Phase 04 cut rough segments** (material segments ≤ 15s); this phase writes prompts and **decides each segment's visual strategy**:

1. **Decide `output_form`** (one of 4 types): `still_image` / `video_clip` / `rendered_animation` / `screenshot_citation`
2. **Decide whether to use `visual_beats[]`** — default **don't fill** (one asset covers entire segment); only fill when a voiceover sentence **genuinely jumps across multiple distinct visual anchor points** (e.g., names 3-4 entities / number reveal series)
3. **Write `source_priority`** tool chain (agent freely combines, mutual fallback)
4. **Fill form-required fields** (see table below)

#### When to Fill `visual_beats[]` (Agent Decision)

- **Don't fill** (90% of cases): one voiceover segment = one visual concept (one strait satellite image / one data chart / one event video)
- **Fill** (≤10% of cases): voiceover one sentence **jumps across multiple distinct visual anchor points**, e.g.:
  - "30% of global maritime oil, passing through the Strait of Hormuz, mainly going to China / India / Japan" → 3 visual_beats (strait satellite / oil tankers / global map marking Asian destinations)
  - "1990: 8.7 GT, 2024: 14.1 GT, 60% growth" → 2-3 visual_beats (number reveal series)
- **Decision criterion**: ≥3 independent visual anchor points / named entities in the same voiceover sentence; otherwise **don't cut**

#### `output_form` Required Fields Table

| `output_form` | Required Fields (Segment-level or visual_beat-level) | Recommended source_priority (Agent Can Modify) |
|---|---|---|
| `still_image` | `search_query` + `ken_burns_effect` + `selected_source_url` (filled after search) + aspect/source handling done by Phase 08 raw stage | `["dl stock search --type=image (Pexels/Pixabay/Openverse triple fallback); if not found, retry 2-3 times within stock-media with synonym/near-synonym/modifier queries", "dl search 'site:commons.wikimedia.org' + dl fetch (only after stock-media multiple 0-hit attempts)", "dl search 'NASA / Library of Congress public domain' + dl fetch (long-tail fallback)"]` |
| `video_clip` | `search_query` + `selected_source_url` (filled after search) + `source_seek` (video source start second for extraction) + `source_duration` (how long to extract) + aspect handling done by Phase 08 raw stage | `["dl stock search --type=video; if not found, retry 2-3 times within stock-media with synonym/near-synonym/modifier queries", "dl search '<query> CC0 stock video' + dl fetch (only after stock-media multiple 0-hit attempts)", "media-download (13 social media platforms / Vimeo / Mazwai) (fallback)"]` |
| `rendered_animation` | `composition_html_path` (agent writes HTML to `artifacts/compositions/seg_<NNN>.html`) + `duration_in_frames` (= duration × fps) + `fps` (default 30) + `width` / `height` (derived from production_config.aspect_ratio: 16:9 → 1920×1080; 9:16 → 1080×1920) + `input_props` (variable JSON: title / data / labels) | `["hyperframes (local npx) → hyperframes (remote dl)"]` — hyperframes only. **Does not support `visual_beats`** — one composition per segment |
| `screenshot_citation` | `source_url` (public URL, no login) + `wait_selector` + `hide_selectors[]` + `crop_selector` + `ken_burns_effect` + **`citation_text`** (mandatory, fair-use legal prerequisite) | `["dl-browser"]` — dl-browser only; compliance constraints detailed in `docs/storyboard_methodology.md` "`screenshot_citation` Compliance Hard Constraints" table |

#### `visual_beats[]` Array Format

Each element in `visual_beats[]` is a visual beat, containing **its own** `output_form` + `duration` + that form's required fields (`search_query` / `selected_source_url` / `source_seek` / `source_duration` / `ken_burns_effect`, etc.). **Segment-level fields (`source_priority` / `aspect_ratio`) are shared**:

- Different beats **can mix output_forms** (one still_image + one video_clip + one still_image)
- Each beat shares segment-level `source_priority` (saves tokens)
- `Σ visual_beats[i].duration = segment.duration ±0.05s`

#### `source_priority` Field Semantics + Stock-media Query Change Strategy (Mandatory)

Every material segment request must contain a `source_priority` array — agent freely combines tool chains per scene:

- Phase 08 raw stage tries in array order, falling back to next tool combination on failure
- All fail before entering AI generation fallback (`dlim2v` / `dli2v3` simple tier, select per "AI Fallback Duration Quick Reference" table below)

**Core strategy (for `still_image` / `video_clip` forms)**:

- **User-provided assets first**: before stock / web search, check `user-inputs`, `SYSTEM_CONTEXT.reference_list`, and prior artifacts for user-provided footage, images, source URLs, brand assets, or endcard assets. If a provided asset fits the segment, use it as `selected_source_url` and only search externally when no suitable user asset exists.
- **`dl stock search` is always source_priority[0]** — several times faster than `dl search + dl fetch` or `dl-browser` scraping
- **Prefer matching final video orientation**: `16:9` queries add `landscape / horizontal / wide / 16:9`, `9:16` queries add `vertical / portrait / mobile / 9:16`; if results have width/height metadata, prefer orientation-matched assets. Aspect ratio is not a hard block: semantically more accurate but mismatched orientation is still acceptable; Phase 08 defaults to crop; when the agent judges content preservation matters more, add `aspect_handling: "pad"`
- **Re-searching with different queries within stock-media is the preferred retry path** — when not found, **first** try 2-3 times with synonyms / near-synonyms / adding modifiers (cinematic / aerial / closeup / slow motion / vintage / etc.) within `dl stock search`; don't immediately jump to `source_priority[1]`
- Only after 2-3 query changes all return 0 hits, fallback to `source_priority[1]`'s `dl search + dl fetch` (general web long-tail)
- **`dl-browser` is not a stock scraping tool** — only serves `screenshot_citation` form

Query change example:

```
Original query: "ocean waves crashing"
Not found → try synonyms: ["ocean waves slow motion", "sea waves breaking", "rough sea cinematic", "stormy ocean aerial"]
Still not found → fallback to source_priority[1]: dl search "ocean waves CC0 stock video"
```

#### aspect / source_seek Field Semantics (`still_image` / `video_clip` Common)

- `selected_source_url`: Agent **runs search + picks one result** when writing the request in Phase 07, filling it in for Phase 08 raw stage to consume directly (avoids Phase 08 searching again)
- `source_seek` (`video_clip` only): Video source doesn't necessarily start from 0. Agent sees the retrieved video is 30s but only wants 3s from the middle; fill the start second of those 3s; fill `null` if starting from 0
- `source_duration` (`video_clip` only): How long to extract from `source_seek` (usually = segment.duration; can be slightly longer for buffer)
- Aspect ratio handling is **automatic**: Phase 08 raw stage runs ffmpeg crop / pad / scale per `01_production_config.aspect_ratio`, default crop; if the agent's Step 8.3 batch self-check finds crop removed key content → re-generate with `aspect_handling: "pad"` field added

#### `rendered_animation` Additional Discipline

- HTML composition uses hyperframes format: HTML is the video's source of truth, `data-*` attributes define timing, GSAP timeline drives animation, CSS determines appearance. **Load `skills/hyperframes/SKILL.md` + `skills/hyperframes/references/data-in-motion.md` before writing to check templates on the spot** — this skill does not reproduce them
- Data extracted from script / `02_script.json.fact_inventory`: numbers / trend lines / comparisons / timelines. **Do not fabricate data** — hardcoding data into HTML is less ideal than attaching `input_props` for Phase 08 to inject at render time (agent changes data without changing HTML)
- Fonts: Chinese/English / CJK / RTL don't need manual `<link>` Google Fonts — sandbox + hyperframes-renderer Cloud Run have pre-installed Noto triple (fonts-noto-cjk / fonts-noto-core / fonts-noto-color-emoji), directly use `font-family: 'Noto Sans CJK SC'` / `'Noto Sans Arabic'` / `'Noto Sans'`
- visual_style is **not** directly appended to HTML — hyperframes is CSS-driven; translate visual_style into colors / font sizes / rhythm (reference `skills/hyperframes/palettes/*.md` for matching palette)

### Step 7.3 — Calculate `provider_request_duration` (ai_video / Material Fallback to AI)

Providers have minimum durations + often require integers. **This table is authoritative**, synced with video-generation sub-skill docs — when fallback triggers, agent context is often already compressed, **inlined here to avoid agent guessing from memory**:

| service | Supported Duration | Integer? | Notes |
|---|---|---|---|
| `dlai2v_pro` (lipsync) | 3-15s | Determined by audio | Only pass `audio_url + image_url/keyframes + prompt`; do not also pass `duration` |
| `seedance-2-0` / `seedance-2-0-fast` | 4-15s | ✅ | ai_video primary + AI fallback **preferred** — most flexible duration range |
| `kling-o3-ref2v` | See sub-skill | - | Alternative; when uncertain, load sub-skill docs on the spot |
| `dlim2v` | **6s or 10s, pick one** | ✅ | planned ≤6s → pick 6s; 7-10s → pick 10s; >10s → split segment or switch service |
| `dli2v3` | **≤8s** | ✅ | >8s → split segment or switch service |

Formula:

```
provider_request_duration = max(ceil(duration), provider_min)
```

**Use ceil not round** — one frame short is unacceptable. Phase 08 takes the generated video and ffmpeg trims to precise `post_processing.trim_to`.

> lipsync exception: `dlai2v_pro` request doesn't write `duration`; output duration determined by `audio_url`; `trim_to` only controls Phase 08 assembly clip.

> **Material segments that fallback to AI generation** (`source_priority` array all failed → switch to ai_video using `dlim2v` / `dli2v3` / seedance simple tier): round up duration per this table + Phase 08 trims back to precise seconds. See `docs/storyboard_methodology.md` "AI Fallback Duration Quick Reference".

### Step 7.4 — Assemble Request Payload (Per Segment)

Each segment payload has `segment_number` as top-level primary id, branching by category:

**Universal Audio Design Discipline (Mandatory · Affects All Categories Except Lipsync)**

This skill's voiceover replacement follows the **Phase 09 unified overlay** path: Phase 08 Step 8.4 takes raw and generates precisely trimmed, `-an` audio-stripped, standardized-spec `assembly_url`; Phase 09 only concats `assembly_url` and overlays the full `voiceover_url` as the sole audio track at the end. Therefore:

- **lipsync segments** request must include `audio_url` (lipsync sub-skill driving voice input; sub-skill output video carrying driving voice on audio track is a side effect, not a feature)
- **ai_video / material segments** request **does not include `audio_url`**; `post_processing` **does not include `audio_replace` field**
- Any category's `assembly_url` must be audio-free; to inspect original lipsync driving audio or model-generated audio, view `raw_url`

`post_processing` field only retains `trim_to` (Phase 08 generates `assembly_url` with precise decimal trim target); audio dimension completely removed.

---

**lipsync** (uses `dl lipsync`, service fixed `dlai2v_pro`):

```json
{
  "segment_number": 1,
  "category": "lipsync",
  "service": "dlai2v_pro",
  "request": {
    "image_url": "<first_frame_url from 05_keyframes.json for this segment>",
    "audio_url": "<audio_url from 06_audio_slices.json for this segment · CDN URL>",
    "prompt": "<prompt written in Step 7.1>",
    "aspect_ratio": "16:9",
    "out_path": "artifacts/generated/seg_001.mp4"
  },
  "post_processing": {
    "trim_to": 4.23
  }
}
```

> `aspect_ratio` verbatim equals `01_production_config.json.aspect_ratio`. Lipsync segment aspect is primarily determined by keyframe (Phase 05 already locked `--aspect-ratio`); including it here is redundant but explicit: Phase 08 can sanity check / also pass as `dl lipsync`'s `--aspect-ratio` (depending on whether sub-skill supports that flag). **Do not pass `duration`**: `audio_url` determines lipsync duration; `post_processing.trim_to` is only for Phase 08 `assembly_url` generation.

**ai_video** (uses `dl generate-video`, service ∈ seedance / kling / `dlim2v` / `dli2v3` / ...):

```json
{
  "segment_number": 3,
  "category": "ai_video",
  "service": "seedance-2-0",
  "request": {
    "prompt": "<prompt written in Step 7.1 + visual_style appended>",
    "duration": 6,
    "aspect_ratio": "16:9",
    "image_refs": ["<ref_images url array from 05_keyframes.json for this segment>"],
    "asset_ids": ["<asset_id array from 06_audio_slices.json asset_registrations for this segment>"],
    "out_path": "artifacts/generated/seg_003.mp4"
  },
  "post_processing": {
    "trim_to": 5.04
  }
}
```

> `aspect_ratio` verbatim equals `01_production_config.json.aspect_ratio`. Phase 08 firing `dl generate-video` **must** include `--aspect-ratio="<aspect_ratio>"` — most video gen services default to 16:9; not explicitly passing may produce wrong-aspect video.
>
> **`post_processing` only has `trim_to`** — provider output audio track (often silent / weird) is stripped when Phase 08 generates `assembly_url`; this phase does no audio replacement.

**material** (branched by `output_form` + optional `visual_beats[]`):

```jsonc
// Simple case: one asset covers entire segment (90% of material segments)
{
  "segment_number": 2,
  "category": "material",
  "output_form": "video_clip",
  "request": {
    "search_query": "Hormuz Strait satellite aerial footage",
    "source_priority": [
      "dl stock search --type=video --query='Hormuz Strait'",
      "dl search 'Hormuz Strait aerial CC0' + dl fetch",
      "media-download (Vimeo / Mazwai)"
    ],
    "selected_source_url": "<filled by agent after search>",
    "source_seek": 5.0,
    "source_duration": 8.5,
    "aspect_ratio": "16:9",
    "out_path": "artifacts/generated/seg_002.mp4"
  },
  "post_processing": {
    "trim_to": 8.5
  }
}

// Complex case: one segment with multiple visual transitions (≤10% of material segments)
// Voiceover one sentence: "Strait of Hormuz 30% global maritime oil → tankers passing → mainly to China / India / Japan"
{
  "segment_number": 5,
  "category": "material",
  "duration": 12.0,
  "search_query": "Strait of Hormuz + tankers + Asian oil destinations (segment-level summary query)",
  "source_priority": [
    "dl stock search for visual assets (mixed image / video)",
    "dl search + dl fetch (Wikimedia/NASA)",
    "dl-browser (fallback)"
  ],
  "visual_beats": [
    {
      "duration": 4.0,
      "output_form": "still_image",
      "search_query": "Hormuz Strait satellite aerial",
      "selected_source_url": "<...>",
      "ken_burns_effect": "zoom_in"
    },
    {
      "duration": 5.0,
      "output_form": "video_clip",
      "search_query": "oil tanker passing strait slow motion",
      "selected_source_url": "<...>",
      "source_seek": 3.0,
      "source_duration": 5.0
    },
    {
      "duration": 3.0,
      "output_form": "still_image",
      "search_query": "Asia oil import map China India Japan",
      "selected_source_url": "<...>",
      "ken_burns_effect": "pan_left"
    }
  ],
  "request": {
    "aspect_ratio": "16:9",
    "out_path": "artifacts/generated/seg_005.mp4"
  },
  "post_processing": {
    "trim_to": 12.0
  }
}

// rendered_animation: hyperframes data animation (does not support visual_beats; one composition per segment)
{
  "segment_number": 12,
  "category": "material",
  "output_form": "rendered_animation",
  "request": {
    "composition_html_path": "artifacts/compositions/seg_012.html",
    "duration_in_frames": 90,
    "fps": 30,
    "width": 1920,
    "height": 1080,
    "input_props": {
      "title": "Global Energy 1990-2024",
      "data_points": [{"year": 1990, "value": 8.7}, {"year": 2024, "value": 14.1}],
      "highlight_year": 2010
    },
    "source_priority": ["hyperframes (local npx) → hyperframes (remote dl)"],
    "out_path": "artifacts/generated/seg_012.mp4"
  },
  "post_processing": {
    "trim_to": 3.0
  }
}

// screenshot_citation: fair-use citation screenshot (does not support visual_beats; one screenshot per segment)
{
  "segment_number": 8,
  "category": "material",
  "output_form": "screenshot_citation",
  "request": {
    "source_url": "https://x.com/some_user/status/123",
    "source_priority": ["dl-browser"],
    "wait_selector": "article",
    "hide_selectors": ["[data-testid=login-prompt]", "#cookie-consent"],
    "crop_selector": null,
    "citation_text": "X @some_user · 2026-04-12",
    "ken_burns_effect": "zoom_in",
    "aspect_ratio": "16:9",
    "out_path": "artifacts/generated/seg_008.mp4"
  },
  "post_processing": {
    "trim_to": 2.5
  }
}
```

Each form's required fields per Step 7.2 table. **visual_beats array format**: each beat has `duration` + `output_form` + that form's required fields; `source_priority` / `aspect_ratio` shared at segment level; `rendered_animation` / `screenshot_citation` forms **do not support visual_beats** (one per segment).

> **`out_path` embodies Correlation Guardrail #2** — each segment has a fixed segment-number-named path; Phase 08 fires with `--out=<out_path>` and doesn't need reconciliation on return.

### Step 7.5 — Self-check (Mandatory)

**Universal**:

- [ ] Every segment has `segment_number` primary id + `out_path` is `artifacts/generated/seg_<NNN>.mp4` segment-number-named?
- [ ] `aspect_ratio` field verbatim equals `01_production_config.aspect_ratio`?
- [ ] `post_processing` only contains `trim_to` == `04_segments_plan.duration`, **no `audio_replace` / `audio_url`**?
- [ ] **Read `skills/video-generation/SKILL.md` before writing ai_video prompts** to confirm service menus / params / limits on the spot?

**lipsync segments**:

- [ ] `service` fixed as `"dlai2v_pro"`? `image_url` references the 05_keyframes self_approved first_frame? `audio_url` references 06_audio_slices CDN URL?
- [ ] Prompt uses unified template `A <concise identity anchor> speaks naturally/passionately ... no subtitles` (brief identity anchor, explicitly speaking to camera / audio lip sync, includes natural head-shoulder / gesture / breathing movements, `<background description>` ≤ 1 sentence, ends with `no subtitles`, does not append `visual_style`, request does not pass `duration`)?

**ai_video segments**:

- [ ] `service` comes from video-generation sub-skill's real menu (**not** `dlai2v_pro`)? Real-person segments `asset_ids[]` is non-empty? `duration` ≥ provider_min and integer?
- [ ] Prompt ends with verbatim `01_production_config.visual_style`?

**material segments**:

- [ ] `source_priority` array ≥1 entry + `output_form` required fields complete (`screenshot_citation` must have `citation_text`, `video_clip` must have `source_seek + source_duration`)?
- [ ] If has `visual_beats[]`: `Σ duration ≈ segment.duration ±0.05s`, each beat has its own `output_form` + required fields, `rendered_animation` / `screenshot_citation` don't use visual_beats?
- [ ] Prompt ends with verbatim `01_production_config.visual_style`?

Any failure → fix the corresponding segment.

### Step 7.6 — Write + Self-Check (Mandatory, Before Entering Phase 08)

#### Step 7.6a — Write Artifact Locally + Push to Frontend

**Local** `Write artifacts/07_segments_pipeline.json`:

```json
{
  "quality_tier": "normal",
  "subagent_shards": [],
  "segments": [ /* N segment payloads per Step 7.4 + each with initialized execution fields */ ]
}
```

Each segment contains **request fields (Phase 07 writes) + execution fields (Phase 07 initializes null/pending, Phase 08 patches)**:

```jsonc
{
  "segment_number": 1,
  "category": "lipsync",
  "service": "dlai2v_pro",
  "request": { /* lipsync params */ },
  "post_processing": { /* only trim_to */ },

  // execution fields (Phase 07 initializes, Phase 08 patches)
  // Note: per-segment status here is an execution machine field (Phase 08 uses); separate from dl header status
  "status": "pending",          // → raw_ready → raw_approved → done / failed
  "raw_url": null,              // CDN URL returned by dl lipsync / dl generate-video (not downloaded, not re-uploaded); material segments: ffmpeg local output + dl asset upload one-shot URL
  "assembly_url": null,         // Generated after Phase 08 finalize: precisely trimmed, -an, standardized resolution/fps/SAR/pix_fmt concatenation input
  "online_url": null,           // Compatibility alias; after Phase 08 finalize == assembly_url. Phase 09 doesn't read raw_url
  "actual_duration": null,      // ffprobe measured duration
  "quality_degraded": false,
  "notes": null
}
```

**Push to frontend** (intermediate state · verify):

```bash
dl artifact write --slot=segments_pipeline --content-type=application/json --content-file=artifacts/07_segments_pipeline.json
dl artifact finalize --slot=segments_pipeline --mode=verify
```

> **Still verify when entering Phase 08** (artifact lifecycle spans 07/08 continuously · Phase 08 incremental patches execution fields each time with verify · Step 8.5.2 final self-check uses `verify_and_promote`).

#### Step 7.6b — Self-Check the Request Bodies

**Video generation is expensive and slow — this is the last self-check before spending money.** The agent catching prompt errors / param errors here and going back to Step 7.1-7.3 to fix is orders of magnitude cheaper than discovering them after Phase 08 runs, so scrutinize every payload.

```
Written to artifacts/07_segments_pipeline.json. N segments complete request bodies, summary per segment ↓

Segment 1 (lipsync, dlai2v_pro, planned 4.23s / request 5s):
  image: [first_frame_url]   ← Phase 05 self-checked
  audio: [audio_slice_url]   ← lipsync driving voice (only lipsync segments have audio_url)
  prompt: <natural_host_motion + background_motion summary>
  trim_to: 4.23

Segment 3 (ai_video, seedance-2-0, planned 5.04s / request 6s):
  refs: [image1_url], asset_ids: [asset_xxx]
  prompt: <timestamp storyboard prompt summary>
  trim_to: 5.04

Segment 5 (material, screenshot_citation, planned 3.5s):
  source_url: <url>
  citation_text: "X @username · 2026-04-12"
  ken_burns_effect: zoom_in
  trim_to: 3.5

... total N segments

Self-check before firing Phase 08:
- Every prompt is correct for its category / service (lipsync template vs seedance timestamp vs non-seedance 7-element) and serves the segment's intent?
- aspect_ratio / duration / refs / asset_ids / source params each correct (re-check against the Step 7.5 checklist)?
- No segment would obviously waste a generation (wrong keyframe, wrong source, wrong trim_to)?
```

If the self-check surfaces a problem:
- A segment's prompt is wrong → go back to Step 7.1 to rewrite that segment's payload, re-`Write`, re-check (diff only the changed segment)
- A segment's keyframe is wrong (rare, since Phase 05 already self-checked it) → go back to Phase 05 to regenerate that segment
- Adjacency / cut is wrong → go back to Phase 04 to re-cut (undoes 05/06/07, redo)

**Do not read `phases/08-video-generation/PHASE.md` before the self-check passes.**

## Output Artifact: `artifacts/07_segments_pipeline.json`

The entire artifact is the Phase 07 + Phase 08 shared single live document. Each segment payload format per Step 7.4's three category examples. Top-level structure:

```json
{
  "quality_tier": "normal",
  "subagent_shards": [],
  "segments": [ /* N segment payloads per Step 7.4 */ ]
}
```

**Field descriptions**:

- `slot`: always `"segments_pipeline"`
- `quality_tier`: `"normal"` / `"degraded"` (patched when any Phase 08 segment degrades)
- `subagent_shards`: Phase 08 subagent shard filenames (audit trail)
- `segments[]`: One entry per segment, ascending by `segment_number`. Each contains **request fields (this phase writes) + execution fields (this phase initializes null/pending, Phase 08 patches)**
  - **Fields Phase 07 writes**:
    - `segment_number`: **Primary id**; Phase 08 fire / post-process / shard merge all use this for reconciliation
    - `category` / `service` / `output_form`: Routes Phase 08 to correct Line A/B/C
    - **`source_priority` (material only)**: Free-form array, agent freely combines tool chains
    - `request`: Sub-object, params directly consumed by sub-skill CLI (includes `aspect_ratio`)
    - `post_processing`: Sub-object, metadata needed for Phase 08 post-processing
      - `trim_to`: Precise seconds (Phase 08's trim target when generating `assembly_url`)
      - **No `audio_replace` / `audio_url` fields** (Phase 09 uniformly overlays voiceover; segment-level audio already stripped at `assembly_url` stage)
      - `ken_burns_effect`: Only needed for material still image / screenshot paths
  - **Fields Phase 07 initializes / Phase 08 patches (execution)**:
    - `status`: `"pending"` (initial) → `"raw_ready"` (subagent finished raw, awaiting the agent's raw self-check) → `"done"` (raw self-check passed + finalize complete) / `"failed"` (fallback exhausted / agent_skipped)
    - **`raw_url`**: Sub-skill's original CDN URL (**agent does not download or re-upload**)
    - **`assembly_url`**: CDN URL after Phase 08 finalize; precisely trimmed, silent, standardized-spec; Phase 09's sole concatenation input
    - **`online_url`**: Compatibility alias; in new outputs equals `assembly_url`
    - `actual_duration`: ffprobe measured duration (must match `post_processing.trim_to` ±0.05s to pass)
    - `quality_degraded`: bool; set to `true` when any fallback triggers / category downgrade / the agent accepts a suboptimal version
    - `notes`: Fallback / degraded / agent_skipped reason audit

## Next Phase Entry

After the self-check passes, read:

    phases/08-video-generation/PHASE.md

Enter next phase.
