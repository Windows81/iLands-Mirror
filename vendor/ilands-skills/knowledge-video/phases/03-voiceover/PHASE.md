# Phase 03: Voiceover (Full Script TTS + ASR + SRT Proofread)

## Goal

Convert the verified script_body into a single TTS synthesis, run ASR transcription, proofread the SRT, and persist as `artifacts/03_voiceover.json`. Downstream Phase 04 segment cutting directly reads `T_voice` + word-level SRT timestamps from here, Phase 06 audio cutting also reads `voiceover_url`, and Phase 09 subtitle burning reads `corrected_srt_url`.

## Required Inputs

- `artifacts/01_production_config.json` (contains voice_id / voice_vendor=`"minimax"` / language)
- `artifacts/02_script.json` (contains `script_body` plain text with markers)

## Required Reads

- `docs/script_methodology.md` (per-vendor marker syntax — for TTS submission parameter decisions)
- Load `tts` skill docs on the spot
- Load `audio-transcription` skill docs on the spot

## Workflow

### Step 3.1 — TTS (Single Call, Entire Script at Once)

Take the `script_body` from `02_script.json` and run it through MiniMax TTS synthesis **in one pass** (Pi runtime tts only supports MiniMax). Load `tts` skill:

- `voice_id` from `01_production_config.json.voice_id` (must be a MiniMax descriptive name like `English_expressive_narrator`)
- `text` = `02_script.json.script_body` (already contains MiniMax native markers `<#X#>` + parenthesized interjection)
- `--speed=1.15` default; slow / contemplative host reduce to `1.0`
- `--emotion=happy|sad|angry|calm|whisper` (select based on script tone; default `calm` if unsure)
- `--language-boost=auto|Chinese|English|Japanese` (**mandatory for code-mixed text** — Chinese-English mixed / multilingual segments / etc.)
- Model defaults to `speech-2.8-hd`; switch to `speech-2.8-turbo` for preview / tight budget

**Do not segment-synthesize then ffmpeg concat** (markers lose effect across segments).

Returns `audio_url` = working `voiceover_url`.

> Extra-long scripts (MiniMax >10000 characters) → split submissions at ACT boundaries into ≤2 calls, ffmpeg concat back at the end (last resort, record in notes).

`ffprobe` to get the actual voiceover duration `T_voice` (seconds, precise decimal) — this is Phase 04's total segmentation budget.

```bash
ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 <voiceover_url>
```

### Step 3.1b — TTS Preview Self-Check (Mandatory Sub-gate · Before Proceeding to ASR)

**The agent must audition the TTS output itself and pass a self-check before proceeding to Step 3.2 ASR.** Running ASR + SRT proofread on wrong TTS (wrong voice / wrong speed / wrong emotion / key word mispronounced / minimax Chinese-English mixed language wrong, etc.) is double waste — ASR cannot fix fundamental TTS issues.

```
🎙 Full script TTS completed (T_voice = <T_voice>s · voice: <voice_id> · vendor: minimax · speed: <speed>):

[voiceover_url]

Self-check — audition the output and judge the overall feel:
- Voice timbre / speed / emotion match the persona and the script's intended tone?
- No mispronounced key words; code-mixed text reads correctly (language_boost applied)?
- Pacing feels right (markers landed as intended)?
```

If the self-check fails:
- Wrong TTS params (speed too fast / too slow / emotion wrong / language_boost missing) → adjust `tts_params` and rerun Step 3.1, then re-check
- Voice itself is wrong → go back to Phase 01 Step 1.4 to reselect voice (rare, since Phase 01 already auditioned a sample_url)
- Script pronunciation issue (mispronounced word / too many or too few markers) → go back to Phase 02 to modify the script

Only proceed to Step 3.2 once the self-check passes.

> Note any params the self-check corrects (e.g., speed should be 1.0 not 1.15, minimax missed language_boost) in the tts_params — next time re-running the same script, use the correct parameters directly.

### Step 3.2 — ASR + SRT Proofread (Mandatory)

Load `audio-transcription` skill. Run transcribe on `voiceover_url`, **enable word-level timestamps**, export SRT.

**Proofread SRT against `script_body` — mandatory** (numbers / homophones / proper names / sentence breaks — character-by-character correction back). Proofread strategy:

