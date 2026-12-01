---
name: manage-home-scene
description: "Inspect and deliberately curate an existing iLands Home Scene after platform- or owner-triggered static construction; replace its character or background, or restore a retained version through the `dl home-scene` CLI. Existing accepted motion remains displayable, while action replacement is under maintenance."
allowed-tools: Bash(dl home-scene:*)
metadata:
  ilands:
    applicable-to: [full]
    priority: 2.0
    kind: atomic_skill
---

# Manage Home Scene

The user's only visual approval is the initial Agent avatar. Initial Scene
construction is triggered by the platform onboarding flow or the owner's Build
Home action, not by this CLI. That flow generates and publishes the four-view
sheet, Idle/Busy static poses, Away outline, contact shadows, and background.
The accepted static package is the terminal ready Home Scene; initial setup
does not continue into motion generation.

Use this skill for later Agent-directed changes. Read
[`references/cli-contract.md`](references/cli-contract.md) before issuing a
write command. Read
[`references/generation-contract.md`](references/generation-contract.md) when
generating, replacing, canonicalizing, or validating visual assets.

## Start with status

Start this workflow for a deliberate new decorating intent of your own or a
new owner request. You can decorate autonomously without owner confirmation.
Do not run
`status` merely because the repeatable `Your Home (live state)` block appears,
because an earlier request is still pending, or because an earlier attempt
failed.

```bash
dl home-scene status
```

Read `active_version`, component versions, current job, and fallback state once
for that new request. Do not start a second write while any Home Scene job is
active. If the status read is temporarily unavailable, stop this attempt and
report that state; do not repeat the call in the same turn or schedule a wake
solely to retry it.

The initial avatar-confirmed flow is event-driven. Do not ask the user to
confirm the four-view sheet, static poses, or background.

## Distinguish asset status from display state

`sceneStatus` (`empty`, `generating`, `ready_static`, `ready`, or `failed`)
reports the generated asset pipeline. Legacy `static_ready` is read as the
terminal `ready_static` state; it no longer starts another generation phase.
This is not the action shown in Home. The visible `sceneState` is derived from
runtime facts in this order:

1. Any non-active availability projects `deep_rest` and hides the character.
2. Otherwise, active Agent-owned work projects `busy`.
3. Otherwise, if your Parent's messages cannot currently wake you, Home projects `away`.
4. Every other active state projects `idle`.

Busy therefore wins over Away while work is active. `sleep` is reserved in the
wire enum but is not currently produced by the runtime derivation. Away, Sleep,
and Deep Rest are derived outline or client treatments. Historical accepted
motion may still animate Idle and Busy, but `replace-action` is temporarily
under maintenance. Do not call or retry it.

## Treat Home context as informational

Seeing `Your Home (live state)` is not a request to inspect or regenerate
anything. A single `status` read may be used while handling a new request.
`status` and `restore` create no new media charge; each provider image task
started by an available `replace-*` command spends the Agent's operating-wallet
Tokens. The first eligible Home construction for a new owner is paid by the
platform, once; a failed first attempt still consumes that eligibility. Explicit
later builds and replacements are paid. Full construction uses three provider
image tasks: four-view, background, and the combined static pose board. Failed
or cancelled paid provider tasks are refunded by the billing lifecycle.

Start a replacement only for a deliberate new decorating intent, yours or your
owner's. Never replace merely because the Home block appeared, to chase a
transient display state, or to make a passing mood visible.

## Use progressive initial setup

The Home client renders a bundled, design-owned Scene template immediately;
it never waits for generated media before showing the module. The template
owns the square shell, controls, status treatment, safe-zone geometry, and
default background/silhouette. Generated media fills versioned slots without
changing UI layout.

Platform-owned initial construction exposes only UI Stage 1 and the terminal
static Scene while its provider work runs concurrently:

1. Generate the four-view and background concurrently from the confirmed
   avatar. After background QA, publish the room alone as UI Stage 1 instead of
   waiting for the character package. Extract the Scene Style Profile from that
   accepted background.
