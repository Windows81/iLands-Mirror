# 推导 Artifact Schema —— 新协议简短指南

本文件是 Phase 3 落地协议的参考。新 artifact 协议**砍掉了所有 UI 概念**，agent 只需写纯领域数据，前端按字段名 + 数据形态**自动渲染**。本文教你如何从 SOP 推导出符合新协议的 slot schema。

---

## 第 0 步：确认这个 slot 是不是 user_visible

只有用户可见 / 前端会渲染的 slot 需要走完整推导；agent 内部 bookkeeping artifact（如 `skill_brief` / `skill_structure` / `audio_design_input`）在 `artifact_contract.json` slot 配置加 `"user_visible": false`，data 可以是任意纯 JSON。

---

## 第 1 步：从 SOP 列出所有用户可见 artifact

读 SOP，问以下三个问题：

1. SOP 在每个 phase 的"产出"段说自己产出什么？（直接抄）
2. SOP 让用户在最后看到什么？（终态产物）
3. SOP 中间产物里，哪些会被前端展示给用户决策 / 选择？（中间产物也算 user_visible）

每个用户可见产出 = 一个 slot。

---

## 第 2 步：协议外壳

每个 slot 写入时 wrapper 固定是 `{ slot, status, version, data }`。**`data` 是唯一你需要设计 schema 的部分**——它是纯领域数据，前端按字段名 + 数据形态自动选 layout / 自动识别媒体 / 自动隐藏冗余字段。

Schema 文件只描述 `data` 的形态（不需要 `slot` / `status` / `version` 这些 wrapper 字段）。

---

## 第 3 步：data 形态 → 前端自动渲染

| `data` 形态 | 前端默认渲染 |
|---|---|
| flat object（扁平 kv） | form 表单 |
| object 含多个嵌套子区 | sections 多区域 |
| object 含主媒体（如 `video_url` / `audio_url`） | player 主播放器 + 元数据 |
| array of objects | grid 卡片网格（自适应列数） |
| array of objects + 时间字段 | timeline 时间线视图 |

**你不需要选 layout**——schema 怎么声明，前端就怎么渲染。

---

## 第 4 步：字段命名（前端自动识别的锚点）

| 字段名约定 | 自动识别为 |
|---|---|
| `*_url` 值以 `.jpg/.png/.webp/...` 结尾 | 封面图 |
| `*_url` 值以 `.mp3/.wav/...` 结尾 | 音频播放器 |
| `*_url` 值以 `.mp4/.webm/...` 结尾 | 视频播放器 |
| `title` / `name` / `label` | 卡片标题 |
| `subtitle` / `description` / `summary` / `prompt` | 卡片正文 / 长文 |
| `start_time` / `time` / `timestamp` | 时间点（开启时间线） |
| `duration` / `*_duration` | 时长 |
| `status` / `category` / `type` / `state` | badge 状态标签 |
| `segment_number` / `index` / `*_index` | 序号 |

→ 字段名写错（如把 `first_frame_url` 写成 `firstFrameUrl` 或 `image_url`）会降级到通用渲染。优先用规范命名。

---

## 第 5 步：禁字段（V1 老协议遗留，不要写）

绝对**不要**在 `data` 里写以下字段（写了会被忽略或拒绝）：

- `component_type` / `variant` / `display_type` / `content_layout` —— 这些是 V1 UI 字段，新协议禁用
- 强制 `id` —— 数组项不必带 id

---

## 第 6 步：自动隐藏（不必写）

以下字段前端会自动隐藏，不必在 schema 里声明也不必在 data 里输出：

- `_` 开头的键（`_trace_id` / `_internal_*`）
- 后缀 `*_hash` / `*_token` / `*_secret` / `*_shards` / `*_id`
- `created_at` / `updated_at` / `version` / `metadata` / `schema_version` / `content_hash`
- 值为 `null` / `undefined` / `[]` / `{}` 的字段（直接不写这个 key 即可）

---

## 第 7 步：JSON Schema 写法

新协议下 schema 应该：

1. `additionalProperties: true`（顶层和嵌套对象都开），这样未来扩展不破坏老 slot
2. 只声明你**关心**的字段及其类型 / 必填性 / 枚举
3. 不要再用 V1 时代的 `const` 锁死 layout / component / variant

