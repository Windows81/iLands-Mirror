# Phase 05: Keyframes (Lipsync First-Frame + ai_video Multi-Ref Images)

## Goal

Run `image-generation` for each segment that needs a keyframe. **Lipsync segment first-frames require a rigorous agent self-check** (this is the most expensive visual decision before Phase 08 video generation). Persist as `artifacts/05_keyframes.json`.

**First read `01_production_config.json.host_on_camera`**:

- `host_on_camera == false` → **No lipsync first-frame work in this phase**; if 04_segments_plan also has no ai_video multi-ref segments (no `references_placeholders` containing `image*`), the entire Phase 05 can be **skipped** (write an empty artifact and proceed to Phase 06); if there are ai_video multi-ref segments, run those + skip the Step 5.4 lipsync first-frame self-check sub-gate
- `host_on_camera == true` → Run the complete Phase 05 flow

**Which segments need keyframes**:

| Category | Keyframe Requirement |
|---|---|
| `lipsync` | **Mandatory** (only when `host_on_camera == true`): every segment needs a first-frame (host upper body + scene + verbatim append visual_style) + **mandatory agent self-check**. When `host_on_camera == false`, segments_plan has no lipsync segments |
| `ai_video` | **By service**: seedance multi-ref / `kling-o3-ref2v` can attach 1-N ref images; single first-frame scenarios (`dlim2v` / `dli2v3` / `seedance-2-0` pure text-to-video) typically don't need one — check if the segment's `references_placeholders` contains `image1` / `image2` / ... |
| `material` | Not applicable — material doesn't go through image-generation |

**What this phase does NOT do**:

- ❌ Does not cut audio (Phase 06)
- ❌ Does not write video prompts (Phase 07)
- ❌ Does not run `dl asset register` (Phase 06)

## Required Inputs

- `artifacts/01_production_config.json` (contains `host_persona` / `host_character_url` / `visual_style` / `aspect_ratio`)
- `artifacts/04_segments_plan.json` (contains segments list + `references_placeholders`)

## Required Reads

- `docs/storyboard_methodology.md` "Category: `lipsync`" section (first-frame writing rules + hard constraints)
- **Mandatory · before firing any image gen command**: Use `Read` tool to read `skills/image-generation/SKILL.md` in full — not reading it means not allowed to run `dl generate-image`. Reason: image-generation skill's service menu / aspect-ratio values / reference-image usage / cost tiers etc. are sub-skill authoritative; this skill does not reproduce and should not rely on memory to guess

## Correlation Guardrails (Mandatory · Phase 05 Special: Don't Download Images Locally)

Phase 05 may fan-out multiple image-generation calls. Per SKILL.md "Correlation Guardrails" spirit + **this phase's special point**:

1. **Every request carries `segment_number`** — subagents use this id for reconciliation
2. **Don't download images locally** — `dl generate-image` **does not pass** `--out=local_path`. After sub-skill generation, the image is uploaded to CDN and returns a URL (stdout JSON `.url` field or `[async-callback]`). **Agent must retain this CDN URL**, storing it in `first_frame_url` / `ref_images[i].url`. Downstream Phase 07 assembles `dl lipsync --image-url=<CDN_URL>` / `dl generate-video --image-refs="..."` and **passes the URL directly; no download or re-upload**

   Reason: sandbox disk is limited + downloading locally then re-uploading wastes bandwidth + lipsync segments in downstream Phase 08 need the same keyframe URL for `dl lipsync` (same image reused N times; storing URLs is more efficient than local files)

   ```bash
   # ✅ Correct: no --out, subagent gets stdout URL and stores in shard
   dl generate-image \
     --prompt="..." --reference-image="..." --aspect-ratio="$ASPECT" --wait \
     | jq -r '.url'   # → CDN URL, store in shard JSON's first_frame_url field for that segment

   # ❌ Wrong: passing --out to save locally, wastes bandwidth + disk + downstream still needs to re-upload
   dl generate-image --prompt="..." --out=artifacts/keyframes/seg_001.png
   ```

3. **Subagent-per-N-segments mode**: Launch N subagents, each handling 1-3 segments that need keyframes; subagents internally use `--wait` serially (finish one segment and get URL before starting the next); main agent collects each subagent's shard (`artifacts/keyframes/by_subagent_K.json`, containing `{segment_number, url}` arrays), then assembles into the complete `artifacts/05_keyframes.json`. **Correlation relies on segment_number data structure key** — not on file paths (no files downloaded)

## Workflow

### Step 5.1 — List Segments Needing Keyframes

Scan `04_segments_plan.json.segments[]`:

- Any segment with `category === "lipsync"` → list as "lipsync first-frame segment"
- Any segment with `references_placeholders` containing `image1` / `image2` / ... → list as "ai_video ref image segment" (element_id is image1, image2, ...)

Other segments (material / pure text-to-video ai_video) skip this phase.

### Step 5.2 — Write `first_frame_prompt` (Lipsync) / `ref_image_prompt[N]` (ai_video) for Each Segment

**Lipsync segments**:

Per `docs/storyboard_methodology.md` "Category: `lipsync`" section — first frame is a **scene shot**, containing scene / props / lighting in a narrative beat (not just a portrait):

```
Cinematic head-and-shoulders portrait of the host (<host_persona brief / styling key points>),
<scene elements — study / laboratory / outdoor / historical recreation, etc.>,
<lighting — warm interior / cool overcast / candlelight, etc.>,
<verbatim append production_config.visual_style>
```

Reuse `host_character_url` as image-generation's reference image (maintains host face / signature accessories cross-segment consistency). Outfit can change segment-to-segment.

**ai_video multi-ref segments**:

Each image1 / image2 / ... is a visual reference serving that segment's video prompt (composition / style / prop anchors). Prompt is determined by the ai_video's visual concept. Also **verbatim append visual_style at the end**.

### Step 5.3 — Run image-generation (Subagent-per-N-segments Mode)

**Prerequisite (first thing each subagent does on startup)**: `Read` `skills/image-generation/SKILL.md` in full. All `dl generate-image` usage in this phase is authoritative per the sub-skill docs — this skill does not reproduce service menus / flag lists / cost tiers / retry rules; read on the spot.

**aspect_ratio locked to Phase 01**: every `dl generate-image` must pass `--aspect-ratio="$(jq -r .aspect_ratio artifacts/01_production_config.json)"` (or equivalent hardcoded `"16:9"` / `"9:16"`) — no defaults / no "guess from prompt". Aspect drift means Phase 05 keyframe and Phase 08 video have mismatched dimensions; Phase 09 concatenation will produce black bars or cropping.

Assign subagents per Correlation Guardrail #3. Each subagent handles its 1-3 segments, serially in this order (**no `--out` passed · get stdout `.url` CDN URL and store in shard** · see Correlation Guardrails #2 above):

```bash
# subagent K — read sub-skill on startup
Read skills/image-generation/SKILL.md   # mandatory

ASPECT="$(jq -r .aspect_ratio artifacts/01_production_config.json)"

for each segment in my_subagent_segments:
  if lipsync:
    URL=$(dl generate-image \
      --prompt="<first_frame_prompt>" \
      --reference-image="<host_character_url>" \
      --aspect-ratio="$ASPECT" \
      --wait | jq -r '.url')
    # URL is CDN URL; store in shard JSON's first_frame_url field for that segment
  elif ai_video multi-ref:
    for each ref_id in (image1, image2, ...):
      URL=$(dl generate-image \
        --prompt="<ref_image_prompt_for_ref_id>" \
        --aspect-ratio="$ASPECT" \
        --wait | jq -r '.url')
      # store in shard JSON's ref_images[ref_id].url field for that segment

# subagent K writes its shard after completion (containing each segment's segment_number + URL)
Write artifacts/keyframes/by_subagent_K.json
```

Main agent merges all subagent shards after they complete into the full `artifacts/05_keyframes.json` (format per Step 5.5 Output).

### Step 5.4 — Lipsync First-Frame Self-Check (Mandatory Sub-gate · Only When `host_on_camera == true`)

**If `01_production_config.json.host_on_camera == false`, skip this step** (no lipsync segments).

**First push once to the Canvas** for passive transparency (partial artifact, containing keyframes generated so far, lipsync self_approved not yet finalized):

```bash
# First write the current merged keyframes shard locally
Write artifacts/05_keyframes.json

# Push to the Canvas (passive transparency)
dl artifact write --slot=keyframes --content-type=application/json --content-file=artifacts/05_keyframes.json
dl artifact finalize --slot=keyframes --mode=verify
```

**Lipsync first-frame is a self-check within a self-check**. The agent rigorously evaluates every lipsync first-frame it generated:

```
All lipsync segment first-frames ↓

Segment 1 (Hook · host lipsync):
  [first_frame_url (CDN URL)]
  Prompt: <first_frame_prompt summary>

Segment 7 (CASE STUDY · host lipsync):
  [first_frame_url (CDN URL)]
  Prompt: <first_frame_prompt summary>

Self-check each first-frame:
- Host face / signature accessories consistent with host_character_url across all segments?
- Scene shot (not bare portrait): scene / props / lighting present in a narrative beat?
- visual_style verbatim appended; aspect ratio matches production_config?
- Clean, usable as a lipsync driving first-frame (clear face, correct framing)?
```

