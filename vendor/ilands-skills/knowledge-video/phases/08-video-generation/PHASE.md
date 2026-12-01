# Phase 08: Video Generation (Raw Generation → Review All Raw → assembly_url)

## Goal

Read `artifacts/07_segments_pipeline.json` and run through **5 Stages**:

1. **Setup** (read + dispatch subagents; don't write an empty skeleton)
2. **Raw Generation**: Subagent generates raw video → **gets sub-skill's original CDN URL (no download, no re-upload)** → patches same artifact's `raw_url` field
3. **Raw Self-Check Loop**: The agent self-checks **all** segments' raw videos; for each it decides OK / redo / change prompt / downgrade / remove using its own creative judgment; changed segments get re-generated then re-checked; **all segments must have status ∈ {raw_approved, failed} before entering Step 8.4** (`raw_approved` = the agent's raw self-check passed for that segment); the agent keeps in mind that this is only the raw stage — Step 8.4 will generate silent assembly clips and Phase 09 will concat + overlay the full voiceover
4. **Finalize All**: For all `raw_approved` segments, generate `assembly_url`: precisely trim to `post_processing.trim_to`, `-an` strip audio, standardize resolution / fps / SAR / pix_fmt, then patch `status: done` + `assembly_url` + `online_url = assembly_url`
5. **Final Review**: self-check + final overall self-gate

**Key**: Phase 08 **does not write a separate artifact** — it **in-place patches** execution fields on `07_segments_pipeline.json` (status / raw_url / assembly_url / online_url / actual_duration / quality_degraded / notes / subagent_shards). `raw_url` is the agent's self-check source for raw results (and is pushed to the Canvas for passive transparency); `assembly_url` is Phase 09's sole concatenation input.

## Required Inputs