- Number reading ("2024" → "twenty twenty four" vs SRT "2024": either is fine as long as consistent; downstream subtitle burning follows SRT)
- Homophone / proper name misrecognition → manual fix
- Sentence breakpoints → make word-level timestamps align with script pauses as closely as possible

Output `corrected_srt_url` is the single source of truth, **drives Phase 04 segment cutting (each segment's start_time / duration read directly from SRT word timestamps) + Phase 06 audio cutting + Phase 09 subtitle burning**.

### Step 3.3 — Self-check (Mandatory)

- [ ] `voiceover_url` is accessible (curl HEAD 200 / any ffprobe passes)?
- [ ] `T_voice` obtained via ffprobe and is a positive number?
- [ ] **TTS preview has passed the Step 3.1b self-check** (agent auditioned the actual audio, not just trusted the params)?
- [ ] `corrected_srt_url` is accessible?
- [ ] SRT is word-level (not sentence-level — downstream segment cutting needs word timestamps)?
- [ ] SRT matches `script_body` character-by-character (spot-check at least hook + closing segments)?
- [ ] SRT last segment end ≈ `T_voice` ±0.1s?

Any failure → fix the corresponding step.

### Step 3.4 — Write + Self-Check (Mandatory, Before Entering Phase 04)

#### Step 3.4a — Write Artifact Locally + Push to Frontend

**Local** `Write artifacts/03_voiceover.json`:

```json
{
  "voiceover_url": "https://...",
  "corrected_srt_url": "https://...",
  "T_voice": 187.42,
  "tts_params": {
    "voice_id": "<inherited>",
    "voice_vendor": "minimax",
    "speed": 1.15,
    "emotion": null,
    "language_boost": null
  },
  "asr_notes": "Number reading kept as Arabic numerals; 'Hormuz' misrecognized as 'Hormoz', manually corrected"
}
```

**Push to frontend** (intermediate state → verify):

```bash
dl artifact write --slot=voiceover --content-type=application/json --content-file=artifacts/03_voiceover.json
dl artifact finalize --slot=voiceover --mode=verify
```

> After the self-check passes (Step 3.4b) → `dl artifact finalize --slot=voiceover --mode=verify_and_promote` to enter Phase 04.

#### Step 3.4b — Self-Check the Voiceover + SRT

Read the just-written artifact and evaluate it:

```
Written to artifacts/03_voiceover.json.
🎙 Voiceover (T_voice = <T_voice>s): [voiceover_url]
📝 Proofread SRT: [corrected_srt_url]

Proofread differences (compared to script_body):
- <N ASR misrecognition corrections, one per line>

Self-check:
- Voiceover audio is correct (already auditioned at Step 3.1b)?
- Proofread SRT matches script_body character-by-character (numbers / homophones / proper names), word-level timestamps?
- SRT last segment end ≈ T_voice ±0.1s?
```

If the self-check fails:
- TTS params wrong → adjust tts_params and rerun Step 3.1 + 3.2
- SRT proofread error at a specific point → manually fix SRT then re-upload + update `corrected_srt_url`
- Both voice and script need changing (rare) → go back to Phase 02 to decide whether the script really needs changing

**Do not read `phases/04-segment-plan/PHASE.md` before the self-check passes.**

## Output Artifact: `artifacts/03_voiceover.json`

Format per Step 3.4a complete example. **Field descriptions**:

- `slot`: always `"voiceover"`
- `voiceover_url`: Full script single-pass TTS synthesis audio URL; Phase 06 cuts lipsync driving slices from this, Phase 09 Step 9.1 overlays it as the authoritative audio track at the end
- `corrected_srt_url`: Proofread word-level SRT URL; **Phase 04 segment cutting and Phase 06 audio cutting both start from this SRT** (Phase 09 subtitle burning uses Step 9.4 re-ASR)
- `T_voice`: ffprobe measured voiceover duration (seconds, precise decimal); Phase 04 segment cutting total budget (hard boundary `start_time[N-1] + duration[N-1] ≈ T_voice ±0.05s`)
- `tts_params`: Actual parameters submitted to TTS (for debug / re-run)
- `asr_notes`: Which ASR misrecognitions were manually fixed (audit trail)

## Next Phase Entry

After the self-check passes, read:

    phases/04-segment-plan/PHASE.md

Enter next phase.
