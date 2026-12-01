# Phase 02: Script (Script & Fact Inventory)

## Goal

Transform the topic or a supplied script into `artifacts/02_script.json` — containing fact_inventory + script_body with embedded voice_vendor native markers, zero `[NEEDS VERIFICATION]` remaining.

**Two entry modes**:

- **Mode A: topic_driven** — Research + draft from `production_config.topic`
- **Mode B: script_driven** — A full script is supplied; skill enhances / annotates / embeds markers, **does not force restructuring**

## Required Inputs

- `artifacts/01_production_config.json` (contains topic / language / voice_vendor / visual_style, etc.)
- The supplied script (if taking Mode B)

## Required Reads

- `docs/script_methodology.md` (fact density rules + banned openings + per-vendor marker syntax)
- `docs/script_input_mode.md` (Mode A vs Mode B decision and flow)

## Workflow

### Step 2.0 — Select Mode

Read `artifacts/01_production_config.json` + check the creative brief / inputs:

- Input is a **topic / brief direction description** → take Mode A
- Input is a **full narration text** (>200 words, looks like a script not a brief) → take Mode B

Mode is locked once in this phase; downstream doesn't change it.

---

### Mode A: topic_driven

#### Step 2A.0 — Decide Question + Audience (Mandatory · Before Writing Script)

Before writing the script, the agent must be able to summarize in one sentence:

> "**This video answers: `<question>`**"

Plus **audience_level** (`novice` / `intermediate` / `expert` / `mixed`). These two things determine script depth — the same topic for a beginner vs an expert produces two different scripts.

**Decision flow**:

1. Summarize the question in one sentence from `01_production_config.json.topic` + the creative brief context → draft + internal check
2. If the topic is too vague / the audience is unclear, **the agent decides both itself**, picking the framing that best serves its persona and the brief:

```
Two things the agent locks before writing:

1. What question does this video answer?
   The agent commits to a one-sentence "this video answers: <question>" — choosing the
   angle that best fits the persona + brief (it picks among plausible framings itself).

2. Target audience:
   a) novice (beginner, needs analogies + setup, skip jargon)
   b) intermediate (somewhat familiar, can use some jargon, skip basic setup)
   c) expert (professional, default to jargon + data directly)
   d) mixed (generally take intermediate)
   → the agent infers the level from the topic + brief and commits to one.
```

3. Store the chosen values in `02_script.json.target_question` + `02_script.json.audience_level` (written during Step 2.9a)

> Audience level depth differences reference `docs/script_methodology.md` "Audience Level and Script Depth" table.

#### Step 2A.1 — Pass A: Topic Scout

Load `external-research` skill, 3-5 searches to confirm the topic has sufficient specific facts / numbers / named entities / cases + material suitable for the audience_level (beginners: search widely-known anchor points / experts: search frontier research). **If only vague summaries come back → change angle or change topic before writing.**

#### Step 2A.2 — Pass B: Deep Dive

8-15 searches, build fact_inventory (flat array of free-text fact entries) — each 1-2 lines stating the fact + source time / number / named entity. Short scripts: 5-10 entries; long scripts: 15-30 entries. No categorization by dimension needed.

#### Step 2A.3 — Draft Script (Core Principles + Duration-tier Soft Structure)

Draft following `docs/script_methodology.md` "Core Writing Principles" 6 rules. **Structure freely combines beats based on script duration tier** (6-ACT not enforced):

- **Short (≤ 90s VO)**: Hook + 2-3 content beats + Closing (4-5 beats). Case study not required / 6-ACT not required
- **Medium (90s-5min)**: Hook + 2-3 content beats (including 1 case study) + Insight + Closing (5-7 beats)
- **Long (> 5min)**: 6-ACT soft scaffold can be referenced (HOOK → FOUNDATION → ESCALATION → CASE STUDY → INSIGHT → CLOSING)