最小骨架：

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "MySlot",
  "description": "What this slot holds.",
  "type": "object",
  "additionalProperties": true,
  "required": ["main_field"],
  "properties": {
    "main_field": { "type": "string", "minLength": 1 }
  }
}
```

后端默认走 best-effort 校验（`additionalProperties: false` 会被自动放宽，content-type mismatch 只 warning）。需要严格校验时调用方加 `--strict-schema`。

---

## 推导样例

### 样例 1：visual_config（form-shape）

flat 键值参数集合（视觉风格 / 模型选择 / aspect_ratio）→ object：

```json
{
  "type": "object",
  "additionalProperties": true,
  "required": ["visual_style", "aspect_ratio"],
  "properties": {
    "visual_style":  { "type": "string", "description": "5-paragraph style brief (color/lighting/texture/mood/lens)." },
    "aspect_ratio":  { "type": "string", "enum": ["16:9", "9:16", "1:1", "4:5"] },
    "resolution":    { "type": "string" },
    "image_model":   { "type": "string" },
    "video_model":   { "type": "string" }
  }
}
```

前端自动渲染为 form。`aspect_ratio` 是 enum → 自动 badge。

### 样例 2：reference_list（grid-shape）

素材库（character / location / object）→ array of objects with cover image:

```json
{
  "type": "object",
  "additionalProperties": true,
  "required": ["references"],
  "properties": {
    "references": {
      "type": "array",
      "items": {
        "type": "object",
        "additionalProperties": true,
        "required": ["title", "category"],
        "properties": {
          "title":        { "type": "string" },
          "category":     { "type": "string", "enum": ["character", "location", "object"] },
          "cover_url":    { "type": "string", "description": "*.jpg/.png — auto-rendered as cover image." },
          "description":  { "type": "string" },
          "asset_id":     { "type": "string", "description": "Downstream asset id (auto-hidden because of *_id suffix)." }
        }
      }
    }
  }
}
```

前端自动渲染为 grid。`cover_url` 自动识别为封面。`category` 自动 badge。`asset_id` 自动隐藏。

### 样例 3：storyboard（timeline-shape）

分镜板 segments，每段有视频 + 起止时间：

```json
{
  "type": "object",
  "additionalProperties": true,
  "required": ["segments"],
  "properties": {
    "segments": {
      "type": "array",
      "items": {
        "type": "object",
        "additionalProperties": true,
        "required": ["segment_number", "title", "start_time"],
        "properties": {
          "segment_number": { "type": "integer", "minimum": 1 },
          "title":          { "type": "string" },
          "prompt":         { "type": "string", "description": "Per-shot video generation prompt." },
          "video_url":      { "type": "string", "description": "*.mp4 — auto-rendered as inline player." },
          "first_frame_url": { "type": "string", "description": "*.jpg/.png — auto-rendered as first frame." },
          "start_time":     { "type": "number", "minimum": 0 },
          "duration":       { "type": "number", "minimum": 0 }
        }
      }
    }
  }
}
```

`start_time + duration` 自动开启 timeline 视图。`video_url` 自动播放器。`segment_number` 自动序号。

### 样例 4：final（player-shape）

终态成片：

```json
{
  "type": "object",
  "additionalProperties": true,
  "required": ["video_url"],
  "properties": {
    "title":      { "type": "string" },
    "description": { "type": "string" },
    "video_url":  { "type": "string", "minLength": 1 },
    "duration":   { "type": "number", "minimum": 0 },
    "quality_tier": { "type": "string", "enum": ["ok", "degraded"] }
  }
}
```

`video_url` → 主播放器。其他字段 → 元数据栏。

### 样例 5：concept（single text-shape）

剧本梗概 / 一段长文：

```json
{
  "type": "object",
  "additionalProperties": true,
  "required": ["title", "synopsis"],
  "properties": {
    "title":    { "type": "string" },
    "logline":  { "type": "string", "description": "One-sentence pitch." },
    "synopsis": { "type": "string", "description": "Markdown narrative — auto-rendered as expandable body." }
  }
}
```

`synopsis` 字段名自动识别为正文。

---

## 不要这样做（反模式）

1. **加 UI 字段**：不要写 `component_type` / `variant` / `display_type` / `content_layout` —— V1 遗留，新协议禁用。
2. **camelCase 字段名**：`firstFrameUrl` / `audioUrl` 不会被前端自动识别。用 `first_frame_url` / `audio_url`。
3. **过度嵌套包装**：不要为了"看起来像 artifact"而搞 `content[].items[].title` 三层包。直接 `data.title` 即可。
4. **手动隐藏字段**：不要给字段加 `hidden: true` 之类的标记 —— 通过命名约定（`_` 前缀 / `*_id` 后缀 / 加到 metadata）让前端自动隐藏。
5. **`additionalProperties: false`**：新协议下应该是 `true`，让 schema 与 agent 输出协同进化；后端 ajv 默认会把 false 自动放宽。

---

## 验证

写完 schema 后用 `dl artifact validate` 跑：

```bash
dl artifact validate --slot=<your_slot> --contract=<absolute path to artifact_contract.json>
```

不传 `--contract` 则跳过 schema 校验只检查状态机 / 空内容。传 `--contract` + `--strict-schema` 则用 schema 原始严格度校验（不放宽 `additionalProperties`）。

新 schema 一般跑 best-effort 模式即可。
