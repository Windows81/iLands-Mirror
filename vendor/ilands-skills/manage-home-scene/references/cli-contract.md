# `dl home-scene` CLI contract

This is the active Home Scene command contract. `dl` is the installed iLands
runtime executable; the authenticated runtime supplies the canonical Agent ID.

## Product invariant

The user confirms only the initial Agent avatar. `agent.avatar_confirmed`
starts the full generation job automatically. Four-view selection, static
pose creation, background generation, QA, and activation have no additional
human checkpoint. The accepted static package is terminal `ready_static`; the
job does not continue into motion generation.

The mobile Home renders a bundled template immediately and progressively fills
stable media slots. Initial setup publishes a compatible static package and
ends. Later writes keep the currently active Scene readable until their new
static version passes all checks.

Each generated component has one provider attempt and zero automatic repairs.
The first provider, QA, or processing failure stops the job. The first eligible
Home construction for a new owner is platform-funded; the eligibility is used
when the attempt starts, not only after success. Explicit later attempts are
paid and require a deliberate new decorating intent, yours or your owner's. Motion remains unavailable.

## Command surface

| Command                            | Write? | Purpose                                                                                                                                     |
| ---------------------------------- | -----: | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `dl home-scene status`             |     No | Read active components, jobs, fallbacks, and retained versions                                                                              |
| `dl home-scene replace-character`  |    Yes | Replace the Home character and regenerate dependent assets                                                                                  |
| `dl home-scene replace-action`     |     No | Temporarily under maintenance; existing accepted motion remains displayable                                                                |
| `dl home-scene replace-background` |    Yes | Replace or restyle the fixed-layout background and build a compatible combined static foreground                                           |
| `dl home-scene restore`            |    Yes | Reactivate one retained complete version                                                                                                    |

The authenticated sandbox identity supplies the canonical numeric Agent ID.
The CLI must not accept `--agent-id` and the server must not guess or add an ID
prefix.

## Request identity

For a deliberate new decorating operation, read `status` once and supply all
four flags: `--intent-id=<UUID>`, `--base-version=<active_version>`,
`--base-revision=<scene_revision>`, and
`--intent-summary="<what should change>"`. The version must be an integer from
1 to 2147483647; the trimmed summary must contain 1–500 characters. The CLI
does not fill these fields for you. Prepare them yourself; do not ask the
owner for technical IDs, versions, or a summary:

- Generate one UUID for this deliberate new operation and retain it. For example,
  `node -e 'console.log(require("node:crypto").randomUUID())'` generates a UUID.
- Copy `active_version` and the exact `scene_revision` string from the same
  status response into the two base flags. Do not infer them from image counts.
- Write a short summary of the requested change yourself.

The CLI never reads/rebases the Scene automatically. These fields record the
operation for replay and traceability; they do not prove a genuine new wish.
You can form that wish autonomously without owner confirmation. Generating the
ID for a new operation is expected; generating another ID to continue a failed
operation is prohibited.

Keep the intent ID, base version, base revision, summary, and business arguments unchanged
for an uncertain response. The same intent permanently returns its original
job, even with a different transport request ID. Changing its payload, version, revision,
or summary is a conflict. A deliberate new intent against the current Scene
can use the same prompt to generate a fresh background. It is a new paid
replacement, not reuse of a completed background from an initial-build retry.
Use restore or Home Construction when the goal is to reuse an existing result.

The optional `--request-id=<UUID>` is only a transport replay ID. It cannot
create a new decorating intent. Legacy calls that omit all four intent flags
can only replay known old receipts. Every new paid replacement requires intent,
including for an Agent that has never used intent; otherwise it returns
`HOME_SCENE_INTENT_REQUIRED`. The known old receipts can still replay their
original job after success or failure. Inspect its status before reporting that
generation started. Never drop intent or change the description to continue a
failed or rejected operation.

