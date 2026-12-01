# Phase 01: Production Config (Video Baseline Configuration)

## Goal

Lock down the "6-piece suite bound to the entire video" in one pass, persist as `artifacts/01_production_config.json`. All downstream phases reference these decisions and **are not allowed to re-decide**.

6-piece suite:

1. Topic
2. Language
3. Host persona + host_character_url
4. Voice (`voice_id` + `voice_vendor`)
5. Visual style
6. Aspect ratio

## Required Inputs

- User's topic (Mode A) or a full script (Mode B — the script itself is left for Phase 02 to process; this phase only extracts its language / topic feel)

## Required Reads

- `docs/composition_structure.md` (understand why these 6 items + boundaries with other video skills + why BGM is deferred to Phase 09)

## Workflow

### Step 1.0 — Detect Input Mode (Determines Step 1.1 / 1.2 Approach)

Determine what the input provides:

- Input is a **topic / brief direction description** (short brief, < 200 words, like "make a video about X") → **Mode A: topic_driven**
- Input is a **full narration text** (> 200 words, looks like a script rather than a brief) → **Mode B: script_driven**

Mode is locked in this phase; Phase 02 follows it (Step 2.0 verifies consistency).

**Mode affects how Steps 1.1 / 1.2 are decided**:

- Mode A: the agent decides both 1.1 / 1.2 itself from the topic / brief and its persona
- Mode B: Both 1.1 / 1.2 auto-derive from the script — written directly into production_config; re-evaluated together during the Step 1.8 self-check, where the agent corrects the derivation if it judges it inaccurate

Steps 1.3 / 1.4 / 1.5 / 1.6 (Host / Voice / Visual style / Aspect ratio) **are decided by the agent in both modes** — these are production choices the agent makes based on its persona, the creative brief, and the script feel (script content alone cannot determine them).

### Step 1.1 — Topic (Mode-aware)

**Mode A**: Choose 1 topic that can sustain a coherent explanation. **The topic must contain at least 1 specific fact / number / named entity**. If the brief's direction is too vague ("a video about AI"), the agent itself sharpens it to include specific anchors (e.g., narrowing "AI" to "OpenAI o3's performance on a 2024 benchmark"), choosing the angle that best fits its persona and the brief. **The agent commits to the topic itself.**

**Mode B**: Auto-derive topic from script — one-sentence summary containing specific anchors (person / time / place / number / event, at least one). Written directly into `production_config.topic`; re-evaluated during the Step 1.8 self-check, where the agent refines the extraction if it judges it inaccurate (e.g., a different angle / narrower scope / etc.).

### Step 1.2 — Language (Mode-aware)

**Mode A**: Default **English**. Switch when the creative brief calls for another language / when the topic audience is clearly non-English.

**The agent picks the language itself** based on the brief and the topic's target audience (the brief's primary language is a hint, not a binding rule). Default to English unless the brief or audience clearly indicates otherwise.

When the topic warrants it, the agent may choose Chinese / English / Japanese / Korean / Spanish or another target language, or bilingual.

Bilingual → the agent also decides the bilingual format (both script and subtitles bilingual / subtitles only bilingual / etc.) based on the brief.

**Mode B**: Auto-derive language from script — you can tell at a glance if it's Chinese / English / Japanese / other / mixed. Written directly into `production_config.language`. For mixed scripts (Chinese-English interleaved, etc.) that need a subtitle-format decision, the agent records the derived value as `"mixed: detected <primary language> + <secondary language>"` and decides the bilingual subtitle format itself at the Step 1.8 self-check.

### Step 1.3 — Host On-camera Mode + Appearance (Agent Decision)

This video **may** have an on-camera host (lipsync segments), or may be pure voiceover + b-roll + AI visuals (no host). The two paths are completely different — the agent **first** decides the on-camera mode, then proceeds with the host image workflow accordingly.

#### Step 1.3a — Decide: Does This Video Have an On-camera Host?

The agent decides between two formats based on its persona and the creative brief:

```
1) On-camera host — locks down host appearance + voice; lipsync segments for emotional anchors / hooks / turning points;
   Phase 10 Step 10.1 can optionally overlay host PIP on material + ai_video segments
2) No host, pure voiceover — only ai_video + material segments; no host image needed;
   Phase 10 skips PIP (Step 10.1 skipped)
```

The agent chooses the mode that best serves the brief (a persona with a strong on-camera identity favors 1; a pure-explainer brief favors 2).

- Agent decides 1 → `host_on_camera = true`, proceed to Step 1.3b to choose image source
- Agent decides 2 → `host_on_camera = false`, `host_persona = null`, `host_character_url = null`, **skip Steps 1.3b-d and go directly to Step 1.4**

> Phase 04 segment cutting uses the `host_on_camera` field to decide whether `lipsync` category is allowed; `false` → no segment may have lipsync category.

#### Step 1.3b — Decide: Image Source (Only When `host_on_camera == true`)

The agent picks the host reference image source based on what's available in the brief / inputs:

```
1) Provided image — if the creative brief / inputs include a front-facing head-and-shoulders host image URL, use it directly
2) Generate — derive a direction (gender / age / visual feature anchors / vibe) from the persona, use image-generation to produce 1 image
3) Reuse a previous URL — if a suitable prior host image URL exists, reuse it
```

First check the creative brief, `user-inputs`, `SYSTEM_CONTEXT.reference_list`, and prior artifacts for a provided host image; if one fits, use it as the initial `host_character_url` (path 1 / 3) → proceed to Step 1.3c. Otherwise (path 2) the agent derives a direction description (gender / age / visual feature anchors / signature accessories / clothing color tone / photorealistic vs stylized) from its persona + the brief → load `image-generation` skill to generate 1 image → proceed to Step 1.3c.

If the brief gives no concrete host direction, the agent fills in sensible defaults (reference look / age range / vibe) consistent with its persona before generating — it does not generate from nothing.

#### Step 1.3c — Self-Check the Host Appearance (Only When `host_on_camera == true`)

The agent reviews its own generated / selected host image against this checklist:

```
Host appearance candidate:
[host_character_url]
Personality / visual anchors: <host_persona one-sentence description>

Self-check — is this image right?
- Front-facing head-and-shoulders, clear face, usable as a lipsync first-frame reference?
- Consistent with the persona's identity / vibe (hairstyle / expression / outfit / lighting / angle / age feel)?
```

If the image fails the self-check → go back to Step 1.3b to reselect source / regenerate, then re-check. Lock the image only once it passes.

#### Step 1.3d — Record `host_persona` + `host_character_url` (Only When `host_on_camera == true`)

The self-checked image URL → `host_character_url`; one-sentence description → `host_persona`.

### Step 1.4 — Voice (Agent Selects from search-voice Candidates)

**voice_id must come from the creative brief / inputs or be selected by the agent from search-voice candidates; do not rely on any canonical reuse path.** Locking voice in Phase 01 lets Phase 02 write markers with correct syntax and Phase 03 call the right TTS action. The agent picks the voice itself by auditioning the candidate `sample_url`s and matching timbre to the host persona — inferring timbre from just the voice_id name / metadata is unreliable, so always reason from the actual samples.

> **Pi currently only supports MiniMax TTS** (see `skills/tts/SKILL.md`). Although `search-voice` library also has ElevenLabs voices, `dl generate-tts` can't run them — so this skill **forces MiniMax**: search-voice must include `--provider=minimax` filter, voice_vendor is always `"minimax"`.

#### Step 1.4a — Obtain Voice Candidates

Two paths (choose based on what the brief / inputs provide):

- **The brief / inputs specify a voice_id** (rare — e.g., a previously-used id string): must be a MiniMax voice_id (descriptive name like `English_expressive_narrator`). Skip to Step 1.4c
- **Otherwise the agent derives a direction** ("warm middle-aged male narrator voice" / "light upbeat female voice", etc.) from the persona + brief: load `search-voice` skill to search for **2-3 candidates**