**Any lipsync first-frame that fails the self-check means this phase doesn't pass.** When one fails → go back to Step 5.3 to rerun that segment (subagent single-segment retry, adjusting hairstyle / expression / outfit / lighting / angle / props as needed), then re-check. If the host appearance / visual_style itself is at fault, regenerate all lipsync first-frames. Mark `self_approved = true` on each segment only once it passes the self-check.

ai_video multi-ref images (if any) get a lighter self-check — the agent glances over them for gross errors, but they need not pass the strict bar lipsync first-frames do (these are visual hints for video gen, not as strongly determining of final look; prompts are re-checked in Phase 07).

### Step 5.5 — Write Artifact Locally + Push to Frontend

Merge all subagent shards, **local** `Write artifacts/05_keyframes.json`:

```json
{
  "keyframes": [
    {
      "segment_number": 1,
      "category": "lipsync",
      "first_frame_prompt": "<complete prompt>",
      "first_frame_url": "https://r2.cdn.../seg_001_<hash>.png",
      "self_approved": true
    },
    {
      "segment_number": 7,
      "category": "lipsync",
      "first_frame_prompt": "<complete prompt>",
      "first_frame_url": "https://r2.cdn.../seg_007_<hash>.png",
      "self_approved": true
    },
    {
      "segment_number": 12,
      "category": "ai_video",
      "ref_images": [
        {
          "element_id": "image1",
          "prompt": "<complete prompt>",
          "url": "https://r2.cdn.../seg_012_image1_<hash>.png"
        },
        {
          "element_id": "image2",
          "prompt": "<complete prompt>",
          "url": "https://r2.cdn.../seg_012_image2_<hash>.png"
        }
      ],
      "self_approved": false
    }
  ],
  "subagent_shards": ["by_subagent_1.json", "by_subagent_2.json"]
}
```

> Segments that don't need keyframes are all skipped — `keyframes` array only lists **segments that actually ran image-gen**. Material / pure text-to-video ai_video segments **are not in this artifact**.

**Push to frontend** (after the lipsync first-frames pass the self-check + all `self_approved=true`, re-push):

```bash
# Each time a lipsync segment passes its self-check in Step 5.4 (intermediate state · verify)
dl artifact write --slot=keyframes --content-type=application/json --content-file=artifacts/05_keyframes.json
dl artifact finalize --slot=keyframes --mode=verify

# After all lipsync self_approved=true (Phase 05 overall completion → final promote)
dl artifact finalize --slot=keyframes --mode=verify_and_promote
```

### Step 5.6 — Self-check (Mandatory)

- [ ] If `01_production_config.json.host_on_camera == true`: all `category === "lipsync"` segments are in `keyframes[]`?
- [ ] If `host_on_camera == true`: all lipsync have `self_approved === true` (passed the Step 5.4 self-check)? All lipsync `first_frame_url` is a CDN URL (`curl -I <url>` 200, or `dl artifact read --slot=keyframes` renders on the Canvas) — **should not be a sandbox local path**?
- [ ] If `host_on_camera == false`: `keyframes[]` has no `category === "lipsync"` segments (should be all ai_video multi-ref segments, or the entire array is empty)?
- [ ] All ai_video multi-ref segments (references_placeholders containing image*) are in `keyframes[]` + every ref image generation is complete?
- [ ] Every prompt **ends with verbatim appended `01_production_config.json.visual_style`**?
- [ ] **Every keyframe's `--aspect-ratio` matches `01_production_config.json.aspect_ratio`** (ffprobe / identify measured dimensions ratio matches)?
- [ ] Current subagent **has `Read` `skills/image-generation/SKILL.md` on startup**?

Any failure → fix the corresponding segment.

## Output Artifact: `artifacts/05_keyframes.json`

Format per Step 5.5 complete example. **Field descriptions**:

- `slot`: always `"keyframes"`
- `keyframes[]`: Only lists segments that actually ran image-gen (all lipsync + ai_video multi-ref segments). Material / pure text-to-video ai_video segments are not in this artifact
  - `segment_number`: Reconciliation id
  - `category`: Copied from 04_segments_plan
  - **lipsync segments**: `first_frame_prompt` + `first_frame_url` + `self_approved` (must be `true` — passed the Step 5.4 self-check — to proceed to Phase 06)
  - **ai_video segments**: `ref_images[]`, each `{element_id, prompt, url}`; `self_approved` can be `false` (prompts re-checked in Phase 07)
- `subagent_shards`: Audit trail — which subagent shards were used in this phase

## Next Phase Entry

After the self-check passes, read:

    phases/06-audio-slices/PHASE.md

Enter next phase.
