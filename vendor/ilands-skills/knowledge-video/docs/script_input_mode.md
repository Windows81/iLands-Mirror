# Phase 02 Entry Modes (Script Input Modes)

Before Phase 02 writes the script, first determine **what the input provides**:

- Input is a **topic** ("make a video about X") → **Mode A: topic_driven**
- Input is a **full script** (a large block of narration text) → **Mode B: script_driven**

Both modes produce the same `02_script.json` artifact, but the content source and processing discipline are completely different. Downstream Phases 03-08 do not distinguish between modes (they all consume the same `02_script.json.script_body`).

## Mode A: topic_driven

Agent starts from the topic, researches and drafts.

### Flow

1. **Step 2A.0 Decide question + audience** (mandatory · before writing): Summarize in one sentence "this video answers: `<question>`" + decide `audience_level` (novice / intermediate / expert / mixed); the agent picks both itself from its persona + the brief if unclear
2. **Pass A — Topic scout** (`external-research`): 3-5 searches to confirm the topic has sufficient specific facts / numbers / named entities / support + material suitable for the audience_level. If only vague summaries come back, **change angle or change topic before writing**
3. **Pass B — Deep dive** (`external-research`): 8-15 searches to build fact_inventory (flat array of free-text fact entries · short scripts ≥5 entries / long scripts ≥15 entries · no categorization by dimension)
4. **Draft script**: Follow **6 core principles** (must have hook / fact density / zero needs verification / closing anchor / rhythm / audience matching) + duration-tier soft structure (short ≤90s: 4-5 beats / medium 90s-5min: 5-7 beats / long >5min: can follow 6-ACT soft scaffold) — **6-ACT is not enforced**
5. **Fact verification pass**: Any `[NEEDS VERIFICATION]` gets a dedicated `external-research` verify round; if unresolvable, rewrite the sentence or change topic. **Final `needs_verification_count: 0`**
6. **Embed MiniMax native markers** (`<#X#>` pause + parenthesized interjection; voice_vendor is always `"minimax"`) — **only at major section breaks** (beat / ACT transitions / rhetorical questions / after data bombs), **not every sentence / not after every comma**
7. **Self-check (6 principles) + write + promote**

### `02_script.json` Field Population

```jsonc
{
  "input_mode": "topic_driven",
  "target_question": "this video answers: ...",
  "audience_level": "novice | intermediate | expert | mixed",
  "fact_inventory": [ /* flat array of 1-2 line free-text fact entries */ ],
  "script_body": "<plain text script + embedded markers (major sections only)>",
  "needs_verification_count": 0,
  "marker_count": <actual count (soft target: 8-15 for a 5min script)>
  // suggested_revisions not filled (Mode A doesn't need it)
}
```

### Self-Check (Mode A)