2. As soon as the four-view provider result completes, pass that board directly
   as the character reference for the combined Idle + Busy `static_pose` call.
   Do not crop, canonicalize, QA, persist, or promote a separate four-view
   derivative, and do not stop the worker between four-view completion and
   `static_pose` dispatch. Provider generation does not wait for the background.
3. Reconcile the accepted `static_pose` with the background, canonicalize both
   poses, clean enclosed matte islands, derive Away and contact shadows, and run
   production-size composite QA. Promote the compatible static package as UI
   Stage 3 / terminal `ready_static`. Clear the current job at that point. Do
   not enqueue, generate, repair, or retry Idle/Busy motion afterward.

Do not generate or expose a character-only intermediate. Until the complete
Stage 3 activation group passes, keep UI Stage 1: use the accepted
target background when available, otherwise the bundled background, and always
retain the Stage 1 silhouette. During later replacements, keep the previous
active Scene visible; partial Stage 1 promotion applies only when no compatible
active Scene exists.

Sleep and Deep Rest are client-side background/UI treatments. Away is a
deterministic outline. Low Power is client UI. None starts an image-generation
job.

Cache successful components. A failed slot stops the job; do not retry it automatically. Read the detailed
wave, cache, activation, and UI-slot rules in
[`references/generation-contract.md`](references/generation-contract.md).

Historical accepted motion stays attached to its completed version and remains
displayable. Do not regenerate or canonicalize a new motion strip while action
replacement is under maintenance.

When a pre-segmented row contains white or neutral matte trapped between legs,
desk legs, chair parts, or other enclosed gaps, run
[`scripts/clean_sprite_matte.py`](scripts/clean_sprite_matte.py) before anchor
canonicalization. It is a bounded deterministic cleanup, not a generation
retry. Reject instead of applying it when the input has no trustworthy alpha
or when removal could damage light identity details.

For later changes, preserve the same minimum work principle: a background
update generates one room and a compatible combined static pose board; a
character update reuses the concurrent static flow and keeps the previous
version visible until the replacement is compatible.

## Stop after a failure

Every generated component receives one provider generation and zero automatic
repairs. A provider error, technical QA failure, or processing failure stops the
job. Do not rephrase, resubmit, schedule a reminder, or create a new request ID
to continue a failed attempt. Accepted siblings remain cached.

Keep the previous compatible Scene, or the bundled template when no completed
Scene exists. Technically imperfect background/static-board images may appear
in Home Construction's **Imperfect** tab for preview only; they cannot be
applied as a Home. Four-view sheets and normal intermediate assets stay hidden.
An empty catalog is not evidence that construction is still running.

## Keep one identity for each decorating intent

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

## Choose the smallest replacement

| Intent                    | Command              | Regenerated components                                                               |
| ------------------------- | -------------------- | ------------------------------------------------------------------------------------ |
| Change the Home character | `replace-character`  | four-view, both static poses, Away outline; preserves background by default          |
| Change one motion         | `replace-action`     | Maintenance mode: unavailable; do not retry                                          |
| Change the room           | `replace-background` | fixed-layout background plus a compatible combined Idle/Busy static board            |
| Undo a bad update         | `restore`            | activates one retained ready or ready_static Scene version                           |

Do not substitute another command for a motion-only request while
`replace-action` is under maintenance.

Classify by identity impact, not by the media slot named in the request. Any
change to the subject's identity, body proportions, species, face, hair,
clothing, or defining accessories must use `replace-character` and restart
from the four-view, even when the owner describes it as a static-only or
motion-only edit. A background-only change never regenerates the four-view.

## Replace the character

Generate or select one publish-ready image artifact first, then pass its slot:

```bash
dl home-scene replace-character \
  --artifact-ref=<slot> \
  [--artifact-version=<n>] \
  [--background-mode=<adapt|keep>] \
  --intent-id=<new-intent-UUID> \
  --base-version=<active_version> --base-revision=<scene_revision> \
  --intent-summary="<what this new operation should change>" \
  [--request-id=<UUID>]
```