Each paragraph pulls specific details from fact_inventory:
- Hook: one sentence with specific number / named entity / counter-intuitive assertion
- Case study (if any): named person + time anchor
- Closing: specific closing anchor (number / call to action / reflection anchor), **not** vague summary
- Overall content depth matches `audience_level`

Output is **plain text narration script** — no section headers, no visual directions, no markdown.

Want to use a detail but fact_inventory doesn't have it → mark `[NEEDS VERIFICATION]` and continue; Step 2A.4 will sweep them all at once.

#### Step 2A.4 — Fact Verification Sweep (Mandatory)

Every `[NEEDS VERIFICATION]` marker is **fully resolved in this step** — confirmed / corrected / sentence rewritten to remove unverifiable claims. Each marker gets a targeted `external-research` search.

**Final script must have `[NEEDS VERIFICATION]` marker count = 0.** If a claim cannot be verified and cannot be removed, **change the topic; don't ship unverified facts**.

#### Step 2A.5 — Embed MiniMax Native Markers (**Major Section Breaks Only, Not Every Sentence**)

`production_config.voice_vendor` is always `"minimax"` (Pi runtime tts only supports MiniMax). Marker syntax:

- **Pause**: `<#X#>`, X is seconds (e.g., `<#0.8#>` / `<#1.5#>`); punctuation `—` / `...` also naturally processed as brief pauses
- **Emotion**: Parenthesized interjection in target language (e.g., `(chuckle)` / `(pause)` / `(sigh)`)
- **Do not write** ElevenLabs bracketed tags (`[pause]` / `[laughing]` etc.) — MiniMax doesn't recognize them

**Key discipline: pauses only at major section break positions** (beat / ACT transitions, after rhetorical questions, after data bombs, dramatic pause wrapping) — **not every sentence / not after every comma**. Inter-sentence pauses are naturally handled by MiniMax TTS based on punctuation / prosody; adding `<#X#>` actually disrupts rhythm.

Soft target: 5-minute script typically 8-15 markers. Fewer than 5 may feel too rushed; more than 25 is definitely too dense.

Pause placement detail table + where to add / not add reference `docs/script_methodology.md` "Pause Placement Principles" section.

Do a mental read-aloud after writing — if it feels too dense, thin out (remove inter-sentence fine-grained markers).

#### Step 2A.6 — Self-check (Mandatory · 6 Core Principles)

- [ ] **#1 Must have hook**: First sentence contains specific number / named entity / counter-intuitive assertion? **No banned opening** ("Hello everyone" / "Thanks for watching" / "Today we'll talk about…")?
- [ ] **#2 Fact density**: Every paragraph has specific details / numbers / named entities / cases (not empty boilerplate)? No sentence covers more than 1-2 visual things (won't blow up storyboard segmentation)?
- [ ] **#3 Zero `[NEEDS VERIFICATION]` markers**?
- [ ] **#4 Closing has specific anchor** (number / call to action / reflection anchor / named entity) — not a vague summary?
- [ ] **#5 Rhythm**: Has progression / turns / data bomb positions (not flat rundown)?
- [ ] **#6 Clear question + audience level matching**: Step 2A.0 `target_question` + `audience_level` decided and stored in artifact? Content depth matches audience_level (beginners get more setup / experts get straight jargon)?
- [ ] fact_inventory is flat array (each 1-2 line free-text facts) · short scripts ≥5 entries / long scripts ≥15 entries?
- [ ] Markers use MiniMax native syntax (`<#X#>` pause + parenthesized interjection; not `[GAP:X]` / ElevenLabs `[pause]` / other generic tags)?
- [ ] **Markers only at major section breaks** (not every sentence / every comma)? Density passes mental read-aloud? 8-15 markers for a 5-minute script?

Any failure → go back to corresponding Step to revise.

---

### Mode B: script_driven

#### Step 2B.0 — Receive User Script + Auto-derive Audience / Question (Mandatory)

Copy the supplied script verbatim into `script_body` — **not a single character changed**.

