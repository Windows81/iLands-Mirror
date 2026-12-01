---
name: create-skill
description: >-
  Authors or updates a reusable skill source package for the current Pi
  runtime. Use when a developer or Agent needs to codify a recurring workflow,
  adapt an existing skill, or formalize an artifact-backed methodology into
  checked source files. Produces verified skill authoring artifacts and a
  promoted source package manifest, then publishes it to the skill-mp
  marketplace when write access is available. Do NOT use for one-off prompts or
  to encode approval, runtime reload, or budget policy that belongs in system
  prompt or runtime configuration.
allowed-tools: Read(*) Write(*) Edit(*) Bash(dl artifact:*) Bash(skill-mp:*)
compatibility: "Pi-safe source authoring workflow. Skill discovery + distribution go through the skill-mp marketplace CLI (search / load / publish / version); the legacy in-process dl skill / ilands skill-* authoring commands are retired and must not be called."
metadata:
  ilands:
    applicable-to: [full]
    priority: 2.0
    kind: composition_skill
artifact-contract: schemas/artifact_contract.json
---

# Create Skill

This skill owns "the phase orchestration of authoring a new skill / what
artifact each step must produce / artifact-protocol compliance". The exact
flags / JSONPath-lite op set / `--contract` usage of `dl artifact write` /
`finalize` / `patch-json` are **authoritative in `dl artifact write --help` /
`dl artifact finalize --help` / `dl artifact patch-json --help`**. This
SKILL.md no longer maintains artifact CLI templates.

## What This Skill Owns

- reusable skill source authoring
- artifact-backed intent and structure records
- source package manifesting
- static validation and completion semantics

## What This Skill Does Not Own

- runtime reload or activation of newly written source files
- publish policy
- approval density or checkpoint policy
- budget governance
- generic pause / resume mechanics

Those are runtime or system-prompt concerns. A skill source package is complete
when its source files and validation artifacts satisfy this contract.

## Artifact CLI Primer

This skill involves:

- `dl artifact write` — write a slot
- `dl artifact finalize` — `--mode=verify` validates persistence;
  `--mode=verify_and_promote` lifts the terminal slot to a canonical promoted
  snapshot
- `dl artifact patch-json` — incremental structural update to an existing JSON slot
- `dl artifact read` / `list` / `diff` — read / list / compare

Before any artifact call, run the matching `--help` to confirm current legal
flags / JSONPath-lite ops / whether `--contract` is needed.

## Required Bootstrap

Before writing any artifact, read from this same skill directory:

1. `schemas/artifact_contract.json` and carry its exact absolute path forward
   as `ARTIFACT_CONTRACT_PATH`.
2. The schema and minimum template for the slot you are about to write.
3. Any referenced methodology document needed for the current phase.

All `dl artifact write` / `finalize` / `validate` calls must carry
`--contract='<ARTIFACT_CONTRACT_PATH>'`. `patch-json` **does not accept**
`--contract`; the patched slot becomes a draft, so the next non-read action
must be a contract-backed `finalize`.

## Artifact CLI Rules (decision surface, complementary to `--help`)

These are workflow-layer rules that `--help` will not explain for you:

- `--content` is always a string; JSON must be serialized first.
- Use `write` for first write or full replacement; `patch-json` for incremental
  edits.
- `patch-json` is JSONPath-lite, **not RFC 6902**. Paths are `field` /
  `nested.field` / `items[0].field`, not `/field`. Supported ops are only
  `set` / `merge` / `append` / `delete`. Exact syntax is authoritative in
  `dl artifact patch-json --help`.
- After `patch-json`, the next non-read action must be `finalize`, with a
  contract path.
- After a successful `write`, the next non-read action must be `finalize` on
  the same slot.
- CLI verification / promotion is only persistence + validation — **not user
  acceptance**. Accept / revise handoff belongs to the outer runtime policy.
- Without tool-result evidence from the current run, do not claim a slot was
  written / verified / promoted / complete.

## Skill Distribution via skill-mp

The legacy in-process authoring commands (`dl skill draft/compile/activate/fork`
and the `ilands skill-*` lifecycle) are **retired** — do not call them. Skill
discovery and distribution go entirely through the `skill-mp` marketplace CLI:

- `skill-mp search "<need>"` — find an existing skill before authoring
- `skill-mp load <name>` — install a marketplace skill into the sandbox
- `skill-mp publish` — publish the authored package to the marketplace (writes to
  the iLands channel; requires marketplace write access)
- `skill-mp info <name>` / `skill-mp version <name>` — inspect metadata / versions

