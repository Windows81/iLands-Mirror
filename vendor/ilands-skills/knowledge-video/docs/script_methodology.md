# Script Methodology

**Philosophy**: The quality of a knowledge video script is a function of **fact density + question clarity + audience matching**. Writing blind produces empty boilerplate; first think clearly about "what question to answer, for whom," build a fact inventory, then write the script.

This file is the methodology reference for Phase 02 — both Mode A (topic_driven) and Mode B (script_driven) use it.

## Core Writing Principles (6 Rules · Red Lines · Self-check Blockers)

Any **final script** that violates these is considered unqualified and must be fixed:

1. **Must have a hook**: The first sentence contains a **specific number / named entity / counter-intuitive assertion**; **no banned openings** (`Hello everyone` / `Thanks for watching` / `Today we'll talk about…` / `Hi everyone, welcome back`, etc.)
2. **Fact density**: Every paragraph has specific details / numbers / named entities / cases / time anchors for support, not empty boilerplate. **One sentence should cover at most 1-2 visual things** (covering 5 would blow up storyboard segmentation → must split into shorter sentences)
3. **Zero `[NEEDS VERIFICATION]`** remaining — `02_script.json.needs_verification_count` must be 0
4. **Closing has a specific anchor** — cannot be a vague summary (`So that's the story of X` / `That's all for today`, etc.), must contain a number / call to action / reflection anchor / named entity as a "concrete closing"
5. **Rhythm** — Has progression / turns / data bomb positions; avoid a flat rundown (paragraph after paragraph with no peaks or valleys)
6. **Clear question being answered + audience level matching** — Before writing the script, you should be able to summarize in one sentence: "this video answers: `<question>`", and the depth of `<question>` matches the audience level (novice / intermediate / expert). When unclear, **the agent decides the framing itself** from its persona + the brief

## Audience Level and Script Depth

`audience_level` determines script depth — the same topic for different audiences produces completely different scripts:

| audience_level | Writing Differences |
|---|---|
| `novice` (beginner) | More analogies / more setup / skip jargon / numbers with reference frames ("30% — one-third of global oil") / case studies use widely-known anchor points / no assumed prior knowledge |
| `intermediate` (somewhat familiar) | Skip basic setup and go straight to escalation / can use some jargon (spell out on first occurrence) / case studies can reference professional cases |
| `expert` (professional) | Default to jargon / data presented directly / case studies can compare similar research / closing can point to frontier questions |
| `mixed` (mixed audience) | Default to intermediate but briefly set up key jargon; don't drag the pace for the lowest common denominator |

The `audience_level` field is stored in Phase 02 at `02_script.json.audience_level`; Mode A decides it during the pre-writing step, Mode B infers it from the original script.

## Soft Structure Reference (Not Enforced · Self-check Does Not Block)

Freely combine beats based on script length / content; 6-ACT is only used as a reference scaffold for longer scripts:

| Script Length (estimated by VO) | Soft Structure Suggestion |
|---|---|
| **Short (≤ 90s VO)** | Hook + 2-3 content beats + Closing (4-5 beats). **Case study not required** / **6-ACT not required** |
| **Medium (90s-5min)** | Hook + 2-3 content beats (including 1 case study) + Insight + Closing (5-7 beats) |
| **Long (> 5min)** | 6-ACT soft scaffold (HOOK → FOUNDATION → ESCALATION → CASE STUDY → INSIGHT → CLOSING LINE) can be followed |

**No hard duration constraint** — short scripts stay short, long scripts stay long; this table only gives the agent structural cues. `fact_inventory` is a flat array of free-text fact entries (each 1-2 lines stating the fact + source time / number / named entity), short scripts ≥5 entries / long scripts ≥15 entries, no categorization by dimension.

## MiniMax Native Marker Syntax

Phase 03's TTS consumes the entire script in one pass (`02_script.json.script_body`), so markers must use MiniMax native syntax — do not write generic `[GAP:X]` or ElevenLabs `[pause]` / `[laughing]` bracketed tags (MiniMax doesn't recognize them and will read them as literal tokens, producing noise).

> **Pi currently only supports MiniMax for TTS** (see `skills/tts/SKILL.md`). The voice_vendor field is always `"minimax"`.

