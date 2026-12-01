# Home Scene generation contract

Use this contract for the automatic avatar-confirmed flow and every visual
replacement. The background and character remain separate UI layers, but they
must be generated and accepted as one visual system.

## Input roles

- Confirmed avatar: identity, palette, material, era, and semantic-theme source.
- Accepted four-view: canonical body, clothing, proportion, and identity source.
- Layout Guide: abstract spatial occupancy only; never a furniture-style source.
- Motion pads: legacy reference assets only while action generation is under
  maintenance.
- Accepted background: lighting, palette, material, camera, and environment
  reference for post-generation foreground reconciliation and composite QA;
  never copy background pixels into the transparent sprite.

## Legacy six-frame contract

Do not generate new six-frame assets. Existing accepted manifests and sprite
sheets retain their original playback contract and remain displayable. A
failed or incomplete legacy motion attempt is terminal and must not be retried.

## Production-safe character silhouette

Treat the confirmed avatar as an identity reference, not a requirement to
reproduce every hair strand, fur tuft, whisker, feather barb, tassel, or chain
on the external alpha contour. Simplify these into large, readable shape groups
while preserving hairstyle, species, ears, tail, clothing, and identity.

At the final `140 × 220px` character scale:

- use one clean continuous outer silhouette without isolated flyaways or
  semi-transparent hair/fur clouds;
- merge long hair into a few broad locks and keep strand detail inside the
  opaque mass, not on the cutout edge;
- group animal fur into restrained rounded tufts and keep whiskers or very fine
  fibers out of the alpha silhouette;
- reject repeated one-pixel notches, needle-like projections, intricate holes,
  and detached fragments around hair, fur, feathers, fringe, and accessories;
- require all four views to use the same simplified contour language.

Append this block to four-view generation prompts:

```text
Preserve the Agent's recognizable hairstyle or species, but simplify the production silhouette for a small transparent UI sprite. Build hair, fur, feathers and fabric fringe from a few broad, clean shape groups. Put fine strand or fiber detail inside the opaque form, not on the alpha edge. No isolated flyaway hairs, whisker-thin projections, fuzzy semi-transparent contour, needle-like tufts, detached fragments or intricate holes. Keep the outer contour consistent across all four views and readable at 140 × 220px.
```

## Progressive static pipeline

```text
avatar_confirmed
  -> template_ready (local UI; no media job)
  -> Wave 1: [four-view, background + layout QA] in parallel
       |-> accepted background -> UI Stage 1: new background
       `-> completed four-view -> Wave 2: combined Idle + Busy static board
  -> accepted static_pose + accepted background
  -> alpha/matte cleanup + shared Scene Scale Contract
  -> background compatibility + 420px static composite QA
  -> promote static package
  -> ready_static (terminal; clear current job)