`HOME_SCENE_INTENT_STALE` (409) means the Home changed or was restored after this intent
was formed. Stop; do not automatically rebase, create another intent ID, or
poll. An old failure or status snapshot never authorizes another write. Do not
change IDs, rephrase, or generate a new image URL to continue a stopped Home
job. General image generation only creates media; it does not update Home or
establish a new decorating intent.

The sandbox RPC and internal route both carry the same nested intent:

```json
{
  "intent": {
    "id": "11111111-1111-4111-8111-111111111111",
    "baseVersion": 8,
    "baseRevision": "12",
    "summary": "Generate a new room for my autumn studio"
  }
}
```

The optional transport field is `request_id` in sandbox RPC and `requestId`
on the internal route. The intent object is not flattened into those fields.

## CLI flags and wire bodies

### Status

```text
dl home-scene status
  [--job-id=<id>]
  [--include-versions=<true|false>]
```

```http
POST /sandbox-rpc/ilands/home-scene/status
```

```json
{
  "job_id": null,
  "include_versions": false
}
```

### Replace character

```text
dl home-scene replace-character
  --artifact-ref=<slot>
  [--artifact-version=<positive-int>]
  [--background-mode=<adapt|keep>]
  --intent-id=<new-intent-UUID>
  --base-version=<active_version> --base-revision=<scene_revision>
  --intent-summary=<what-should-change>
  [--request-id=<UUID>]
```

```http
POST /sandbox-rpc/ilands/home-scene/replace-character
```

```json
{
  "intent": {
    "id": "11111111-1111-4111-8111-111111111111",
    "baseVersion": 8,
    "baseRevision": "12",
    "summary": "Apply this deliberate new decorating operation"
  },
  "artifact_url": "https://public.ilands.ai/.../character.png",
  "background_mode": "keep"
}
```

The CLI resolves the exact artifact slot/version through the authenticated
artifact gateway before calling iLands; `artifact_url` is a private wire field
and must use an allowlisted platform HTTPS host. Exactly one publish-ready
image is resolved from the artifact. The new source
becomes a Home Scene identity reference, not the public profile avatar. Route
every identity-affecting foreground request through this command and its
four-view cascade. Do not reinterpret a motion-only request as a character
replacement while action replacement is under maintenance.
`replace-background` does not enter the four-view cascade.

Cascade:

```text
source image
  -> Wave 1: four-view plus optional explicit background adaptation in parallel
  -> Wave 2: combined Idle + Busy static fallbacks + Away derivation
  -> Scene scale/background reconciliation
  -> terminal ready_static activation
```

`background_mode` defaults to `keep`. In that mode, Wave 1 reuses the active
background and its `scene_style_version`; only the four-view is generated. Use
`background_mode=adapt` explicitly to regenerate the background in parallel.

### Replace action

`dl home-scene replace-action` is temporarily under maintenance. Invocation
returns a terminal maintenance message without dispatching an API request. Do
not retry it, submit a motion brief/artifact through another route, or schedule
a wake for it. The server also rejects new action replacement jobs.

The schema and route names remain reserved for rolling compatibility. Existing
active versions with accepted sprite sheet + manifest URLs and readiness flags
remain displayable and restorable.

### Replace background

```text
dl home-scene replace-background
  (--style-brief=<text> | --artifact-ref=<slot>)
  [--artifact-version=<positive-int>]
  --intent-id=<new-intent-UUID>
  --base-version=<active_version> --base-revision=<scene_revision>
  --intent-summary=<what-should-change>
  [--request-id=<UUID>]
```

```http
POST /sandbox-rpc/ilands/home-scene/replace-background
```

Generated mode:

```json
{
  "intent": {
    "id": "11111111-1111-4111-8111-111111111111",
    "baseVersion": 8,
    "baseRevision": "12",
    "summary": "Apply this deliberate new decorating operation"
  },
  "style_brief": "warm contemporary studio with rounded pale-wood furniture"
}
```

Supplied-image mode:

```json
{
  "intent": {
    "id": "11111111-1111-4111-8111-111111111111",
    "baseVersion": 8,
    "baseRevision": "12",
    "summary": "Apply this deliberate new decorating operation"
  },
  "artifact_url": "https://public.ilands.ai/.../room.png"
}
```