- `artifacts/07_segments_pipeline.json` (**sole upstream consumption source + this phase's patch target** — Phase 07 already wrote request + post_processing + initialized execution fields)

## Required Reads

- `docs/storyboard_methodology.md` full text (three-route sub-skill chains + per-segment post-processing + fallback ladder)
- Load on the spot: `lipsync` / `video-generation` skill docs
- Material segments load by acquisition / output_form on the spot: `stock-media` / `external-research` / `media-download` / `location-exploration` / `hyperframes` / `hyperframes-cli` / `dl-browser` / `ffmpeg` docs

## Correlation Guardrails (Mandatory · Restating SKILL.md + This Phase Adaptation)

1. **Each segment's segment_number as primary id** (Phase 07 already guarantees) — subagent / post-processing code uses this for reconciliation
2. **Raw stage does not download videos** — `dl lipsync` / `dl generate-video` **does not pass `--out=local_path`**; gets stdout `.url` (CDN URL) → patches `raw_url`. Sub-skill already uploaded video to CDN; agent directly uses URL, **no download or re-upload**
   - **material segments**: ffmpeg runs locally in sandbox (zoompan / crop / burn citation, etc.), outputs then `dl asset upload` once to get `raw_url` (**no audio mux** — voiceover replacement happens in Phase 09 unified step)
   - **ai_video / lipsync segments**: after raw generation, only patch `raw_url`; after the raw self-check passes, Step 8.4 downloads / trims / `-an` / standardizes spec and uploads `assembly_url`
3. **subagent-per-N-segments**: each subagent handles 1-3 segments, internally `--wait` serial; main agent never sees N callbacks arriving simultaneously

## Artifact Incremental Update Model

`artifacts/07_segments_pipeline.json` is a **single live document**; Phase 07 writes + Phase 08 in-place patches on the same artifact. Each segment goes through a **5-state state machine**:

| status | Meaning | Trigger |
|---|---|---|
| `pending` | Not yet started | Phase 07 initialization |
| `raw_ready` | Raw video CDN URL obtained, awaiting the agent's raw self-check at Step 8.3 | Step 8.2 subagent finishes raw then patches |
| `raw_approved` | Agent's raw self-check passed for this segment, awaiting Step 8.4 to generate `assembly_url` | Step 8.3 self-check passes for that segment then patches |
| `done` | Step 8.4 complete, `assembly_url` / `online_url` finalized | Step 8.4 patches |
| `failed` | Fallback exhausted / the agent decided to abandon | Any point |

**Key invariants**:

- `raw_ready → raw_approved` transition triggered by the Step 8.3 raw self-check passing
- `raw_approved → done` transition happens uniformly in Step 8.4: generate silent assembly clip, upload then patch `assembly_url` / `online_url`
- Before entering Step 8.4, **all non-failed segments must be raw_approved** (no raw_ready remaining)
- Before entering Phase 09, **all non-failed segments must be done** (no raw_approved remaining — Phase 09 startup gatekeeper check enforces this)

Each segment has **two URL fields**:

- **`raw_url`**: Sub-skill's original output CDN URL — the agent's self-check source for raw visuals / lipsync driving audio / trace back
- **`assembly_url`**: CDN URL after Phase 08 finalize; precisely trimmed, silent, standardized-spec; Phase 09's sole concatenation input
- **`online_url`**: Compatibility alias; in new outputs equals `assembly_url`

After each patch, push to the Canvas with `dl artifact write` + `dl artifact finalize --mode=verify`:

```bash
dl artifact write --slot=segments_pipeline --content-type=application/json --content-file=artifacts/07_segments_pipeline.json
dl artifact finalize --slot=segments_pipeline --mode=verify
```

The Canvas renders by slot in real time — a passive progress dashboard the parent can watch. Agent-side sanity check:

```bash
cat artifacts/07_segments_pipeline.json | jq '.segments[] | {n: .segment_number, c: .category, s: .status, raw: .raw_url, online: .online_url}'
```

---

## Workflow (5 Stages)

### Step 8.1 — Setup (Read 07 + Dispatch Subagents · Don't Write Empty Skeleton)

Main agent reads `artifacts/07_segments_pipeline.json`; each segment has `status: "pending"` (Phase 07 already initialized, execution fields already in place).

**Directly dispatch subagents**: group by segment count + category complexity into ~ceil(N/3) subagents, each getting a "segments I'm responsible for" list.

> 网页截图片段（`screenshot_citation`）交给同一子任务串行执行，按 `dl-browser` skill 使用 `dl browser` 复用云会话；不要并发操作同一会话。

**Push initial artifact to frontend** (so user can see all-segments-pending state from the phase start):

```bash
dl artifact write --slot=segments_pipeline --content-type=application/json --content-file=artifacts/07_segments_pipeline.json
dl artifact finalize --slot=segments_pipeline --mode=verify
```

### Step 8.2 — Raw Generation (Subagent Fan-out · No Video Download)

**Pre-requisite hard rules** (subagents read corresponding sub-skill docs on startup):

1. **lipsync and ai_video are two independent dl commands** — Line A uses `dl lipsync`, Line B uses `dl generate-video`
2. **aspect_ratio explicitly passed to CLI** — `--aspect-ratio="<request.aspect_ratio>"`
3. **Mandatory sub-skill read**: subagent reads on startup per its assigned segments' categories:
   - Any lipsync segment → `Read skills/lipsync/SKILL.md`
   - Any ai_video segment → `Read skills/video-generation/SKILL.md`
   - Any material segment → read relevant sub-skills per output_form + source_priority
4. **Prohibit `understand_media` to verify lipsync / ai_video raw video** — whether raw is correct is decided by the agent's own self-check at Step 8.3. `understand_media` is **only** used in Line C's `screenshot_citation` form for verifying screenshot quality
5. **Raw Generation does not do assembly trim / audio mux** — Line A/B finish and first get CDN `raw_url`; material Line C only runs visual ffmpeg (zoompan / crop / burn citation, etc.), **no audio mux**. Precise trim, `-an`, spec standardization happen in Step 8.4 when generating `assembly_url`

Subagent processes segments one by one (**serial** `--wait`):

#### Step 8.2 · Line A (`category: "lipsync"` → `dl lipsync`)

```bash
RAW_URL=$(dl lipsync \
  --service=dlai2v_pro \
  --image-url="<segment.request.image_url>" \
  --audio-url="<segment.request.audio_url>" \
  --prompt="<segment.request.prompt>" \
  --aspect-ratio=<segment.request.aspect_ratio> \
  --wait | jq -r '.url')

# patch artifact[seg_N]:
#   status = "raw_ready"
#   raw_url = RAW_URL
```

**Do not pass `--out=local_path`**. **Do not pass `duration`**: `audio_url` determines lipsync duration; `post_processing.trim_to` is only for Step 8.4 `assembly_url` generation.

#### Step 8.2 · Line B (`category: "ai_video"` → `dl generate-video`)

```bash
RAW_URL=$(dl generate-video \
  --service=<segment.service> \
  --prompt="<segment.request.prompt>" \
  --duration=<segment.request.duration> \
  --aspect-ratio=<segment.request.aspect_ratio> \
  --image-refs="<segment.request.image_refs joined>" \
  --ark-asset-ids="<segment.request.asset_ids joined>" \
  --wait | jq -r '.url')

# patch artifact[seg_N]:
#   status = "raw_ready"
#   raw_url = RAW_URL
```

**Do not pass `--out=local_path`** — same as Line A; sub-skill already uploaded to CDN. Only gets `raw_url` here; precise trim / audio strip / spec standardization left to Step 8.4.

#### Step 8.2 · Line C (`category: "material"` → Routed by `output_form` + Optional `visual_beats[]` Concat)

Run corresponding pipeline per `output_form`, **ffmpeg runs visual processing locally in sandbox** (zoompan / crop / burn citation, etc.), **no audio mux** — output is silent mp4 → `dl asset upload` to CDN for URL.

**Core retry strategy (`still_image` / `video_clip` form mandatory)**:

- First check user-provided media URLs in `user-inputs`, `SYSTEM_CONTEXT.reference_list`, and prior artifacts. If a provided image / video / source URL fits the segment, process it directly as `selected_source_url`; only search stock / web when no suitable user asset exists.
- `source_priority[0]` is typically `dl stock search` after that user-asset check — **when not found, first retry 2-3 times within stock-media with different queries** (synonyms / near-synonyms / adding modifiers like cinematic / aerial / closeup / slow motion / vintage / etc.), rather than immediately jumping to `source_priority[1]`
- When searching for still/video b-roll, prefer matching `production_config.aspect_ratio` orientation: 16:9 add `landscape / horizontal / wide`, 9:16 add `vertical / portrait / mobile`; if stock results have width/height metadata, prefer orientation-matched assets. Semantically more accurate but mismatched orientation is still acceptable; subsequent assembly defaults to crop, user requests content preservation → use `aspect_handling: "pad"`
- Only after 2-3 query changes all return 0 hits, fallback to `source_priority[1+]`
- `dl-browser` is not a stock scraping tool (only serves `screenshot_citation` form)

##### `output_form: "still_image"` — Image + ken_burns (No Audio Mux)

```bash
# 1. Get asset (per source_priority order)
dl stock search --query="<request.search_query>" --type=image --limit=10
# Pick one → dl stock download → /tmp/seg_<NNN>_src.png

# 2. Aspect handling + zoompan (no audio mux · output is silent mp4)
ffmpeg -y -i /tmp/seg_<NNN>_src.png \
  -vf "scale=...,crop=1920:1080,zoompan=z='<effect formula>':d=<duration*fps>:s=1920x1080" \
  -t <segment.post_processing.trim_to> \
  -c:v libx264 -pix_fmt yuv420p -an \
  /tmp/seg_<NNN>.mp4

# 3. Upload CDN
RAW_URL=$(dl asset upload /tmp/seg_<NNN>.mp4 --kind=video | jq -r '.url')

# patch artifact[seg_N]:
#   status = "raw_ready"
#   raw_url = RAW_URL  (no audio · Phase 09 Step 9.1 overlays voiceover at end)
```

##### `output_form: "video_clip"` — Video + Crop / Trim (No Audio Mux)

```bash
# 1. Search video source
dl stock search --query="<request.search_query>" --type=video
# Pick one → dl stock download → /tmp/seg_<NNN>_src.mp4

# 2. source_seek + crop + scale (no audio mux · output is silent)
ffmpeg -y -ss <request.source_seek> -i /tmp/seg_<NNN>_src.mp4 \
  -t <request.source_duration> \
  -vf "crop=ih*16/9:ih,scale=1920:1080" \
  -c:v libx264 -pix_fmt yuv420p -an \
  /tmp/seg_<NNN>.mp4

# 3. Upload CDN → raw_url
RAW_URL=$(dl asset upload /tmp/seg_<NNN>.mp4 --kind=video | jq -r '.url')
```

##### `output_form: "rendered_animation"` — Hyperframes Self-render (Inherently No Audio)

```bash
# 1. Hyperframes render (local npx or remote dl · output inherently has no audio track)
cd /tmp/hf-seg-<NNN> && npx hyperframes render --output /tmp/seg_<NNN>.mp4 --fps <request.fps>
# or: cat <input_props> | dl hyperframes ... → download → mv to /tmp/seg_<NNN>.mp4

# 2. Upload CDN → raw_url (no audio mux step needed)
RAW_URL=$(dl asset upload /tmp/seg_<NNN>.mp4 --kind=video | jq -r '.url')
```

##### `output_form: "screenshot_citation"` — Fair-use Citation Screenshot (No Audio Mux)

```bash
# 1. 创建云会话，保存 request_id 和 session_ref
dl browser create --timeout-minutes 5
dl browser status --session <session_ref>
# 只有 status=active 才执行以下截图步骤；queued/creating 按回执间隔查询
dl browser open --session <session_ref> "<request.source_url>"
dl browser wait --session <session_ref> selector "<request.wait_selector>"
dl browser eval --session <session_ref> "Array.from(document.querySelectorAll('<hide_selectors>')).forEach(e => e.remove())"
dl browser screenshot --session <session_ref> /tmp/shot-<NNN>.png --full
# 用 understand_media 检查截图；等待检查完成，需重截时复用原会话
# 截图完成或无法继续时关闭；连续截图可在最后一张检查完成后关闭
dl browser close --session <session_ref>
dl browser status --session <session_ref>

# 2. Aspect + zoompan + burn citation (no audio mux · output is silent)
ffmpeg -y -i /tmp/shot-<NNN>.png \
  -vf "scale=...,crop=1920:1080,zoompan=...,drawtext=text='<request.citation_text>':..." \
  -t <segment.post_processing.trim_to> \
  -c:v libx264 -pix_fmt yuv420p -an \
  /tmp/seg_<NNN>.mp4

# 3. Upload CDN → raw_url
RAW_URL=$(dl asset upload /tmp/seg_<NNN>.mp4 --kind=video | jq -r '.url')
```

**Compliance constraints** (violation equals disciplinary breach): only screenshot public URLs (no login) / keep source attribution visible / must have `citation_text` / single video ≤25% duration share / don't crop avatars / don't crop timestamps. See `docs/storyboard_methodology.md` "`screenshot_citation` Compliance Hard Constraints" table.

##### `visual_beats[]` Concat (Material Only · Complex Case)

If segment has `visual_beats[]`, **iterate beats running corresponding pipelines** (each beat outputs to `/tmp/seg_<NNN>_beat_<i>.mp4` per its `output_form`, **no audio mux**) → **ffmpeg concat** into `/tmp/seg_<NNN>.mp4` (still silent) → upload CDN for raw_url.

```bash
# Each beat outputs to /tmp/seg_<NNN>_beat_<i>.mp4 after completion
# Concat into full segment
cat > /tmp/concat_seg_<NNN>.txt <<EOF
file '/tmp/seg_<NNN>_beat_1.mp4'
file '/tmp/seg_<NNN>_beat_2.mp4'
file '/tmp/seg_<NNN>_beat_3.mp4'
EOF
ffmpeg -y -f concat -safe 0 -i /tmp/concat_seg_<NNN>.txt -c copy /tmp/seg_<NNN>.mp4

# Upload CDN
RAW_URL=$(dl asset upload /tmp/seg_<NNN>.mp4 --kind=video | jq -r '.url')
```

**Fallback unit = visual_beat**: single beat search failure runs fallback within that beat's source_priority.

##### Line C Failure → AI Generation Fallback (Mandatory Inline · Select Per Duration Quick Reference Table)

`source_priority` array all failed → switch to AI generation fallback. **Must select service + adjust duration per this table**:

| service | Supported Duration | Integer? | Notes |
|---|---|---|---|
| `seedance-2-0-fast` | 4-15s | ✅ | **AI fallback preferred** |
| `kling-o3-ref2v` | See sub-skill | - | Alternative |
| `dlim2v` | **6s or 10s, pick one** | ✅ | planned ≤6→6 / 7-10→10 / >10 split segment |
| `dli2v3` | **≤ 8s** | ✅ | >8s split segment |

Material segment downgraded to AI gen → patch `category` → `"ai_video"`, change `service`, rerun Line B.

#### Step 8.2 Subagent Writes Shard + Push Artifact

Subagent writes a shard as audit trail after finishing its batch:

```json
// artifacts/generated/by_subagent_K.json
{
  "subagent_id": "K",
  "segments_handled": [1, 7, 12],
  "cli_used_per_segment": { "1": "dl lipsync", "7": "dl generate-video", "12": "dl stock + ffmpeg" }
}
```

Push shard filename into main artifact's `subagent_shards[]`. Then **patch main artifact and push to frontend** (so user can see raw_ready incremental progress):

```bash
dl artifact write --slot=segments_pipeline --content-type=application/json --content-file=artifacts/07_segments_pipeline.json
dl artifact finalize --slot=segments_pipeline --mode=verify
```

#### Fallback Ladder (Per-Segment · Raw Stage)

| Scenario | Handling |
|---|---|
| seedance-2-0 failure / content moderation | retry 1 time → modify prompt → downgrade to `seedance-2-0-fast` → downgrade to `kling-o3-ref2v` → change category to material → mark `quality_degraded: true` |
| kling failure | retry 1 time → modify prompt → downgrade to `dlim2v` / `dli2v3` (adjust duration per AI fallback duration quick reference table) → change category to material |
| Simple ai_video (grok / veo) failure | retry 1 time → switch to another simple tier (adjust duration per table) → change category to material |
| material not found (`source_priority` all failed) | 1) next tool combination in array → 2) change search query / provider → 3) switch `output_form` → 4) downgrade to generic stock (mark `quality_tier=degraded`) |
| lipsync failure | modify first_frame_prompt and regenerate first_frame (back to Phase 05 for that segment + re-run the self-check) → resubmit; still fails → downgrade to material + host PIP |
| seedance real-person asset register failure | check `host_character_url` → retry register (back to Phase 06) → still fails → switch to `kling-o3-ref2v` (kling doesn't need register) |

**Fallback succeeds** → still patch `status: "raw_ready"` + `raw_url` + `quality_degraded: true` + `notes: "<reason>"`.
**Fallback exhausted** → patch `status: "failed"` + `notes: "<reason>"`, left to Step 8.3 for user to decide.

#### Step 8.2 Stage-end Self-check

- [ ] Main artifact all segments `status ∈ {raw_ready, failed}` (no `pending` remaining)?
- [ ] All `raw_ready` segments' `raw_url` is CDN URL (starts with `https://...`, `curl -I` 200)?
- [ ] Main artifact `subagent_shards[]` lists all subagent shard filenames?

Pass before entering Step 8.3.

### Step 8.3 — Raw Self-Check Loop (Mandatory · Agent Self-Checks **All** Segments' Raw, No Finalize)

**Key discipline**: This step **only does the raw self-check** — the agent inspects raw videos, each one that passes its self-check is patched `status: "raw_approved"`, **does not** yet trim / strip audio / upload assembly. Subsequent post-processing is unified in Step 8.4. Reason for this split:

- When raw self-check iteration rounds are many (the agent redoes N segments / changes prompts M times), if "finalize one segment as soon as it passes", agent context can easily drift and forget to still generate assembly clips
- Concentrating finalize in Step 8.4 in one pass keeps agent workflow clear and reduces missed steps

#### Step 8.3.1 — Wait for All Segments' Raw to Be Ready

Read `artifacts/07_segments_pipeline.json`, wait for all segments `status ∈ {raw_ready, failed}` (no `pending` remaining).

#### Step 8.3.1.5 — Duration Sanity Check (Mandatory · Auto-run After raw_ready, Complete Before the Raw Self-Check)

Providers occasionally silently truncate / produce output length not matching driving audio. **Before the raw self-check, must** ffprobe each segment's `raw_url` to get `actual_duration`, compare with `post_processing.trim_to`, **anomalous segments auto-patch `quality_degraded: true` + `notes`**, so the agent flags the warning during the Step 8.3.2 raw self-check (rather than discovering it at Phase 09):

```bash
# ffprobe each raw_ready segment (remote URL streaming probe, no download)
for SEG_N in $(jq -r '.segments[] | select(.status == "raw_ready") | .segment_number' artifacts/07_segments_pipeline.json); do
  RAW_URL=$(jq -r ".segments[] | select(.segment_number == $SEG_N) | .raw_url" artifacts/07_segments_pipeline.json)
  ACTUAL=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$RAW_URL")
  # patch actual_duration into artifact
done
```

Anomaly criteria (by category):

| category | Anomaly Condition | Handling |
|---|---|---|
| `lipsync` | `|actual_duration - trim_to| > 1.0s` | patch `quality_degraded: true` + `notes: "raw actual X.XXs, trim_to Y.YYs, diff Z.ZZs > 1.0s (LTX occasional silent truncation / output too long) — recommend redo or downgrade"` |
| `ai_video` | `|actual_duration - trim_to| > 1.0s` | patch `quality_degraded: true` + `notes: "raw actual X.XXs, trim_to Y.YYs, diff Z.ZZs > 1.0s (provider output too long / truncated)"` |
| `material` | `actual_duration < trim_to - 1.0s` | patch `quality_degraded: true` + `notes: "raw source duration X.XXs shorter than trim_to Y.YYs by ≥ 1.0s — asset not long enough, recommend supplementing / looping / changing source"` |
| `material` | `actual_duration > trim_to` (any amount) | **Not anomalous** — Step 8.4 will precisely trim back to `trim_to`; excess tail gets cut |

`±1.0s` is a soft threshold (lipsync sub-skill output being 0.01-0.1s longer than driving audio is normal, handled by Step 8.4 unified trim; exceeding 1.0s is considered anomalous).

Anomalous segments in the Step 8.3.2 self-check **get flagged at top** so the agent weighs a redo:

```
Segment 18 (Hook · lipsync, planned 12.28s):
  ❌ quality_degraded: raw actual 8.04s, trim_to 12.28s, diff 4.24s > 1.0s
     (LTX occasional silent truncation) — self-check should strongly weigh "18 redo"
  raw_url: [https://...]
```

**Why not auto-redo**: duration anomaly isn't necessarily a provider bug — possibly the sub-skill service truly can only output that length (e.g., Veo ≤ 8s but trim_to is 10s from a mis-spec), so the agent decides redo / downgrade / change service / accept based on its own judgment.

#### Step 8.3.2 — Self-Check All Segments' Raw (Raw ≠ Final)

The agent self-checks **all segments'** raw video (ascending by segment_number; the Canvas can group by category). Keep in mind: this is the raw stage, not the final version — Step 8.4 will precisely trim, `-an` strip audio, standardize spec, and upload `assembly_url` for the segments whose raw self-check passes.

```
Raw self-check (Phase 08 Stage 3) — all N segments' raw have been generated.

⚠ This is the raw stage (not the final version): what the agent is evaluating is the raw video URLs
   output by sub-skills / ffmpeg; Step 8.4 will precisely trim, -an strip audio, standardize spec,
   and upload assembly_url for the raws that pass.
   So this round only judges whether the raw visuals are correct; to inspect original lipsync driving
   audio or model-generated audio, view raw_url.

All segment raws (ascending by segment_number) ↓

Segment 1 (Hook · host lipsync, planned 4.23s):
  raw_url: [https://r2.cdn.../...]
  prompt summary: A person speaks naturally with perfect lip synchronization, subtle head nods..., soft ambient light, hands resting gently, high quality, natural lighting, no subtitles

Segment 2 (ACT 2 · case material, planned 8.5s):
  raw_url: [https://r2.cdn.../...]
  output_form: video_clip (stock-media)

Segment 3 (Data chart · AI gen, planned 5.04s):
  raw_url: [https://r2.cdn.../...]
  prompt summary: <seedance timestamp storyboard prompt summary>
  ⚠ quality_degraded: fallback from kling to dlim2v

Segment 12 (CLOSING · host lipsync, planned 3.50s):
  ❌ status: failed
  notes: lipsync failed + first_frame regenerated 3 times still unusable

...

For each segment, the agent decides an action on its own creative judgment (does the raw serve the segment's intent, match the visual_style, look clean / on-spec?):
- "OK"               — this segment's raw passes the self-check (mark raw_approved; Step 8.4 patches done)
- "redo"             — redo this segment now (same prompt same keyframe), re-checked next round
- "change prompt: X" — change this segment's prompt and redo (patch request.prompt then redo)
- "downgrade material" — change category to material (quality_degraded), redo Line C
- "remove entirely"  — patch status: "failed" + notes: "agent_skipped", Phase 09 concat skips it
- once every segment's raw passes → proceed to Step 8.4 to patch all done
```

#### Step 8.3.3 — Apply the Raw Self-Check Decisions (No Finalize · Only Patch Status)

Main agent processes each segment per its self-check decision:

##### Action = **`OK`**

```
patch artifact[seg_N]:
  status = "raw_approved"
  # Note: assembly_url / online_url remain null — Step 8.4 fills them
```

**Do not download / ffmpeg / upload / patch online_url at this point**. Step 8.4 handles uniformly.

##### Action = **`redo`**

Immediately redo generation (same prompt same keyframe) → patch `raw_url` (overwrite original) → segment stays at `status: "raw_ready"`, waits for the next self-check round

##### Action = **`change prompt: X`**

1. Patch new prompt into `artifacts/07_segments_pipeline.json` for that segment's `request.prompt`
2. Immediately redo generation (with new prompt)
3. After completion, patch `raw_url` → segment stays at `status: "raw_ready"`, waits for the next self-check round

##### Action = **`downgrade material`**

1. Patch that segment's `category` → `"material"`, choose `output_form` (e.g., `still_image` / `video_clip`)
2. Assemble material request payload (with `source_priority` array + form-specific refinement params)
3. Run Line C to generate raw → patch raw_url + `quality_degraded: true` + `notes: "downgraded from <original category>"`, stays at `status: "raw_ready"` for the next self-check round

##### Action = **`remove entirely`**

```
patch status: "failed" + notes: "agent_skipped"
```

Phase 09 concatenation skips this segment (filters by `status == "done"`).

##### `failed` segments — the agent decides what to do

For each failed segment (fallback exhausted: `<notes>`), the agent chooses a recovery action itself:

```
Segment <N> failed at raw stage (fallback exhausted: <notes>). Agent decides:
- Redo (same prompt same keyframe, try once more)
- Change prompt: <new prompt>
- Downgrade material
- Remove entirely (only when no recovery is worthwhile)
```

#### Step 8.3.4 — After Each Self-Check Round, Push Artifact + Return to Step 8.3.2

After each round of the agent's self-check + main agent processing (redo / change prompt / downgrade / mark raw_approved / failed):

```bash
dl artifact write --slot=segments_pipeline --content-type=application/json --content-file=artifacts/07_segments_pipeline.json
dl artifact finalize --slot=segments_pipeline --mode=verify
```

If there are still `status: "raw_ready"` segments (redone / prompt-changed segments that finished regeneration) → return to Step 8.3.2 to self-check those segments again.

#### Step 8.3.5 — All Segments `status ∈ {raw_approved, failed}` Then Proceed to Step 8.4

All non-failed segments must be raw_approved before proceeding. **No raw_ready remaining** — otherwise Step 8.4 finalize will miss segments.

### Step 8.4 — Finalize All (Generate assembly_url)

**Key discipline**: This step generates assembly-ready clips for all `raw_approved` segments. `raw_url` is preserved for the agent's trace-back / Canvas preview; `assembly_url` is Phase 09's concatenation input.

Each segment processing:

1. Download / fetch `raw_url` to local temp file.
2. ffmpeg precise trim to `post_processing.trim_to`, `-an` strip audio, standardize resolution / fps / SAR / pix_fmt per `01_production_config.aspect_ratio`.
3. Upload assembly clip, patch `status: "done"` + `assembly_url` + `online_url = assembly_url` + `actual_duration`.

Default `aspect_handling` is crop; when the agent judged during its raw self-check that content preservation matters more, that segment's request gets `aspect_handling: "pad"`.

```bash
for SEG_N in $(jq -r '.segments[] | select(.status == "raw_approved") | .segment_number' artifacts/07_segments_pipeline.json); do
  RAW_URL=$(jq -r ".segments[] | select(.segment_number == $SEG_N) | .raw_url" artifacts/07_segments_pipeline.json)
  TRIM_TO=$(jq -r ".segments[] | select(.segment_number == $SEG_N) | .post_processing.trim_to" artifacts/07_segments_pipeline.json)

  dl fetch --mode=raw --max-bytes=500000000 "$RAW_URL" -o /tmp/raw_seg_$SEG_N.mp4

  # Example 16:9 crop path. Use 1080:1920 for 9:16; use pad instead of crop if request.aspect_handling == "pad".
  ffmpeg -y -i /tmp/raw_seg_$SEG_N.mp4 -ss 0 -t "$TRIM_TO" \
    -vf "scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,setsar=1,fps=30,format=yuv420p" \
    -c:v libx264 -preset fast -crf 18 -an -avoid_negative_ts make_zero \
    /tmp/assembly_seg_$SEG_N.mp4

  ASSEMBLY_URL=$(dl asset upload /tmp/assembly_seg_$SEG_N.mp4 --kind=video | jq -r '.url')
  ACTUAL_DUR=$(ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 /tmp/assembly_seg_$SEG_N.mp4)

  # patch artifact[seg_N]:
  #   status = "done"
  #   assembly_url = ASSEMBLY_URL
  #   online_url = ASSEMBLY_URL
  #   actual_duration = ACTUAL_DUR
done
```

**All categories go through the same assembly path** (lipsync / ai_video / material no longer branch).

#### Step 8.4 Push After Each Segment

Each segment going from `raw_approved` → `done` triggers an immediate artifact push (so user sees N/M done progress in real time):

```bash
dl artifact write --slot=segments_pipeline --content-type=application/json --content-file=artifacts/07_segments_pipeline.json
dl artifact finalize --slot=segments_pipeline --mode=verify
```

#### Step 8.4 End Self-check

- [ ] All non-failed segments `status == "done"` (**no raw_approved remaining**)?
- [ ] All `done` segments' `assembly_url` is not null + starts with `https://...`?
- [ ] All `done` segments' `online_url == assembly_url` (compatibility alias)?
- [ ] All `done` segments' `actual_duration ≈ post_processing.trim_to ±0.05s`?
- [ ] All `done` segments' ffprobe shows no audio stream + resolution / fps / SAR / pix_fmt match target spec?

Any failure → re-run finalize for the corresponding segment.

### Step 8.5 — Final Review (Self-check + Final Overall Self-Gate)

#### Step 8.5.1 — Self-check

- [ ] Main artifact all segments `status ∈ {done, failed}`? **None still at `pending` / `raw_ready` / `raw_approved`** (raw_approved remaining = Step 8.4 patch done missed that segment)?
- [ ] All `done` segments' `assembly_url` is accessible (`curl -I` 200), and `online_url == assembly_url`?
- [ ] All `done` segments' `ffprobe -show_entries format=duration` measured `actual_duration ≈ post_processing.trim_to ±0.05s`?
- [ ] All `done` segments' ffprobe shows no audio stream?
- [ ] **All `done` segments' ffprobe measured resolution / aspect ratio == `01_production_config.json.aspect_ratio` target spec**?
- [ ] **Lipsync segments all used `dl lipsync`, ai_video segments all used `dl generate-video`** (check subagent shard's `cli_used_per_segment`)?
- [ ] **Boundary**: `Σ post_processing.trim_to[done segments] ≈ T_voice ±0.05s` (Phase 04 segmentation invariant)?
- [ ] `quality_tier` calculated correctly: any `done` segment with `quality_degraded: true` or any segment `failed` → `quality_tier: "degraded"`; otherwise `"normal"`

Any failure → fix corresponding segment:

- `raw_approved` remaining → go back to Step 8.4 to supplement patch done for that segment
- `online_url != assembly_url` → patch back to `online_url = assembly_url`
- Raw content the agent isn't satisfied with → go back to Step 8.3 to re-check / redo

#### Step 8.5.2 — Final Overall Self-Check (Including Final Push verify_and_promote)

Final push so the Canvas sees the complete state. Once the agent's final self-check passes, `dl artifact finalize --mode=verify_and_promote` (07/08 shared artifact's overall lifecycle ends here · dl header writes canonical snapshot):

```bash
dl artifact finalize --slot=segments_pipeline --mode=verify_and_promote
```

The agent reviews the full set ascending by segment_number:

```
Phase 08 complete (quality_tier=<normal|degraded>). All segments are in place.

Segment 1 (lipsync, 4.23s): raw=[raw_url] · assembly=[assembly_url] ✓
Segment 2 (material, 2.81s): raw=[raw_url] · assembly=[assembly_url] ✓
Segment 3 (ai_video, 5.04s): raw=[raw_url] · assembly=[assembly_url] ✓
...
Segment 7 (lipsync, 6.12s): assembly=[assembly_url] ⚠ degraded (fallback from kling to dlim2v)
...
Segment 12 (lipsync, ?): ❌ failed (agent_skipped) — Phase 09 concat will skip this

Last segment end = Σ duration[done segments] = <T>s (T_voice = <T_voice>s, deviation <±0.05s>) ✓

Self-check before entering Phase 09:
- Every done segment's assembly is on-spec and the overall set holds together?
- Σ duration[done] ≈ T_voice ±0.05s, and any degraded / failed segments are acceptable or worth one more pass?
```

If the self-check passes → enter Phase 09 (gatekeeper → concat → self-check v1 → subtitles (recommended) → BGM (recommended)). If a segment still isn't right → go back to Step 8.3 to re-check + re-finalize that segment; if the cut itself is wrong → go back to Phase 04 to re-cut (undoes 05/06/07/08, redo).

**Do not read `phases/09-compose/PHASE.md` before the self-check passes.**

## Output Artifact

This phase **does not write a separate artifact** — in-place patches `artifacts/07_segments_pipeline.json`'s execution fields (status / raw_url / assembly_url / online_url / actual_duration / quality_degraded / notes / subagent_shards) + top-level `quality_tier`.

The final artifact contains N segments' complete request + execution lifecycle data; Phase 09 consumes the same artifact (filters `status == "done"` segments consuming `assembly_url`).

Field details see `phases/07-requests/PHASE.md` "Output Artifact" section.

## Next Phase Entry

After the self-check passes at Step 8.5.2, read:

    phases/09-compose/PHASE.md

Enter next phase. **Phase 09 concatenation only reads `status == "done"` segments; `failed` segments are skipped** (if skipped segments cause voiceover gaps, Phase 09 Step 9.1 black padding handles it).