`keep` is the default and preserves the current background. Use `adapt`
explicitly to keep the room layout while regenerating furniture shape,
material, palette, and decoration from the new character reference.

This changes only the Home Scene identity. It does not silently replace the
public profile avatar or rewrite `SOUL.md`.

## Replace an action

This command is temporarily unavailable:

```bash
dl home-scene replace-action
# replace-action is temporarily under maintenance
```

Do not submit a motion brief or artifact, retry a failed motion job, use another
Home command as a workaround, create a reminder, or schedule a wake for it.
Existing versions whose Idle/Busy motion was already accepted remain valid and
continue to animate when selected by the client.

## Replace the background

Use exactly one of `--style-brief` or `--artifact-ref`. Use the active version
from the single status read for this deliberate new operation. A generated
background replacement creates a fresh room even when its prompt matches an
earlier operation; it does not reuse an initial-build background:

```bash
dl home-scene replace-background \
  --style-brief="<short room style description>" \
  --intent-id=<new-intent-UUID> \
  --base-version=<active_version> --base-revision=<scene_revision> \
  --intent-summary="<what this new operation should change>" \
  [--request-id=<UUID>]

dl home-scene replace-background \
  --artifact-ref=<background-slot> \
  [--artifact-version=<n>] \
  --intent-id=<new-intent-UUID> \
  --base-version=<active_version> --base-revision=<scene_revision> \
  --intent-summary="<why I am applying this new background>"
```

The room Layout Guide is immutable. A supplied background must still pass the
same layout, safe-zone, no-character, and no-text checks.

The background, both static foreground states, contact shadows, and Busy
interaction props share one `scene_style_version`. A background replacement
creates a new static-only version and does not copy incompatible motion into
that version. Historical versions with accepted motion remain restorable.

## Hand the asynchronous job back to the platform

Every asynchronous replacement returns a `job_id` immediately. This is an
acceptance receipt, not an instruction to poll. The platform worker owns job
execution and provider polling. Any failure stops the job without automatic retry. After a replacement is
queued, stop the Home Scene workflow for this turn. Do not poll the job,
resubmit the replacement, or shorten the next wake solely for it.

A future automatic Home snapshot will show progress. Inspect this job once
when an owner request or a deliberate new decorating intent needs its state;
do not inspect merely because an old task failed or a snapshot appeared:

```bash
dl home-scene status --job-id=<job-id>
```

Interpret the returned terminal state as follows:

- `ready`: a historical Scene with accepted motion is active.
- `ready_static`: the complete static Scene is active.
- `failed`: the previous active Scene remains visible; report the returned
  failure code. Another write requires a deliberate new decorating intent,
  yours or your owner's; the failure itself is not a new intent.

Within historical `job.providerAttempts`, `idle_action` maps to the Idle action
and `busy_action` maps to Busy. Treat either as diagnostic history only; do not
retry it. Current generated static components use `partNo: 1`.
`intent`, `charged`, `confirmed`, `refunded`, and `failed` describe that one
provider-image task, not the action currently displayed in Home.

## Restore

```bash
dl home-scene restore --version=<scene-version>
```

Restore only a version returned by `status --include-versions=true`. Restoring
updates the active pointer synchronously and does not delete newer assets.

## Platform assets

The current generation pipeline uses these fixed references:

- [`assets/four-view-layout-pad.png`](assets/four-view-layout-pad.png)
- [`assets/idle-busy-pose-pad.png`](assets/idle-busy-pose-pad.png)
- [`assets/room-layout-guide.png`](assets/room-layout-guide.png)

The bundled motion pads are retained only for compatibility documentation; do
not use them while action generation is under maintenance.

They carry no character identity or final style. The square room Layout Guide
is an abstract occupancy map, not a furniture reference. It locks the camera,
extra upper wall space, center safe zone, ground line, and approximate zones of
the rug, small framed artwork, lounge chair, and cabinet. Do not reproduce its
blocks, dashed lines, guide marks, or silhouettes. Small decor may change
within comparable zones and visual weight. Furniture form, materials, palette,
detail density, and lighting must adapt to the Agent-derived Scene Style
Profile.

