---
name: video-breakdown
description: "Video shot-by-shot breakdown analysis. Shot-boundary detection, per-shot clip extraction, dialogue-driven per-shot visual analysis via understand_media; outputs a structured breakdown report. Phases are independent — run as far as needed."
allowed-tools: Bash(dl detect-shots:*) Bash(dl ffmpeg:*) Bash(dl artifact:*)
metadata:
  ilands:
    applicable-to: [full, creation]
    priority: 3.0
    kind: atomic_skill
---

# Video Breakdown -- Shot-by-Shot Analysis

Three phases, each independent. Choose how far to run based on the task goal:

- **Only shot structure / edit rhythm** -> Phase 1 alone
- **Need per-shot video clip assets** -> Phases 1 + 2
- **Need a full breakdown (composition / lighting / motion / text / narrative ...)** -> Phases 1 through 3

## Commands

This skill chains two `dl` command families and one platform built-in tool:

- `dl detect-shots` — TransNetV2 shot-boundary detection, **synchronous**, returns the shot list
- `dl ffmpeg` — cut clips (`output-kind=clip`), **synchronous**, returns CDN URL
- `dl artifact` — `write` / `read` / `patch-json` the intermediate report slot
- `understand_media` — Phase 3 的平台内置媒体理解工具，不是 `dl` 命令。真实 schema 为 `sources: [{url|path, mimeType}]`、可选 `query` 和 `model`；固定使用 Seed，不接受 `backend`、`media_urls` 或 `detail`。

All `dl` commands are synchronous — do **not** chase them with `dl poll`. Before first use of any command, run the matching `--help` (`dl detect-shots --help` / `dl ffmpeg --help` / `dl artifact --help`) to fetch current legal flags, threshold ranges, output-kind enums, placeholder expansion rules, etc. Do not rely on memory.

## Working Artifacts

| Artifact Slot | Phase | Description |
|---------------|-------|------|
| `shot_detection` | 1 | TransNetV2 detection result + scene classification |
| `breakdown_intermediate` | 2 | Shot list with clip URLs; `analysis=null` until phase 3 fills it |
| `breakdown_report` | 3 | Final report: `analysis` populated by `understand_media`, plus `analysis_dimensions` recording the field set used |

Write the artifact at the end of each phase. Later phases read from it.

## Scene Classification

| Type | Duration |
|------|------|
| `flash` | < 1s |
| `short` | 1s ~ 3s |
| `normal` | >= 3s |

Tag is informational (helps grouping / weighting in the final report) — **not** a routing gate. All types go through the same Phase 2 (cut clip) and Phase 3 (understand_media analysis) pipeline.

---

## Phase 1: Shot Detection

Run `dl detect-shots` against TransNetV2 (synchronous). Key response fields:

- `fps` / `total_frames` / `duration` / `num_shots`
- `boundaries[]` — contains `frame` / `timestamp` / `confidence`
- `shots[]` — contains `index` / `start_frame` / `end_frame` / `start_time` / `end_time` / `duration`

Threshold / output-format flags are authoritative in `dl detect-shots --help`.

After getting results, tag each shot's `type` (`<1` → flash, `1~3` → short, `>=3` → normal) and write into the `shot_detection` artifact.

---

## Phase 2: Cut Clips (all shots, including flash)

For every shot — **including `<1s` flash shots** — call `dl ffmpeg` with `output-kind=clip` to cut the clip; record the CDN URL into `clip_url`.

The shape of `input` / `output-kind` / `command-file` (file path vs stdin heredoc) is authoritative in `dl ffmpeg --help`; expansion rules for placeholders like `{start_time}` / `{id}` inside ffmpeg command templates are also authoritative there.

Note: very-short clips (≪1s, e.g., 2-5 frames) may occasionally produce mp4 files with only an I-frame and no proper PTS sequence. If a downstream `understand_media` call rejects a clip with "decode failed" or similar, retry the affected shot with slightly padded duration (e.g., `end_time + 0.1s`). Treat this as exception handling, not the default path.