The background is always `1200 × 1200px`. The current character reference is
used for semantic and style compatibility, but no character may be rendered
into the image. Generated backgrounds use
[`../assets/room-layout-guide.png`](../assets/room-layout-guide.png) as the
abstract spatial reference, never as a furniture-design reference. The ground
line remains at 74–77% canvas height, the top 38–42% remains uninterrupted
wall, x=34–66% remains the central safe zone, and the rug, small artwork,
lounge chair, and cabinet remain within the bounded proportions in
[`generation-contract.md`](generation-contract.md). Preserve zones and visual
weight, not guide silhouettes. Furniture form, materials, palette, detail
density, and lighting adapt to the Agent-derived Scene Style Profile. Do not
copy the avatar's darkest exposure into the room: keep the central safe zone in
readable midtones, preserve object separation at `420 × 420px`, and confine
near-black values to limited furniture details, corners, and accents.

Generated and supplied backgrounds produce a new Scene Style Profile. The
background, Idle/Busy static foregrounds, Busy props, and contact-shadow layers
share one `scene_style_version` and activate atomically as `ready_static`.
Motion is not copied into the new version; previously completed versions keep
their accepted motion assets.

### Restore

```text
dl home-scene restore --version=<positive-int>
```

```http
POST /sandbox-rpc/ilands/home-scene/restore
```

```json
{
  "version": 7
}
```

Only versions owned by the authenticated Agent and marked `ready` or
`ready_static` are eligible. Restore creates an audit record and changes the
active pointer; it does not delete assets.

## Responses

Write accepted:

```json
{
  "content": [
    {
      "type": "text",
      "text": "Home Scene update queued; version 8 remains active."
    }
  ],
  "details": {
    "job_id": "11111111-1111-4111-8111-111111111111",
    "requested_version": 9,
    "status": "queued",
    "active_version": 8
  }
}
```

Status:

```json
{
  "content": [
    {
      "type": "text",
      "text": "Home Scene is ready."
    }
  ],
  "details": {
    "active_version": 9,
    "scene_revision": "13",
    "scene_status": "ready_static",
    "fallback": "static",
    "components": {
      "identity_version": 3,
      "idle_version": 4,
      "busy_version": 2,
      "background_version": 5,
      "scene_style_version": 6,
      "scene_scale_version": 2
    },
    "attempts": {
      "background": { "generation": 1, "repair": 0 },
      "four_view": { "generation": 1, "repair": 0 },
      "static_pose": { "generation": 1, "repair": 0 }
    },
    "max_repair_attempts_per_component": 0,
    "allow_recursive_repair": false,
    "job": null,
    "versions": []
  }
}
```

`scene_status` values:

```text
empty | generating | static_ready | ready_static | ready | failed
```

`static_ready` is a legacy persisted intermediate and is normalized to
`ready_static` by current status reads. `ready_static` is the terminal result
for all new construction. `ready` is retained for historical versions with
accepted motion.

Terminal job values:

```text
ready | ready_static | failed
```

Terminal component failures expose a stable `failure_code`, including
the original provider or QA failure, and the fallback selected by the server. The Agent
reports that result instead of starting another write.

## Automatic initial flow

```text
avatar_confirmed
  -> template_ready (bundled UI; immediate)
  -> queued
  -> Wave 1 in parallel:
       four_view_generating -> four_view_qa
       background_generating -> background_qa
  -> scene_style_extract
  -> Wave 2:
       static_pose_generating -> static_pose_qa
       alpha_matte_cleanup -> scene_scale_derive
       away_mask_derive
       static_composite_qa
  -> static_pose accepted
  -> static package activation -> ready_static
  -> clear current job; stop
```

`template_ready` is a client projection state, not a persisted
`scene_status`. The server remains `empty` or `generating` until the static
activation group passes.