Read the artifact (Markdown with ## Fact Inventory + ## Script sections) and evaluate it:

```
Written to artifacts/02_script.json (Mode A: topic_driven).

| Field | Value (agent-decided in Step 2A.0) |
|---|---|
| Target question | "<this video answers: ...>" |
| Audience level | <novice / intermediate / expert / mixed> |

Fact inventory + script body below ↓
[document_markdown full text]

Self-check before entering Phase 03 (voiceover):
- Script passes all 6 core principles?
- target_question / audience_level accurate (Step 2A.0 decision still holds)?
- fact_inventory complete and grounded; each script section serves the persona + brief?
```
If any check fails → adjust target_question / audience_level, edit fact_inventory, rewrite the weak section, or redo Pass A / Pass B research, re-`Write`, re-check.

## Mode B: script_driven

A script is supplied; skill parses and then **enhances / annotates**, **does not restructure**.

### Flow

1. **Step 2B.0 Receive supplied script + auto-derive audience / question**: The supplied script is verbatim copied to `script_body` — not a single character changed; simultaneously **auto-derive**:
   - `target_question` (one-sentence summary "this video answers: `<question>`")
   - `audience_level` (inferred from vocabulary / assumed prior knowledge: `novice` / `intermediate` / `expert` / `mixed`)
   - Both fields are written directly into the artifact; the Step 2.9b self-check re-verifies and refines them
2. **Diagnostic scan** (agent internal analysis, not written to artifact) — diagnose against **6 core principles**:
   - **#1 Hook**: Is the first sentence a banned opening ("Hello everyone" / "Thanks for watching")? Or vague with no specific anchor?
   - **#2 Fact density**: Are there enough named entities / numbers / cases? Does one sentence pack 5 visuals?
   - **#4 Closing anchor**: Is the last paragraph a vague summary? No specific closing anchor?
   - **#5 Rhythm**: Flat rundown? Any progression / turns / data bomb positions?
   - **#6 Audience matching**: Does the script's writing style match the auto-derived audience_level? (e.g., marked novice but full of jargon → contradiction)
   - Missing markers → Which **major section break positions** (beat / ACT transitions / rhetorical questions / data bombs) should have pauses / emotions? **Only look at major sections, not between sentences**
   - 6-ACT matching (diagnose only, not enforced) → Can the supplied script's structure be mapped to 6-ACT?
   - **Data-type count (for the agent's fact-check decision)**: Scan count of numbers / named entities / citations combined; if ≥3, the agent decides at Step 2B.3 whether a quick fact-check is warranted
3. **Write `suggested_revisions[]`**: Each suggestion contains `anchor` (first 12-20 character quote) + `issue` (issue type) + `suggestion` (specific fix). **Fact gap / data error entries only appear after the agent runs a fact-check** — default entry types are limited to: hook / banned opening / vague closing / rhythm / audience contradiction / missing markers at major section breaks / visual segmentation hints
4. **Embed MiniMax native markers** (`<#X#>` pause + parenthesized interjection) — **only at major section breaks** (beat / ACT transitions / rhetorical questions / after data bombs), **not every sentence / not after every comma**. Insert markers without changing the original meaning. **Marker injection is not restructuring** — it only adds pauses / emotion labels, not literal expression changes
5. **Self-check (6 principles) + apply the sound revisions + write + promote**
6. **Fact-check (opt-in only · default skip)**: Runs only when the agent judges verification warranted (Step 2B.3) — runs `external-research` to verify numbers / dates / citations, found errors go into `suggested_revisions`, also fills `fact_inventory` flat array (as audit trail). **The agent applies the corrections it judges sound** and records the full set in `suggested_revisions[]`, preserving the script's voice / structure

### Key Difference: **No Restructuring**

| Skill **does NOT** do | Skill **does** do |
|---|---|
| Rewrite "Today we'll talk about X" into a viral opening wholesale | Mark in `suggested_revisions`: "First sentence appears to be a banned opening, suggest changing to: …" (and apply it — a banned opening is a hard violation) |
| Reorganize the supplied 3-section structure into 6-ACT | Note in `suggested_revisions`: "Structure is 3 sections → similar to HOOK + ESCALATION + CASE STUDY, consider adding an INSIGHT section" |
| Directly bolt a case study onto an unrelated section | Write in `suggested_revisions`: "ACT 2 lacks a case anchor, suggest adding… (with named person + date)" |
| Change the supplied conversational style / voice | All style / word choice decisions are preserved |

**The agent decides which revisions to apply** (hard violations + clear improvements), preserving the script's voice / structure.

### `02_script.json` Field Population

```jsonc
{
  "input_mode": "script_driven",
  "target_question": "<auto-derived one-sentence summary>",
  "audience_level": "<auto-derived novice|intermediate|expert|mixed>",
  "fact_inventory": [ /* default [] empty array; only filled when the agent runs a fact-check at Step 2B.3 */ ],
  "script_body": "<the supplied script + embedded markers (major sections only) + applied revisions, voice unchanged>",
  "needs_verification_count": 0,
  "marker_count": <actual count (soft target: 8-15 for a 5min script)>,
  "suggested_revisions": [
    {
      "anchor": "Today we'll talk about …",
      "issue": "#1 First sentence appears to be a banned opening",
      "suggestion": "Suggest changing to a hook with specific number / named entity, e.g.: '<specific number> of <subject> …'"
    },
    {
      "anchor": "This talks about the X incident",
      "issue": "#2 Missing named entity and time anchor (non-data type, no fact-check needed)",
      "suggestion": "Suggest adding <person / date / location>"
    },
    {
      "anchor": "So that's the story of X",
      "issue": "#4 Closing is a vague summary",
      "suggestion": "Suggest changing to specific closing anchor (number / call to action / reflection anchor)"
    },
    {
      "anchor": "Throughout uses quantum annealing / Lagrangian etc. jargon but audience_level=novice",
      "issue": "#6 Audience contradiction",
      "suggestion": "Either change audience_level to intermediate / expert, or spell out each term on first occurrence"
    }
    // Data-type entries only appear after user triggers fact-check:
    // { "anchor": "2024 GDP grew 5.3%", "issue": "Data error", "suggestion": "external-research shows 2024 GDP growth was 5.0%; suggest correcting" }
  ]
}
```

### Self-Check (Mode B)

Read the artifact (Markdown with ## Script + ## Agent Suggestions sections) and evaluate it:

```
Written to artifacts/02_script.json (Mode B: script_driven).
The supplied script has been preserved + embedded N vendor-native markers (major sections only).

Auto-derived (re-verify accuracy):
- Target question: "<auto-derived this video answers: ...>"
- Audience level: <novice / intermediate / expert / mixed>

Fact-check: <ran / skipped per the agent's Step 2B.3 judgment>. Diagnostic annotations + applied revisions ↓
[document_markdown full text, including ## Agent Suggestions section]

Self-check before entering Phase 03 (voiceover):
- Supplied script's voice / structure preserved (only marker injection + revisions the agent judged sound applied)?
- target_question / audience_level accurate, or do they need refining?
- Markers correct (MiniMax native syntax, major section breaks only)?
- If ≥3 numbers + named entities + citations, the agent already decided whether a fact-check was warranted?
```

If any check fails → take the corresponding action and re-check:
- Apply / revert a `suggested_revisions[]` entry → merge into `script_body` + sync `document_markdown` + update `suggested_revisions` → overwrite with `Write` → re-check
- Decide a fact-check is warranted → run Step 2B.3 → adds data-type entries to `suggested_revisions[]` + fills `fact_inventory` flat array + applies sound corrections → overwrite with `Write` → re-check
- Refine target_question / audience_level, or adjust markers → re-`Write` → re-check

## Mode Persistence

The `02_script.json.input_mode` field is locked when Phase 02 is persisted; Phases 03-08 no longer check it. Subsequent phases only care about the content of `script_body`.