Author and validate source files directly (Phases 1–4), then publish with
`skill-mp publish` (Phase 6). The *policy* of whether the agent may publish is
runtime-governed; this skill owns the mechanical authoring + publish flow only.

## Artifact Flow

```text
skill_brief
  -> skill_structure
    -> skill_source_package (verified)
      -> skill_validation_report
        -> skill_source_package (promoted)
```

Completion requires:

- `slot_verified(skill_brief)`
- `slot_verified(skill_structure)`
- `slot_verified(skill_validation_report)`
- `skill_validation_report.status` is `pass` or `warn`
- `slot_promoted(skill_source_package)`

## Phase Map

| Phase | Freedom level | Output |
| --- | --- | --- |
| 0 | medium | existing-skill source review |
| 1 | high | `skill_brief` |
| 2 | medium | `skill_structure` |
| 3 | medium | source files and `skill_source_package` |
| 4 | low | `skill_validation_report` |
| 5 | medium | representative verification notes |
| 6 | low | marketplace publish (`skill-mp publish`) |

## Phase 0: Prerequisite Check

Before authoring, search the skill marketplace for an existing skill that
already covers the need:

```bash
skill-mp search "<one-line description of the recurring need>" --limit 5 --format json
```

If a close match exists, `skill-mp load <name>` and inspect its source instead of
authoring from nothing. Use marketplace search + source inspection, never the
retired `dl skill` / `ilands skill-*` authoring commands.

- If an existing skill is close, adapt that source package instead of starting
  from nothing.
- If the need is one-off, write inline methodology instead of a new skill.
- If the workflow boundary is still fuzzy, do not author source files yet.

## Phase 1: Intent Capture

Read:

- `docs/phase1_intent_methodology.md`
- `schemas/skill_brief.schema.json`
- `templates/skill_brief.minimum.json`

Write `skill_brief` with the recurring problem, trigger cases, target runtime,
output boundary, non-goals, and failure policy. Land the slot with
`dl artifact write`, then validate with `dl artifact finalize --mode=verify` —
see `--help` for exact flags.

## Phase 2: Structure Design

Read:

- `docs/completion_contract_design.md`
- `docs/failure_and_partial_completion.md`
- `docs/runtime_boundary.md`
- `docs/artifact_protocol.md`
- `schemas/skill_structure.schema.json`
- `templates/skill_structure.minimum.json`

Use the verified `skill_brief` to decide:

1. target skill name and root directory
2. atomic vs composition structure
3. file layout and resources
4. artifact slots and completion predicates
5. validation plan
6. runtime boundaries and non-goals
7. **artifact data shape plan** (one short note per user-visible slot):
   for each user-visible slot, describe the `data` shape in one sentence —
   is it a flat object (form), an object with a main media field (player),
   an array of objects (grid), or array with `start_time + duration`
   (timeline). The frontend picks the layout automatically from the data
   shape; you do not need to declare `layout_type` / `component_type` /
   `variant` (these V1 fields are forbidden in the new protocol — see
   `docs/deriving_artifact_schemas.md`).

Write and verify `skill_structure` (`dl artifact write` +
`finalize --mode=verify`, with the contract path).

## Phase 3: Source Authoring

Author or update source files directly under the target skill directory.

Rules:

- Use `docs/writing_descriptions.md` for frontmatter descriptions.
- Use `docs/template_atomic.md` or `docs/template_composition.md` as the source
  skeleton.
- For composition skills, keep the root `SKILL.md` thin and put phase-specific
  details under `phases/NN-name/PHASE.md`.
- Include `schemas/artifact_contract.json` when the generated skill writes or
  verifies artifacts.
- Include `templates/*.minimum.json` for schema-backed JSON slots.
- Keep approval, publish, budget, and runtime reload policy out of the skill.

### Deriving user-visible slot schemas

**Primary reference**: `docs/deriving_artifact_schemas.md` — short guide to
the new artifact protocol. Each slot version's wrapper is
`{ slot, status, version, data }`; your schema only describes `data`, which
is pure domain JSON. The frontend auto-renders from field names + data
shape (see protocol details in customPrompt.md §5 or the deriving doc).

Hard rules to keep in mind while authoring:

- **No UI fields in `data`**: `component_type` / `variant` / `display_type`
  / `content_layout` / forced `id` are forbidden — they are V1 leftovers
  silently ignored or rejected by the renderer.