### `minimax` (speech-2.8-hd / speech-2.8-turbo)

- **Pause**: `<#X#>` where X is seconds (e.g., `<#0.8#>` / `<#1.5#>`)
- **Emotion**: Parenthesized interjection in target language (e.g., `(chuckle)` / `(pause)` / `(sigh)` / `(soft sigh)`) + per-request `--emotion=happy|sad|angry|calm|whisper` parameter
- **Punctuation substitutes**: `—` em dash / `...` trailing off are also naturally processed as brief pauses
- **Multilingual code-mixed**: Phase 03 TTS must include `--language-boost=auto|Chinese|English|Japanese`
- **Number reading**: Keep as Arabic numerals → ASR corrects back in corrected SRT; complex numbers / abbreviations / units should be spelled out when writing the script (refer to `skills/tts/SKILL.md` "TTS readability" section)

## Pause Placement Principles (Mandatory · Major Section Breaks Only)

**Core rule**: `<#X#>` pause markers **should only be placed at major section break positions** (beat / ACT transitions, after rhetorical questions, after data bombs), **do not add them to every sentence** — inter-sentence pauses are naturally handled by MiniMax TTS based on punctuation / prosody; adding `<#X#>` actually disrupts the rhythm.

Only add markers at these positions:

| Position | Duration | When |
|---|---|---|
| Beat / ACT transition | `<#1.0#>` ~ `<#1.5#>` | One beat finishes and moves to the next; longer at ACT switches |
| ACT-to-ACT transition | `<#1.5#>` ~ `<#2.0#>` | ACT boundaries in 6-ACT long scripts |
| After rhetorical question | `<#0.8#>` ~ `<#1.2#>` | Let the audience think |
| After data bomb | `<#0.5#>` ~ `<#0.8#>` | Let the number "sink in" |
| Short standalone sentence as dramatic pause | `<#0.5#>` ~ `<#1.0#>` wrapping | Hook first sentence / closing sentence |

**Do NOT** add markers at these positions:

- ❌ Between sentences within a paragraph (punctuation is sufficient, TTS handles naturally)
- ❌ After every comma / semicolon
- ❌ Every two or three sentences (density too high, drags the pace)

Soft target: A 5-minute script typically has **8-15 markers**. Fewer than 5 may feel too rushed; more than 25 is definitely too dense. Do a mental read-aloud after writing — if it feels too dense, thin them out.

## Mode A: topic_driven Flow Summary

See `phases/02-script/PHASE.md` for details. Brief overview:

1. **Decide question + audience** (before writing): Summarize in one sentence "this video answers: `<question>`" + decide audience_level; the agent picks both itself from its persona + the brief if unclear
2. Use `external-research` for two rounds of research (topic scout + deep dive), build fact_inventory (flat array · each entry 1-2 lines of free-text facts)
3. Draft script following core principles + duration-tier soft structure: must have hook / fact density / closing anchor / rhythm / audience matching
4. Any `[NEEDS VERIFICATION]` markers get a dedicated verification round; if unresolvable, rewrite the sentence or change topics
5. Embed MiniMax native markers (`<#X#>` pauses only at major section breaks, not every sentence)
6. Self-check + write + promote

## Mode B: script_driven Flow Summary

See `docs/script_input_mode.md` for details. Brief overview:

1. User's original script is verbatim copied to `02_script.json.script_body`
2. Skill scans the original script and **auto-derives**:
   - target_question (one-sentence summary "this video answers: `<question>`")
   - audience_level (inferred from vocabulary / assumed prior knowledge: novice / intermediate / expert / mixed)
   - Data-type count (for proactive fact-check suggestion)
3. Skill diagnoses: fact gaps / banned openings / weak hook / vague closing / rhythm issues / missing markers / visual segmentation hints
4. Each issue is written into `suggested_revisions[]` (anchor + issue + suggestion)
5. Fact-check is **opt-in** (default skip): runs external-research only when the agent judges it warranted (Step 2B.3)
6. Embed MiniMax native markers (major section breaks only)
7. Self-check + write + promote

**Mode B does not force 6-ACT restructuring** — the supplied structure is preserved as-is. **Also does not force audience_level inference adjustment** — if auto-derive is inaccurate, the agent corrects it at the Step 2.9b self-check.