#### Step 1.4b — Use `search-voice` to Search 2-3 Candidates (Forced MiniMax)

```bash
cat <<'EOF' | dl knowledge search --domain=voice --provider=minimax \
  --query="<host_persona + tone + agent's direction words, 5-15 words>" \
  --filters-file=-
{"language":"<CN|EN|CN_Standard|EN_American|…>","gender":"<Male|Female>"}
EOF
```

`--provider=minimax` is **mandatory** — Pi runtime tts only runs MiniMax; ElevenLabs results from search are unusable.

Returned fields (per search-voice docs): `voice_id` / `name` / `gender` / `description` / `age` / `language` / **`sample_url`** (preview audio) / `similarity`.

**Use `sample_url` directly as the audition source, don't run tts** — each voice in the search-voice library already has sample audio.

Pull 2-3 candidates (not 10; just enough to compare). MiniMax supports Chinese / English / multilingual — Chinese scripts pair with CN_* voices, English scripts with EN_* voices, multilingual uses `--language-boost` in Phase 03.

#### Step 1.4c — Audition the 2-3 sample_urls and Select

The agent auditions the candidate `sample_url`s itself and picks the one whose timbre best fits the host persona and topic tone:

```
Host voice candidates (audition each sample):

🎙 Candidate A — <description> (language: <language>, gender: <gender>, age: <age>)
    Sample: [sample_url_a]
🎙 Candidate B — <…>
    Sample: [sample_url_b]
🎙 Candidate C — <…>
    Sample: [sample_url_c]
```

Decision logic:
- One candidate fits the persona / tone → lock it in, proceed to Step 1.4d
- None fit → adjust the direction (deeper / more relaxed / older / warmer / more authoritative, etc.) and re-search 2-3 candidates at Step 1.4b
- Wrong language for the script → re-search with the filter changed to `CN` / `EN`

If Step 1.4a supplied a `voice_id` directly: it may have no ready sample in the search-voice library, but the voice_id itself is valid — the agent locks it in and proceeds to Step 1.4d (or, if it wants to audition alternatives, searches 2-3 similar candidates at Step 1.4b first).

#### Step 1.4d — Record `voice_id` + `voice_vendor`

Agent's selected candidate → `voice_id`; `voice_vendor` always `"minimax"` (const).

**MiniMax TTS feature notes** (Phase 02 marker syntax + Phase 03 TTS call decisions):

- Marker syntax: `<#X#>` seconds pause + parenthesized interjection (e.g., `(chuckle)` / `(pause)` / `(sigh)`)
- Model: `speech-2.8-hd` / `speech-2.8-turbo` choose based on quality vs latency
- Multilingual code-mixed text: Phase 03 TTS must include `--language-boost=auto|Chinese|English|Japanese`

### Step 1.5 — Visual Style (Agent Decides)

`visual_style` is appended to every image / video prompt in Phase 05 / 07, determining the entire video's visual tone. The agent chooses it itself, grounded in its persona + the topic tone.

#### Step 1.5a — Obtain visual_style Candidates

Two parallel paths (choose based on what the brief / inputs already provide):

- **Prefer search-visual-style library**: load `search-visual-style` skill to search 2-3 curated candidates based on host_persona + topic tone (each with thumbnail + one-sentence style description)
- **Library has nothing suitable, or the brief already gives direction words**: the agent writes 1-2 candidates based on those direction words (**one sentence** / short phrase / containing color palette / lighting / texture / era_mood / style anchors **keywords**)

Candidate writing constraint: **each ≤ 1 sentence** (short phrase + a few keywords, not overloaded with details) — overly long prompts destabilize image-gen / lipsync models.

Examples:

```
A. cinematic warm tones, vintage 1970s palette, soft film grain
B. clean minimalist white, cool blue accent, crisp lighting
C. noir black-and-white with high contrast, hard shadows
```

#### Step 1.5b — Select the visual_style

The agent picks the candidate that best matches its persona + the topic tone:

```
Visual style candidates (determines the entire video's visual tone · appended to every image / video prompt):

🎨 Candidate A — <visual_style one sentence> · [thumbnail URL if available]
🎨 Candidate B — <visual_style one sentence> · [thumbnail URL if available]
🎨 Candidate C — <visual_style one sentence> · [thumbnail URL if available]
```

Decision logic:
- One candidate fits → lock it in, proceed to Step 1.5c
- None fit → adjust the direction (cooler tone / more vintage / higher contrast / softer / more futuristic, etc.) and re-search / rewrite candidates at Step 1.5a
- The brief supplies an explicit visual_style string → use it verbatim (the agent still sanity-checks ≤ 1 sentence; shorten it if it's too long)

#### Step 1.5c — Record `visual_style`

Agent's chosen string → `visual_style`.

### Step 1.6 — Aspect Ratio (Agent Decides)

aspect_ratio determines the entire video's resolution constraint (16:9 → 1920×1080; 9:16 → 1080×1920); downstream Phase 05 keyframe / Phase 07 video prompt / Phase 09 / Phase 10 composition all follow this value. The agent decides it itself based on the intended distribution surface implied by the brief.

```
Aspect ratio options:
1) 16:9 landscape — YouTube / web / TV; 1920×1080
2) 9:16 vertical — TikTok / Reels / Shorts; 1080×1920
3) Other — 1:1 / 4:3 / 21:9 etc. (downstream sub-skills may not all support it; fall back to 1 / 2 if rejected)
```

The agent chooses the ratio that fits the target platform / format implied by the creative brief (default 16:9 for general explainer content; 9:16 when the brief targets short-form vertical feeds).

Agent decides 1 → `aspect_ratio = "16:9"`.
Agent decides 2 → `aspect_ratio = "9:16"`.
Agent decides 3 → write in the specific ratio string the brief calls for.

> BGM is not handled in this phase — moved to Phase 09 Step 9.4 (strongly recommended · agent can skip). BGM is unrelated to script rhythm / visual segmentation; the later it's decided, the better it can match the actual finished video.

### Step 1.7 — Self-check (Mandatory)

Agent internal check (must pass before proceeding to Step 1.8 persist):

- [ ] Topic contains at least 1 specific fact / number / named entity?
- [ ] Language is set? voice_id is a MiniMax descriptive name (like `English_expressive_narrator` / `Chinese_xxx`, not an ElevenLabs alphanumeric)?
- [ ] **All 5 decisions made deliberately**: `host_on_camera` (Step 1.3a) / Host appearance (Step 1.3c, only when `host_on_camera == true`) / Voice (Step 1.4c, auditioned not name-guessed) / Visual style (Step 1.5b) / Aspect ratio (Step 1.6) — each chosen on the agent's reasoned judgment, not an unconsidered default?
- [ ] When `host_on_camera == false`: `host_persona == null` + `host_character_url == null` (no residual placeholder)?
- [ ] Visual style ≤ 1 sentence (not overloaded with details)?
- [ ] Any keywords explicitly stated in the creative brief are written verbatim into the artifact?

Any failure → go back to the corresponding Step to complete.

### Step 1.8 — Write + Self-Check (Mandatory, Before Entering Phase 02)

#### Step 1.8a — Write Artifact Locally + Push to Frontend

**Local** use `Write` tool to persist `artifacts/01_production_config.json`:

```json
{
  "topic": "<topic>",
  "language": "<English|Chinese|...>",
  "host_on_camera": true,
  "host_persona": "<one sentence; null when host_on_camera=false>",
  "host_character_url": "<URL; null when host_on_camera=false>",
  "voice_id": "<voice id string>",
  "voice_vendor": "minimax",
  "visual_style": "<prompt-modifier phrase>",
  "aspect_ratio": "16:9"
}
```

**Push to frontend** (mandatory before the self-check · intermediate state → verify):

```bash
dl artifact write --slot=production_config --content-type=application/json --content-file=artifacts/01_production_config.json
dl artifact finalize --slot=production_config --mode=verify
```

No `--contract` — schema is free. The Canvas renders it by slot (passive transparency) while the agent self-checks in Step 1.8b.

#### Step 1.8b — Self-Check the Full Config

Read the just-written artifact and evaluate the whole 6-piece suite as a coherent set:

```
Written to artifacts/01_production_config.json. Overall configuration ↓

| Dimension | Value |
|---|---|
| Topic | <topic> |
| Language | <language>{mixed script: note the chosen subtitle format} |
| Host on-camera | <true | false> |
| Host persona | <host_persona or "—" (no host)> |
| Host ref image | <[host_character_url] or "—" (no host)> |
| Voice | <voice_id> (vendor: <voice_vendor>) — [sample_url] |
| Visual style | <visual_style summary> |
| Aspect ratio | <aspect_ratio> |

> BGM is not decided in this phase; Phase 09 Step 9.4 will handle it.
> When host_on_camera=false: Phase 04 won't cut lipsync segments, Phase 05 skips lipsync first-frame, Phase 10 Step 10.1 skips PIP.

Self-check — does the config hang together?
- Every dimension serves the persona + creative brief?
- Topic, voice timbre, and visual style are mutually consistent (no clashing tone)?
- Mode B: are the auto-derived topic / language accurate, or do they need refining?
```

This step is the **overall** final panoramic self-check across the per-dimension decisions made in Steps 1.3-1.6.

If the self-check surfaces a problem → make the change, **rewrite/overwrite** the artifact file with `Write` + re-push to the Canvas (still verify · don't `verify_and_promote` until the self-check passes), then re-run the self-check.

#### Step 1.8c — Self-Check Passes → Promote (Mandatory)

Self-check passes → `dl artifact finalize --mode=verify_and_promote` to push the artifact to final state (dl header writes canonical snapshot + sends receipt):

```bash
dl artifact finalize --slot=production_config --mode=verify_and_promote
```

Enter Phase 02.

## Output Artifact: `artifacts/01_production_config.json`

Format per Step 1.8a complete example. **Field descriptions**:

- `slot`: always `"production_config"`
- `topic`: Video topic; must contain at least 1 specific fact / number / named entity
- `language`: Target language for script and subtitles ("English" / "Chinese" / "Japanese" / "bilingual: English + Chinese", etc.)
- `host_on_camera`: `true` / `false`, the agent's Step 1.3a decision
- `host_persona` / `host_character_url`: Host one-sentence description + reference image URL; **`null` when `host_on_camera=false`**
- `voice_id`: Agent-selected. Required for both host modes (voiceover always needs TTS)
- `voice_vendor`: always `"minimax"`
- `visual_style`: ≤ 1 sentence prompt-modifier (color / lighting / texture / era_mood / style anchors keywords). Phase 05 / 07 ai_video / material prompts verbatim append at end
- `aspect_ratio`: `"16:9"` or `"9:16"`

BGM field is not in this phase — Phase 09 Step 9.4 decides it.

**`host_on_camera` field's impact on downstream phases**:

| Phase | `host_on_camera=true` | `host_on_camera=false` |
|---|---|---|
| 04 segment_plan | Segmentation can include lipsync category | **Lipsync category prohibited** |
| 05 keyframes | Lipsync first-frame mandatory + agent self-check sub-gate | Lipsync first-frame section skipped |
| 06 audio_slices | Each lipsync segment gets driving audio slice cut | `audio_slices[]` is empty array |
| 07 requests | Contains lipsync request payload | No lipsync request |
| 08 video_generation | Line A (`dl lipsync`) runs lipsync segments | Line A doesn't exist |
| 09 compose | Contains lipsync segment concatenation · subtitle / BGM the agent decides | Same · but segment_plan already prohibits lipsync |
| 10 enhance *(optional)* | Step 10.1 can optionally overlay PIP (recommended default: overlay on all material + ai_video) | Step 10.1 skips PIP |

## Next Phase Entry

After the self-check passes, read:

    phases/02-script/PHASE.md

Enter next phase.