After Phase 2, assemble the intermediate report and write it to the `breakdown_intermediate` artifact. Key scene-object fields:

- `id` / `start_frame` / `end_frame` / `start_time` / `end_time` / `duration` / `type`
- `clip_url`
- `analysis`: at phase 2 write `null`; populated after phase 3

Top level also contains `video` (`source_url` / `duration` / `fps` / `total_frames`) and `summary` (`total_scenes` / `total_cuts` / `avg_shot_duration` / `shortest_shot` / `longest_shot` / `type_breakdown`).

---

## Phase 3: Per-shot Analysis via `understand_media`

### 3.1 Select the dimension set

Load `resources/analysis_system_prompt.txt` — it contains a **Dimension Menu** of 14 candidate dimensions covering static visuals (8), dynamic visuals (3), text on screen (1), narrative (2), and audio (1).

The agent selects the dimension set itself from the analysis goal — no handoff. Defaults:

- **All 14** when the goal is a full breakdown or is unspecified.
- **A focused subset** when the analysis goal narrows scope — e.g. an edit-rhythm pass keeps `lighting`, `composition`, `camera_motion`; a wardrobe-continuity pass keeps the relevant visual dimensions plus an inline custom dimension (e.g. `wardrobe_color_match`, `product_placement`, `gesture_codes`).

Map the goal to the closest menu items, add custom dimensions inline when the goal needs something the menu lacks, then **freeze the dimension set for this run** — every shot uses the same field set so the final report stays consistent.

### 3.2 Build the per-run query

Construct a single `query` string by combining (in order):

1. The `# Role` + `# Rules` sections of `analysis_system_prompt.txt` (verbatim)
2. A `# Output Schema` section that lists **only the selected dimensions** with their descriptions (verbatim from the Dimension Menu, plus any custom dimensions defined inline)
3. The shot-specific user prompt from `analysis_user_prompts.txt`, with `{scene_id}` and `{duration}` substituted

This combined text is the `query` parameter sent to `understand_media`.

### 3.3 Per-shot `understand_media` call

For each shot, call the platform built-in tool with:

```json
{
  "sources": [
    { "url": "<clip_url>", "mimeType": "video/mp4" }
  ],
  "query": "<combined per-run prompt for this shot>"
}
```

Notes:

- `sources[].url` accepts public HTTP(S), signed, or `gs://` URLs — `dl ffmpeg` returns a directly usable CDN URL.
- `mimeType: "video/mp4"` for clips. For the rare keyframe-image fallback (see Phase 2 exception handling), use `"image/jpeg"`.
- 后端固定为 Seed；不要传 `backend`，也不要请求 Vertex 选路。
- Do NOT pass `media_urls`, `detail`, or other fields — they do not exist in `understand_media`'s schema. See `understand_media`'s own `--help` / definition if unsure.

### 3.4 Per-shot write-back

After each shot completes, use `dl artifact patch-json --slot=breakdown_intermediate` to fill `analysis` into the matching scene (exact patch protocol / set-op semantics in `dl artifact --help`). Per-shot writes ensure no completed analysis is lost on mid-run failure.

### Final report

When all shot analyses finish, read the full data via `dl artifact read --slot=breakdown_intermediate` and write into the `breakdown_report` artifact. The final report should additionally record at the top level:

- `analysis_dimensions: [<field_name>, ...]` — the frozen dimension set used in this run, so downstream consumers know what fields each scene's `analysis` object contains.

Analysis structure per scene is **dynamic** — fields equal exactly the confirmed dimension set from step 3.1.

## Constraints

- Video must be reachable via a public URL (HTTP / HTTPS / GCS)
- Recommended video length ≤ 5 minutes
- Single-pass breakdown budget cap: 80 platform tokens (when shots are many, analyze only the top-N key shots and note the omission in the report)
- The Dimension Menu is loaded from `resources/analysis_system_prompt.txt` — do not hand-assemble dimension descriptions
- The agent selects the dimension set itself (step 3.1) from the analysis goal; default to all 14 when the goal is a full breakdown or unspecified, and record the frozen set in the final report