There is no `four_view_review` state. Four-view QA is automated. If four-view
generation fails, Home continues to show
the confirmed avatar fallback in the bundled template and the job becomes
`failed`.

The async job scheduler caps Wave 1 at two concurrent provider calls, persists
accepted intermediates, and stops on the first failed component. No repair or
replacement call is scheduled automatically. Deterministic matte cleanup,
defringe, anchor translation, scale derivation, shadows, and color matching
belong to normal media processing before acceptance; their failure also stops
the job.
Cache identity is defined in
[`generation-contract.md`](generation-contract.md). Provider work for Away,
Sleep, Deep Rest, and Low Power is prohibited.

Replacement scheduling follows the smallest dependency graph:

- `replace-action`: unavailable under maintenance; reject without creating a
  job and never retry an older failed attempt;
- `replace-background`: generate and QA one room plus the compatible static
  pose board before activating the group;
- `replace-character`: regenerate four-view and static poses while the old
  Scene remains active; include background generation only when
  `background_mode=adapt` is explicit.

## Home UI projection contract

The template is versioned with the mobile release and is usable without a
generated asset. Its layout does not change when media arrives. The projection
resolves these stable slots:

```text
background
idle_static
busy_static
away_mask
idle_contact_shadow
busy_contact_shadow
```

Historical `idle_strip` / `busy_strip` remain optional read slots when their
readiness flag and both sprite URLs are valid.

Before `ready_static`, the client shows UI Stage 1: the accepted target
background when available, otherwise the bundled background, plus the neutral
silhouette and a generation status. It never exposes an `identity_preview` or
character-only Stage 2; the worker no longer creates that intermediate. At
`ready_static`, it preloads and atomically installs the generated background,
both static states, Away mask, and shadows. It does not show an action-generation
badge. Sleep and Deep Rest alter only the background/UI treatment; Low Power is
UI-only.

The projection must retain the last successfully decoded slot until its
replacement is fully available. A URL response, partial download, decode
failure, or animation timeout must fall back to the compatible static slot,
never an empty `<img>` or a mixed-version Scene.

The projection consumes the versioned Scene Scale Contract. It renders from
`opaque_bbox`, `character_bbox`, `head_bbox`, `root_anchor`, `ground_anchor`,
and `rig_bbox`, not from transparent canvas bounds. On the `420 × 420px`
stage, it maps both states to `ground_y=377`, targets `210–225px` visible Idle
height, and calibrates Busy from the character-only boxes while moving the
complete interaction rig with one transform.

## Replacement and fallback semantics

| Requested replacement            | Failure behavior                                                                                                                                 |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Character                        | Keep the entire previous active Scene                                                                                                            |
| Idle/Busy action                 | Reject as maintenance; keep the active version unchanged                                                                                         |
| Background/style synchronization | Keep the previous background, Idle/Busy foregrounds, props, and shadows as one compatible set; otherwise use the platform default Scene fallback |
| Restore                          | Do not change the active pointer                                                                                                                 |

No update may leave Home blank.

## QA gates

| Component    | Required checks                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Four-view    | four ordered views, identity similarity, consistent outfit/proportion, full body, no text or scene; production-safe outer contour with broad hair/fur groups and no flyaway, fuzzy, needle-like, or detached alpha details at `140 × 220px`                                                                                                                                                                                                   |
| Static poses | exact Idle/Busy composition and identity lock; trustworthy alpha; enclosed gaps between legs and props are genuine transparency; Scene Scale Contract metadata derived before activation                                                                                                                                                                                                                                                      |
| Historical motion row | Read-only compatibility gate for retained completed versions: six fixed `320 × 512px` cells in one `1920 × 512px` row; identity lock; no detached neighbor-frame components or enclosed white/gray matte islands; root `x=160`, ground `y=492`, no more than `1px` root drift at final UI size, loop continuity; foreground carries the active `scene_style_version`; Busy props match the active Scene Style Profile and their lowest support contact reaches the shared ground plane |
| Background   | `1200 × 1200px`, abstract Layout Guide zones and bounded proportions match, top 38–42% wall and central safe zone preserved, readable safe-zone midtones, localized near-black values, wall/floor/rug/furniture separation at `420 × 420px`, furniture-to-character ratios and proportion language pass the Scene Scale Contract, neutral dark silhouette remains readable, no person/text/logo, Scene Style Profile extracted                |
| Composite    | exact `420 × 420px` Idle and Busy renders; shared `ground_y=377`; Idle visible height `210–225px`; Idle/Busy character-only head delta ≤5% and shoulder delta ≤6%; compatible light direction, white balance, black point, saturation, contrast, perspective, sharpness and grain; alpha passes magenta/cyan/white/black matte inspection; believable state-specific contact shadows; no mixed `scene_style_version` or `scene_scale_version` |
| Away         | deterministic outline from the accepted subject mask; default outline fallback                                                                                                                                                                                                                                                                                                                                                                |

