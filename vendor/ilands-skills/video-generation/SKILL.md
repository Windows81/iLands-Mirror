---
name: video-generation
description: "iLands 普通视频默认推荐 minimax-h3（768P，4-15 秒）。Generate videos via api-layer, including one-shot requests where the selected video model should generate video together with music, voiceover, foley, or other audio. Supports text-to-video, image-to-video, multi-reference, reference-to-video, and video-edit workflows; read model help for the current provider list."
allowed-tools: Bash(actionway tools:*) Bash(actionway wait:*) Bash(dl generate-video:*) Bash(dl asset register:*) Bash(dl asset get:*)
metadata:
  ilands:
    applicable-to: [full, creation]
    priority: 4.0
    kind: atomic_skill
---

# Video Generation

All decision-surface content of this skill (11 services ranking + decision
logic / preflight / policy / cross-skill / async / publish) has been **fully
migrated** into the progressive `-help` system of `dl generate-video`. 模型默认推荐见下文，其余细节按需读取 CLI 帮助。

## 默认模型

iLands 普通视频生成默认使用 `minimax-h3`：显式传 `--resolution=768P`，`--duration` 为
4-15 秒整数。先读 `dl generate-video model minimax-h3`。

每次调用（包括批量任务的每一项、重试和带音频参考的请求）都显式传 `768P`；
不要省略 resolution，以免上游默认回到 2K。仅当用户明确要求 2K 时才使用
`--resolution=2K`，不要因“高质量”措辞或生成失败自动升级。768P 为 80 credits/s，
2K 为 150 credits/s。此分辨率偏好仅适用于 iLands，优先于通用 DL 帮助和示例中的 2K 推荐。

首尾帧模式（`--image-url` / `--last-frame-url`）与多模态参考模式互斥；
参考音频必须搭配参考图片或视频。H3 不使用 `--ark-asset-ids` / `@assetN`。

用户明确指定其他模型，或需要 H3 范围外的能力时，再按模型帮助选择：例如
超过 15 秒的连续镜头、audio-only reference 或原生音画一体生成使用 Seedance；
明确要求低成本草稿时可用 Seedance Mini。对口型任务使用 `dl lipsync`。

With `<actionway_tools>`, inspect and quote `media.video.generate` variant `seedance-2-5-flash` when the user selects Flash. Pass `prompt`, an explicit `duration`, and `resolution`; for one first frame, set `image_url` and let the image determine the ratio. Without those tools use DL.

For Seedance 2.5 Flash, inspect `dl generate-video model seedance-2-5-flash`. Quote a 4-second clip with `dl generate-video --service=seedance-2-5-flash --prompt="A paper sailboat drifts across a puddle" --duration=4 --resolution=480p --dry-run`. Specify 4–30 seconds and use 480p or 720p. For image-to-video, pass a single first frame with `--image-url` and use its original aspect ratio. The quote is 105 credits per output second at 480p and 236 at 720p.

## First-time use → run these two

- `dl generate-video --help` — top-level overview + LEARN MORE entry
- `dl generate-video model -h` — services ranking + decision logic; 默认推荐 minimax-h3

## Real-looking human / known-IP input hard rules

Before using `seedance-2-0` / `seedance-2-0-fast`, you **must confirm** whether
this generation involves a real-looking human or known-IP character. With a
real-looking human or known IP -> you
**must** call `dl asset register` first to obtain an `asset_id`, then reference
that source ref via `--ark-asset-ids` and use `@assetN` in the prompt. For
photoreal / real-looking humans, including AI-generated photoreal humans, each
source ref must be represented exactly once: if it is in `--ark-asset-ids`, do
not also pass that same source ref as `--image-urls` / `--ref-video-url`.
Skipping = upstream policy blocks or results become uncontrolled. **Do not
gamble**. See
`dl generate-video model seedance-2-0` and `docs/seedance_reference_assets.md`
in this directory for details.

If Seedance 2.0 is blocked because of generated/output audio, retry by adding
`no BGM` / `no background music` to the prompt; do not pass `--generate-audio`.

## All subtopics (drill down on demand)

| Command | What you'll see |
|------|-------|
| `dl generate-video --help` | Top-level overview / WHEN TO USE / full flag list / LEARN MORE |
| `dl generate-video model -h` | Combined ranking of 11 services + decision logic |
| `dl generate-video model <service>` | Per-service profile (positional, one of 11 services) |
| `dl generate-video preflight -h` | 5 required decisions before calling |
| `dl generate-video policy -h` | User-Facing Communication + Production Package Gate + URL Hygiene |
| `dl generate-video composition -h` | Full-song MV duration trim-back / ffmpeg boundary / right-side canvas registration boundary |
| `dl generate-video async -h` | detach-by-default protocol + result shape |
| `dl generate-video publish -h` | ilands create-content → publish; video + media_urls.video mapping |
| `dl generate-video examples -h` | Full example cookbook |
| `dl generate-video errors -h` | E_SCHEMA / E_BACKEND triggers + recovery |