- **Field-name conventions** drive auto-rendering: `*_url` whose value ends
  in `.jpg/.png/...` → image; `.mp3/.wav/...` → audio; `.mp4/.webm/...` →
  video. `title` / `subtitle` / `description` are recognized as text.
  `start_time + duration` enables the timeline view. `status` / `category`
  → badge. Use snake_case; camelCase degrades to fallback rendering.
- **Auto-hidden** (don't bother writing): `_*` / `*_hash` / `*_id` / `*_token`
  / `created_at` / `metadata`; null / `[]` / `{}` values.
- **Schema strictness**: prefer `additionalProperties: true` so future
  domain extensions don't break old slots. The backend ajv pass runs in
  relaxed mode by default (`additionalProperties: false` is auto-flipped
  to `true`); callers can opt back into strict mode with `--strict-schema`.

**Opt-out**: purely internal / non-user-renderable slots (such as
create-skill's own 4 bookkeeping artifacts) add `"user_visible": false` to
their slot config in `artifact_contract.json`. The data shape becomes free
of any UI expectations — write whatever JSON the workflow needs.

Read:

- `schemas/skill_source_package.schema.json`
- `templates/skill_source_package.minimum.json`

After source files are written, land the package manifest into
`skill_source_package` and `finalize --mode=verify` (no promotion at this
phase).

Promotion is delayed until Phase 4 static validation returns `pass` or `warn`.

## Phase 4: Static Validation

Run the local validator after source files and the source package manifest are
verified:

```bash
node skills/create-skill/scripts/validate_skill_package.mjs <target-skill-dir>
```

Read:

- `schemas/skill_validation_report.schema.json`
- `templates/skill_validation_report.minimum.json`

If validation returns `fail`, write and verify `skill_validation_report` with
`terminal_source_package_promoted: false`, keep `skill_source_package`
unpromoted, and report the validation blockers as the current terminal state.

If validation returns `pass` or `warn`, promote `skill_source_package` with
`dl artifact finalize --mode=verify_and_promote` (carrying the contract path),
then write and verify `skill_validation_report`.

`skill_validation_report` must record:

- frontmatter validation result
- artifact contract and schema parse results
- template parse results
- unsupported `dl skill` authoring-command audit
- whether `write` / `finalize` / `validate` examples all carry `--contract`
- whether `patch-json` examples use supported JSONPath-lite ops and avoid the
  unsupported `--contract`
- **`protocol_compliance`**: every non-opt-out slot's schema declares only
  domain fields (no `component_type` / `variant` / `display_type` /
  `content_layout` / forced `id`); top-level should be `additionalProperties:
  true`. See Phase 3 § Deriving user-visible slot schemas.
- **`naming_check`** (best-effort): scan top-level + array-item property
  names for snake_case field-name conventions (`*_url` / `title` /
  `start_time` / `duration` / `status` / `*_number`). Warn on camelCase /
  generic names like `image_url` that degrade to fallback rendering.
- whether the terminal package manifest was promoted after validation

## Phase 5: Representative Verification

Do one representative verification pass appropriate to the authored skill:

1. Confirm the description routes the intended trigger cases.
2. Confirm artifact contracts and schemas are coherent.
3. Confirm source files do not depend on current-Pi unsupported authoring
   commands.
4. Confirm runtime-owned policy was not baked into the skill.

If runtime reload is required to use the new skill, report it as an external
next step. Do not claim activation from this skill alone.

## Phase 6: Marketplace Publish

After validation returns `pass` / `warn` and `skill_source_package` is promoted,
publish the package so other agents can discover and load it:

```bash
skill-mp publish
```

This publishes to the iLands marketplace channel. `skill-mp publish` requires
marketplace write access (a write-scoped token); if it is unavailable in the
current runtime, report the package as **ready-to-publish** (validated +
promoted) and leave the actual publish to an operator. Do not claim the skill is
published without tool-result evidence from `skill-mp publish`.

## Constraints

- Artifact rules are load-bearing. Missing `--contract` means the write,
  finalize, or validate call was not properly tied to the contract.
- `patch-json` must not include `--contract`; it must use `--operations` with
  supported JSONPath-lite ops, followed by a contract-backed finalize.
- The terminal source package must be promoted with
  `dl artifact finalize --mode=verify_and_promote` only after static validation
  returns `pass` or `warn`.
- The validation report must be verified after promotion for `pass` / `warn`
  results, or verified with `terminal_source_package_promoted: false` for
  `fail` results.
- Keep future skill-forge commands in the future-command note only.
- Keep templates declarative and parseable. Minimum templates are validation
  floors, not richness ceilings.
- Do not generate a 700-line composition root. Split phase detail into
  `phases/` and keep the root controller concise.