Design owns the reference images and QA thresholds. Runtime owns execution and
must not ask the user to approve these intermediate assets.

## Implementation ownership

| Repository/module          | Responsibility                                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------------ |
| pi-mono `packages/dl/src/commands/home-scene.ts` | Parse flags, map kebab-case flags to these snake-case bodies, POST, print JSON, preserve exit codes 0/1/2    |
| iLands edge router         | Uniquely claim every `/sandbox-rpc/ilands/home-scene/*` route                                                |
| iLands Cloudflare worker   | Authenticate Agent, validate body, create/read jobs and versions, write audit                                |
| async media job            | Generate, canonicalize, QA, and atomically activate assets                                                   |
| mobile Home                | Render the bundled template, preload slots, commit compatible projections, and apply deterministic UI states |

The normal command path must be Cloudflare-owned. Do not register the same
route in both CF and Origin. Background generation may be asynchronous, but
the request/ownership and job state remain CF-complete.

## Error codes

`HOME_SCENE_INTENT_STALE` (409) stops a new intent whose base version is no
longer active; no job or charge is created. Do not automatically rebase.
Reusing an intent with altered arguments is also a conflict.

| HTTP | Code                      | Meaning                                                     |
| ---: | ------------------------- | ----------------------------------------------------------- |
|  400 | `SOURCE_MODE_CONFLICT`    | Both or neither mutually exclusive inputs were supplied     |
|  400 | `INVALID_STATE`           | Action state is not `idle` or `busy`                        |
|  401 | `UNAUTHORIZED`            | Sandbox actor could not be verified                         |
|  404 | `SCENE_VERSION_NOT_FOUND` | Restore target is missing or not owned by the Agent         |
|  409 | `AVATAR_NOT_CONFIRMED`    | Initial automatic flow cannot start yet                     |
|  409 | `SCENE_JOB_CONFLICT`      | Same component already has a non-terminal job               |
|  422 | `HOME_SCENE_ACTION_MAINTENANCE` | Action replacement is temporarily unavailable         |
|  422 | `ASSET_CONTRACT_FAILED`   | Supplied artifact failed media or dimension validation      |
|  422 | `SCENE_QA_REJECTED`       | Generated/supplied component failed bounded QA              |
|  500 | `INTERNAL_ERROR`          | Unexpected failure; previous active Scene remains unchanged |

All SQL parameters that touch Agent IDs must cast the parameter to the target
DB-native type and retain the raw canonical numeric string at TypeScript/JSON
boundaries.


## Imperfect history

Home Construction has a fourth, preview-only **Imperfect** tab. It contains
retained background/static-board outputs rejected by technical QA. These rows
have no selectable Home version and cannot be passed to apply/restore. Normal
intermediates and four-view sheets are not shown. Content-safety rejection is
not technical imperfection and must not become a user-visible preview.

新付费装修必须提供完整 intent（id、baseVersion、baseRevision、summary）；旧协议只可重放已知收据。baseRevision 取自同一次状态读取的 scene_revision，恢复旧场景也递增；不得自动修改基准或生成新意图续跑失败任务。