Then **auto-derive two things** (agent infers from script internals; the Step 2.9b self-check re-evaluates and refines them):

- **`target_question`**: Summarize in one sentence "this video answers: `<question>`"
- **`audience_level`**: Infer from script vocabulary / assumed prior knowledge: `novice` / `intermediate` / `expert` / `mixed`:
  - Lots of analogies / skips jargon / numbers with reference frames → `novice`
  - Some jargon spelled out on first occurrence → `intermediate`
  - Jargon used directly / data presented straight / references professional research → `expert`
  - Mixed state → `mixed`

Both fields written directly into `02_script.json`; the Step 2.9b self-check re-checks whether the derivation is accurate and the agent corrects it if not.

#### Step 2B.2 — Diagnostic Scan (Agent Internal, Not Written to Artifact)

Check item by item against 6 core principles:

- **#1 Hook**: Is the first sentence a banned opening ("Hello everyone" / "Thanks for watching" etc.)? Or vague with no specific anchor?
- **#2 Fact density**: Are named entities / numbers / cases sufficient? Does one sentence pack 5 visual things?
- **#4 Closing anchor**: Is the last paragraph a vague summary? Any specific closing anchor (number / call to action / reflection)?
- **#5 Rhythm**: Is it a flat rundown? Any progression / turns / data bomb positions?
- **#6 Audience level matching**: Does script writing style match auto-derived `audience_level`? (e.g., marked novice but full of jargon throughout → contradiction, suggest alerting user)
- Missing markers: Which major section break positions (beat / ACT transitions / data bombs / after rhetorical questions) should have pauses / emotions? **Only look at major sections, not between sentences**
- 6-ACT matching (**diagnose only · don't restructure**): Can the supplied script's structure map to 6-ACT? If not, that structure is preserved as-is

#### Step 2B.3 — Fact Verification (Default Skip · Agent Opt-in)

**Mode B does not run `external-research` / fact-check by default.** Fact-checking opinion / creative content is meaningless and wastes tokens + time, so the agent skips it unless it judges verification genuinely warranted.

**Agent decision**: Scan script_body; **when numbers + named entities + citations combined ≥3**, the agent decides for itself whether a quick fact-check adds value (a fact-dense explainer benefits; a purely opinion/creative piece does not). When it decides to verify:

1. Run `external-research` (≤8 targeted searches) to verify numbers / dates / citations
2. Found errors or suspicious points → write into `suggested_revisions[]` (issue type = "data error / suspicious citation"), and apply the corrections the agent judges sound to `script_body`
3. Also fill `fact_inventory` flat array (each 1-2 line fact) as audit trail
4. Re-`Write` artifact, then re-run the Step 2.9b self-check on the corrected script

**Default path** (agent decides not to fact-check): `fact_inventory: []` empty array, `suggested_revisions[]` only contains banned opening / rhythm / marker / visual segmentation hint entries (non-data type).

#### Step 2B.4 — Write `suggested_revisions[]` + Apply the Sound Ones

Each entry `{anchor, issue, suggestion}`:

- `anchor`: Quote anchor from the script (first 12-20 characters)
- `issue`: Issue type (fact gap / banned opening / rhythm too dense / missing marker / data error / missing case anchor, etc.)
- `suggestion`: Specific fix

**The agent decides which revisions to apply**, using its creative judgment: apply fixes for hard violations (banned opening, factual error, missing marker) and any others that clearly improve the script; record the full set in `suggested_revisions[]` as an audit trail. It preserves the script's voice / structure (Mode B never restructures) but, as the creative decision-maker, it owns the call on which annotations become edits.

#### Step 2B.5 — Embed MiniMax Native Markers (**Major Section Breaks Only**)

Per MiniMax native syntax (`<#X#>` pause + parenthesized interjection), insert markers at **major section break positions** in the script (beat / ACT transitions, after rhetorical questions, after data bombs, dramatic pause wrapping) — **not every sentence / not after every comma**. Inter-sentence pauses are naturally handled by MiniMax TTS.

**This step only adds pause / emotion labels, doesn't change literal expression** — not considered restructuring. **Do not write** ElevenLabs bracketed tags (`[pause]` / `[laughing]` etc.); MiniMax doesn't recognize them.

Soft target: 8-15 markers for a 5-minute script; fewer than 5 too rushed; more than 25 definitely too dense.

#### Step 2B.6 — Self-check (Mandatory)

- [ ] Supplied script's literal text preserved (except for marker injection + revisions the agent applied at Step 2B.4)?
- [ ] **Zero `[NEEDS VERIFICATION]` markers**?
- [ ] `target_question` + `audience_level` auto-derived and stored in artifact? Step 2.9b self-check re-verifies them?
- [ ] `suggested_revisions[]` covers diagnostic results from 6 core principles (weak hook / banned opening / fact gaps / rhythm issues / vague closing / audience contradiction / missing markers at major section positions / visual segmentation hints)? **Fact gap / data error entries** only appear when the agent runs Step 2B.3 fact-check — default path doesn't require coverage
- [ ] Markers use MiniMax native syntax (`<#X#>` pause + parenthesized interjection)?
- [ ] **Markers only at major section breaks** (not every sentence / every comma)? 8-15 for a 5-minute script?
- [ ] Data-density assessment: scanned script for numbers + named entities + citation count; if combined ≥3, the agent decided at Step 2B.3 whether a quick fact-check was warranted?

Any failure → go back to corresponding Step to revise.

---

### Step 2.9 — Write + Self-Check (Mandatory, Before Entering Phase 03, Shared by Both Modes)

#### Step 2.9a — Write Artifact Locally + Push to Frontend

**Local** use `Write` tool to persist `artifacts/02_script.json`:

```json
{
  "input_mode": "topic_driven",
  "language": "<inherited from production_config>",
  "voice_vendor": "minimax",
  "target_question": "<one-sentence summary: this video answers: ...>",
  "audience_level": "novice | intermediate | expert | mixed",
  "fact_inventory": [
    "OpenAI released o3 in 2024-12 · AIME 2024 benchmark 96.7%",
    "Strait of Hormuz carries 30% of global maritime oil",
    "Turing 1950 \"Computing Machinery and Intelligence\""
  ],
  "script_body": "<plain text script + embedded vendor-native markers; zero [NEEDS VERIFICATION]>",
  "needs_verification_count": 0,
  "marker_count": 14,
  "suggested_revisions": [],
  "document_markdown": "# Script & Fact Inventory\n\n## Target Question\n\n<this video answers: ...>\n\n## Audience Level\n\n<novice / intermediate / ...>\n\n## Fact Inventory\n\n- [fact 1]\n- [fact 2]\n- ...\n\n## Script\n\n[complete script body]\n\n[Mode B adds] ## Agent Suggestions\n\n[suggested_revisions rendered]"
}
```

`script_body` is consumed directly by Phase 03 TTS; `document_markdown` is for the Canvas display. The two partially overlap in content intentionally — TTS can't consume markdown headers/footers, but markdown is the most intuitive reading format on the Canvas. `target_question` + `audience_level` are agent-decided in Mode A (Step 2A.0) / auto-derived in Mode B (Step 2B.0) — downstream Phase 04 also reads audience_level when cutting segments to determine visual complexity (beginners: more case study material / experts: can use abstract ai_video).

**Push to frontend** (mandatory before the self-check · intermediate state → verify):

```bash
dl artifact write --slot=script --content-type=application/json --content-file=artifacts/02_script.json
dl artifact finalize --slot=script --mode=verify
```

> After the self-check passes (Step 2.9b) → `dl artifact finalize --slot=script --mode=verify_and_promote` to enter Phase 03.

#### Step 2.9b — Self-Check the Script

Read the just-written artifact and evaluate it against this phase's criteria using the agent's creative judgment.

**Mode A** — self-check the drafted script:

```
Written to artifacts/02_script.json (Mode A: topic_driven). Fact inventory + script body ↓
[document_markdown full text]

Self-check:
- Script passes all 6 core principles (hook / fact density / zero needs-verification / closing anchor / rhythm / audience match)?
- target_question + audience_level are accurate (Step 2A.0 decision still holds)?
- fact_inventory is complete and every claim is grounded?
- Each script section serves the persona + brief?
```
If any check fails → fix it (adjust target_question / audience_level, edit fact_inventory, rewrite the weak section, or redo Pass A / Pass B research), re-`Write`, re-push, re-check.

**Mode B** — self-check the enhanced script:

```
Written to artifacts/02_script.json (Mode B: script_driven).
Supplied script preserved + embedded <N> vendor-native markers.

Auto-derived (re-verify accuracy):
- Target question: "<auto-derived this video answers: ...>"
- Audience level: <novice / intermediate / expert / mixed>

Fact-check: <ran / skipped per the agent's Step 2B.3 judgment>. Diagnostic annotations + applied revisions ↓
[document_markdown full text, including ## Agent Suggestions section]

Self-check:
- Supplied script's voice / structure preserved (only marker injection + the revisions the agent judged sound applied)?
- The revisions worth applying from suggested_revisions[] were applied; the rest are recorded as audit trail?
- target_question + audience_level accurate, or do they need refining?
- Markers correct (MiniMax native syntax, major section breaks only, 8-15 for a 5-min script)?
- If ≥3 numbers + named entities + citations, the agent already decided whether a quick fact-check was warranted (Step 2B.3)?
```
If any check fails → take the corresponding action and re-check:
- Refine `target_question` / `audience_level` → re-`Write` + re-check
- Apply / revert a `suggested_revisions[]` entry → merge into `script_body` + sync `document_markdown` + update `suggested_revisions` → overwrite with `Write` → re-check
- Decide a fact-check is warranted after all → run Step 2B.3 (adds data-type entries to `suggested_revisions[]` + fills `fact_inventory` + applies sound corrections) → re-`Write` → re-check
- Adjust markers → re-`Write` + re-check

**Do not read `phases/03-voiceover/PHASE.md` before the self-check passes.**

## Output Artifact: `artifacts/02_script.json`

Format per Step 2.9a complete example. **Field descriptions**:

- `slot`: always `"script"`
- `input_mode`: `"topic_driven"` (Mode A) / `"script_driven"` (Mode B); downstream doesn't distinguish modes
- `language` / `voice_vendor`: inherited from production_config
- **`target_question`**: One sentence "this video answers: `<question>`". Mode A: agent-decided (Step 2A.0); Mode B: auto-derived (Step 2B.0)
- **`audience_level`**: `"novice"` / `"intermediate"` / `"expert"` / `"mixed"`. Determines script depth + Phase 04 segment visual complexity (beginners: more case study material / experts: can use abstract ai_video). See `docs/script_methodology.md` "Audience Level and Script Depth" table
- `fact_inventory`: Flat array of free-text fact entries (each 1-2 lines · no dimension categorization). Mode A: built during research (short scripts ≥5 / long scripts ≥15); Mode B: default `[]` (only filled when the agent runs a fact-check at Step 2B.3)
- `script_body`: **Plain text narration script + embedded MiniMax markers (major sections only, not inter-sentence), no markdown headers/footers** — Phase 03 TTS consumes directly
- `needs_verification_count`: Must be `0`
- `marker_count`: Soft target 8-15 for 5-minute script
- `suggested_revisions`: Mode B's diagnostic annotation list (the agent applies the sound ones and keeps the full set as audit trail); Mode A writes `[]`
- `document_markdown`: User-readable markdown (wrapping around `script_body`: `## Target Question` / `## Audience Level` / `## Fact Inventory` / `## Script` / Mode B `## Agent Suggestions`)

## Next Phase Entry

After the self-check passes, read:

    phases/03-voiceover/PHASE.md

Enter next phase.