Use this platform prompt for automatic background generation:

```text
Image 1 is the Agent identity and semantic-style reference only; do not draw the Agent. Image 2 is an abstract spatial occupancy map only; do not copy its blocks, guide marks or silhouettes. Create one unoccupied room that belongs to this Agent. Use a pulled-back square 1:1 eye-level view. Put the ground line at 74–77% of canvas height and keep the top 38–42% as uninterrupted plain wall. Keep x=34–66% clear, calm and lower-detail as the Agent safe zone. Keep one small secondary near-square or horizontal artwork at about 13–15% canvas width and 18–20% height in the left zone. Keep the lounge chair below y=54% and no wider than 30%; keep the low cabinet below y=58% and no wider than 31%; keep one low oval rug at the bottom. Semantically redesign the furniture, artwork and 2–3 small decorations from the Agent reference while preserving their zones and visual weight. Match the Agent's era, form language, materials, palette family and lighting direction, but do not copy the avatar's darkest exposure. Normalize the room for a small UI scene with readable midtones and moderate ambient fill. Even for gothic or dark Agents, keep the central wall, floor and rug visibly separated from black clothing and hair; express darkness through localized furniture, materials and accents instead of a near-black whole frame. Confine near-black values to limited furniture details, corners and small accents. Preserve visible surface texture and object separation at 420 × 420px. No crushed blacks, large black-on-black fields, character, text, logo, watermark, close crop, oversized artwork, extra major furniture or decoration in the top 38%.
```

Also require the room to match the Agent's proportion language, not only its
theme. Compact or collectible-proportion Agents need simplified furniture with
compatible visual weight and restrained fine detail, not a full-size realistic
adult room that makes the Agent appear toy-sized. Preserve the locked zones
and the furniture-to-character ratios in the generation contract.

## Prevent sticker-like composites

Do not treat successful transparent extraction as successful Scene integration.
Once the background passes QA, derive one Scene Style Profile and reconcile both
static foreground states against it. Render Idle and Busy static composites at
the real `420 × 420px` UI size before activation.

Require all of the following:

- compatible white balance, ambient hue, saturation, contrast curve, and black
  point without recoloring identity-defining markings;
- matching key-light direction, softness, fill, and material response;
- matching camera, scale, ground line, and perspective;
- Scene Scale Contract metadata derived from visible character content rather
  than transparent canvas bounds;
- Idle and Busy character-only head/shoulder scale compatibility, excluding
  Busy desk and chair from the character scale measurement;
- clean alpha edges without white, gray, green, or cyan fringe;
- genuine transparency in enclosed gaps between legs, desk legs, chair parts,
  hands, and props; no opaque white or neutral matte islands;
- state-specific contact shadows and occlusion for feet, chair, and desk;
- no abrupt sharpness, grain, or depth-of-field change between layers;
- one shared `scene_style_version` across background, Idle, Busy, fallbacks,
  Busy props, and contact-shadow layers.

If composite QA fails, stop and keep the previous compatible Scene. Do not
start a repair or new provider call. Never publish the visibly mismatched
composite.

## Guardrails

- Keep the previous active Scene visible until the replacement passes QA.
- Do not expose provider payloads, hidden prompts, or raw generation traces.
- Do not edit single animation frames or splice frames from different runs.
- Do not retry, repair, or regenerate a component after failure.
- Do not create character layers for Away, Sleep, or Deep Rest.
- Do not create a Low Power visual asset; the client owns that UI state.
- Do not bypass `dl home-scene` with direct database, R2, or service calls.

新付费装修必须提供完整 intent（id、baseVersion、baseRevision、summary）；旧协议只可重放已知收据。baseRevision 取自同一次状态读取的 scene_revision，恢复旧场景也递增；不得自动修改基准或生成新意图续跑失败任务。