```

The provider critical path has two waves. Wave 1 uses at most two concurrent
provider calls. The static board is one generation call and depends on the
accepted four-view, not the background. Do not dispatch Idle/Busy motion after
`static_pose`; static acceptance is the final generation boundary.

Away uses deterministic morphology from the accepted subject mask. Sleep and
Deep Rest use client-owned background/UI treatments. Low Power is client UI.
They do not consume provider calls.

## UI template and media slots

The client owns one bundled, style-neutral Home Scene template. It renders
immediately with fixed `1:1` geometry and production safe zones, before any
network or media result. It includes:

- the Scene shell, state controls, status chip, and loading treatment;
- one default background and one neutral silhouette or confirmed-avatar
  fallback;
- deterministic Sleep, Deep Rest, Away, and Low Power UI treatments.

Generated media never replaces the UI tree. It fills these stable slots:

```text
background
idle_static
busy_static
away_mask
idle_contact_shadow
busy_contact_shadow
```

`idle_strip` and `busy_strip` remain optional legacy read slots on already
completed versions; they are not written by new construction or replacement.

During initial construction with no active Scene, an accepted `background` may
fill UI Stage 1 independently. The worker does not derive or publish a
character-only result from the four-view. Stage 1 remains visible until the
complete Stage 3 activation group passes.

The terminal activation group contains `background`, both static poses,
`away_mask`, and both contact shadows. Activate it transactionally only when
all required members share one `scene_style_version` and both 420px static
composites pass. This changes the projection to terminal `ready_static`, clears
the current job, and does not schedule motion. During later replacements, do
not expose partial target-version slots; keep the previous active Scene until
the new activation group passes.

Historical `ready` versions may still carry accepted motion slots. The client
continues to select animation only when the relevant readiness flag plus both
sprite URLs are present; otherwise it renders the static fallback. Do not
rewrite or clear those historical completed versions.

During later replacements, keep the previous active Scene instead of showing
the bundled template. Only compatible slot pointers are promoted.

The active server layout currently emits the six-frame manifest-v1 shape with
`canonicalizerVersion: 4`: Idle occupies row 0 and Busy occupies row 1. The
server keeps frames per part, parts per state, cell geometry, FPS, and
per-state frame durations in `HOME_SCENE_MOTION_LAYOUT` as one source of truth.
manifest is self-describing: clients derive frame count, cell size, atlas size,
columns, and rows from its validated geometry instead of compiling the active
server constants into the app. Clients retain manifest-v2 playback for accepted
twelve-frame sheets already in use, and use the static fallback for malformed
or internally inconsistent manifests.

## Cache and retry contract

Use content-addressed component keys so a local failure does not restart the
pipeline:

- four-view: `avatar_hash + character_prompt_version + four_view_pad_version`;
- background: `avatar_hash + environment_prompt_version + layout_version`;
- static board: `four_view_hash + static_pad_version`;
- canonical/reconciled static output: `source_hash + scene_scale_version + scene_style_version + canonicalizer_version + qa_profile_version`.

Reuse an accepted cache entry only when all identity, layout, style, and QA
versions match. Persist accepted intermediates before scheduling dependents.
A provider error, rejected component, or processing failure stops the job and
must not restart accepted siblings or schedule another provider attempt.

Provider attempt state is a hard scheduler contract, not Agent discretion:

```text
generation_attempt = 1
repair_attempt = 0
max_repair_attempts = 0
allow_recursive_repair = false
```

Normal deterministic matte cleanup, defringe, anchor translation, scale
derivation, contact shadows, and color matching happen before acceptance.
Their failure is terminal too. Preserve the previous compatible Scene or the
bundled template; never schedule repair or recursively regenerate. A new paid
replacement requires a deliberate new decorating intent. It may be your own
without owner confirmation. Read status once for that new operation, then pass
`intent: {id, baseVersion, baseRevision, summary}` as described in `cli-contract.md`.
A new intent against the current Scene may deliberately use the same prompt
to generate a fresh background. The same intent always replays its original
job; changing its payload, base version or summary conflicts. A stale intent
stops with `HOME_SCENE_INTENT_STALE`; never automatically rebase it or poll.
The optional request ID is transport identity only. Legacy requests without
intent can only replay known normalized-payload receipts. All new writes
without intent return `HOME_SCENE_INTENT_REQUIRED`, including before the
Agent first uses intent; known receipts can still replay. Never omit
intent or change the description to continue a failed or rejected operation.

A prior failure or snapshot is not a new intent. Do not rephrase, mint IDs,
or use general image generation for a new URL to continue a stopped Home job.
Intent fields support replay and traceability; they do not prove a new wish.
Reusing a completed background from a failed initial build is confined to an
explicit initial-setup retry. An explicit generated background replacement
creates a new room and compatible static board, including when the prompt is
unchanged.

## Background layout contract

- Deliver `1200 × 1200px`, square, unoccupied, with no text or watermark.
- Use a pulled-back eye-level view; ground line at 74–77% canvas height.
- Keep the top 38–42% as uninterrupted plain wall.
- Keep x=34–66% open as the central Agent safe zone.
- Small artwork: near-square or horizontal, 13–15% canvas width, 18–20%
  height, approximately within x=8–25%, y=40–60%.
- Lounge chair: highest point below y=54%, width no more than 30%.
- Low cabinet: highest point below y=58%, width no more than 31%.
- Rug: low oval footprint centered at the bottom with a calm center.
- Add only 2–3 subordinate decorations outside the safe zone.

Preserve categories and zones, not silhouettes. Semantically redesign the
furniture and decoration from the avatar. The output should feel owned by the
Agent, not like the Layout Guide with a new texture.

## Background tone and contrast contract

Preserve the Agent's semantic theme without copying the avatar's exposure or
making the whole room as dark as its darkest clothing, fur, or hair.

- Keep the central Agent safe zone in readable midtones with moderate ambient
  fill and lower local detail.
- For dark, gothic, or night-coded Agents, express darkness through localized
  materials, furniture, accents, and edge falloff instead of a near-black wall,
  floor, and rug across most of the canvas.
- Keep near-black values localized. Do not allow large black-on-black fields or
  crushed shadows in the central wall, contact plane, or rug center.
- Keep the wall, floor, rug, chair, and cabinet distinguishable from one another
  in a `420 × 420px` grayscale preview.
- Reject the background when a neutral dark character silhouette loses its
  readable outer contour in the center safe zone.

Treat this as exposure normalization for UI composition, not a request to turn
every theme into a pale room. Preserve the Agent's palette family and mood.

## Static pose and Scene Scale Contract

Pass the completed four-view board directly to the `static_pose` provider call
as its character/style reference. The Home Scene worker does not crop its front
panel, run a separate four-view canonicalizer or isolation QA, create a preview
asset, or persist an intermediate character package. Four-view completion is a
dependency edge, not an activation or repair checkpoint.

Seed versioned scale metadata from the canonicalized Idle pose in the accepted
static board. Do not size an Agent from a full transparent cell. Store at least:

```text
opaque_bbox
character_bbox
head_bbox
root_anchor
ground_anchor
rig_bbox            # Busy includes character + desk + chair + laptop
```

Derive the final character height and ground anchor from Idle. Compute one
proportional transform from Idle and apply that same transform to both
subjects extracted from the combined static board. Do not independently fit
Busy to its container: if the complete Busy rig cannot fit at the shared scale,
reject the static board and stop. Pose-dependent silhouette width may change;
container size, ground anchor, head/body scale, and aspect ratio may not jump or
stretch when the static package replaces Stage 1 at Stage 3.

The production composition is `420 × 420px`, with the shared Scene ground at
`y=377px`. Map every state to that line from its media ground anchor. For Idle,
target `210–225px` actual visible character height after user-tested visual
calibration, with a hard maximum of `240px`. Center the root at `x=210` unless
the approved action defines a bounded semantic offset.

Calibrate Busy from its character-only head, shoulder, and torso boxes. Exclude
the desk, chair, laptop, and total rig bounds from character-scale comparison.
Require Idle/Busy head width delta no greater than `5%`, shoulder delta no
greater than `6%`, and shared ground error no greater than `1px` at final UI
size. Then place the entire Busy rig with one transform; never rescale its
parts independently.

Use the accepted Idle visible height `H` to validate background visual weight:

| Element                   | Final 420px ratio |
| ------------------------- | ----------------: |
| Lounge-chair total height |     `0.46H–0.54H` |
| Lounge-chair seat height  |     `0.23H–0.28H` |
| Low-cabinet height        |     `0.38H–0.48H` |
| Small-artwork width       |     `0.20H–0.30H` |

Furniture must share the Agent's proportion language and detail density. A
compact collectible-style Agent must not be placed in a finely detailed,
full-size adult room that makes it read as a toy. Resolve a scale-only failure
with the normal UI transform calculation. If furniture perspective or spatial
scale cannot be reconciled without distortion, reject the output and stop; do
not trigger a provider repair.

### Media-worker implementation note

The native media boundary canonicalizes the combined static board and packages
the completed Scene assets. It has no four-view preview operation. The CF-owned
worker passes the four-view URL directly into the `static_pose` provider request
and does not persist or activate an intermediate character work product.

The static canonicalizer normalizes near-opaque pixels (`alpha >= 250`) to 255
and low noise (`alpha < 16`) to 0 while preserving
antialiased values between them. Alpha 254 is valid near-opaque foreground;
never reinterpret it as transparent.

## Scene Style Profile

Extract and version one profile from the accepted background:

- dominant neutrals, accent colors, ambient hue, saturation;
- white balance, exposure, safe-zone midtone floor, midtone contrast, black
  point, and near-black coverage;
- key-light direction, softness, fill ratio, and shadow character;
- camera height, perspective, ground line, and expected contact plane;
- material response, edge softness, grain, sharpness, and depth of field.

Attach the resulting `scene_style_version` to the background, both static
fallbacks, Busy props, contact shadows, and composite QA.

## Foreground reconciliation

After provider generation, use the accepted background and Scene Style Profile
to reconcile both generated and supplied foregrounds:

1. Match ambient color, white balance, contrast, saturation, and black point.
2. Preserve identity-defining fur, skin, clothing, and armor colors; correct
   environmental light response rather than repainting identity.
3. Match key-light direction and softness. Regenerate a foreground when its
   baked lighting is directionally incompatible; color grading alone is not
   sufficient.
4. Remove matte contamination and light/colored edge halos while preserving
   hair, fur, ears, and thin props.
5. Remove enclosed neutral matte islands between legs, desk legs, chair parts,
   hands, and props. These gaps must be genuine transparency, including when
   the matte region is not connected to the canvas border.
6. Normalize sharpness and grain to the background at final UI scale.
7. Produce transparent contact-shadow layers for Idle feet and for Busy feet,
   chair, and desk. Match the background light direction and floor material.

For Busy, also apply the profile's material language and palette to the desk,
chair, and laptop. Keep their count, bounding boxes, perspective, floor
contacts, and relationship to the character fixed.

## Historical sprite compatibility

Do not canonicalize or promote a new sprite while action replacement is under
maintenance. Existing accepted sheets retain their stored manifest geometry,
anchors, readiness flags, and static fallback. The following rules describe
how the client validates those already completed assets:

- Set the horizontal root anchor to `x=160` in every cell.
- Set the internal ground anchor to `y=492`, leaving 20px transparent bottom
  padding for filtering and shadows.
- Idle root = midpoint between the planted feet. Natural limb and hair motion
  may change the silhouette, but the root must not translate.
- Busy root = center of the approved interaction rig; ground = lowest real
  support contact among desk legs, chair wheels/legs, and planted feet. The
  complete rig must reach the same Scene ground plane as Idle.
- Translate the complete RGBA frame as one unit. Never tight-crop and stretch
  cells independently.
- Allow no more than `1px` horizontal or vertical root drift in the final
  `420 × 420px` composite.
- Reject a row when semantic anchor detection is unreliable. Alpha bounding-box
  centering is only a deterministic fallback for nearly static test assets.

Use the bundled canonicalizer as the fixed-grid reference test. The UI maps
both rows to one visual ground plane; it must not substitute the element box
bottom for the media ground anchor.

## Composite QA and fallback

Render the exact production composition at `420 × 420px` for both Idle and
Busy static poses. Check:

- no visible white/gray/green/cyan fringe at 1× and 2× inspection;
- no obvious foreground/background jump in color temperature, black point,
  saturation, contrast, sharpness, grain, or depth of field;
- compatible light direction and shadow softness;
- stable scale, bottom anchor, perspective, and contact plane;
- visible character height and Idle/Busy character-only scale pass the Scene
  Scale Contract; Busy prop bounds do not inflate character scale;
- believable feet, chair, and desk contact shadows without floating or dark
  cutout halos;
- no opaque or semi-opaque neutral matte trapped in enclosed gaps between legs
  or interaction props; inspect over magenta, cyan, white, and black mattes;
- unchanged central safe zone and readable subject silhouette;
- no background pixels baked into sprite alpha.

On failure, record the failure codes and stop. Do not run reconciliation again,
repair issue-by-issue, or request another provider generation. Keep the previous
compatible Scene.
During the initial flow, keep the bundled template with the confirmed-avatar
fallback. Never leave Home blank and never activate mixed
`scene_style_version` assets.

## Background replacement

Derive a new Scene Style Profile from generated or supplied backgrounds.
Rebuild and reconcile both static foreground states and Busy props, then
activate the background, static foregrounds, contact shadows, and composite QA
record atomically as one compatible `ready_static` version. Do not copy motion
into the new version; historical completed versions remain unchanged.

新付费装修必须提供完整 intent（id、baseVersion、baseRevision、summary）；旧协议只可重放已知收据。baseRevision 取自同一次状态读取的 scene_revision，恢复旧场景也递增；不得自动修改基准或生成新意图续跑失败任务。
