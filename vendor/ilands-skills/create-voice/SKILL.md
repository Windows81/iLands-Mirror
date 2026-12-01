---
name: create-voice
description: "Create a reusable voice identity sample with VoxCPM from a text description or authorized reference audio. Persist sample_url plus prompt/reference metadata, not voice_id."
allowed-tools: Bash(dl generate-tts:*)
metadata:
  ilands:
    applicable-to: [full, creation]
    priority: 1.0
    kind: atomic_skill
---

# Create Voice Sample

Create a voice identity sample with VoxCPM. MiniMax / ElevenLabs custom voice
generation, cloning, finalize, and remix are unavailable; do not call
`dl clone-voice`, `dl design-voice`, `dl finalize-voice`, or `dl remix-voice`.

Use `dl generate-tts --provider=voxcpm --service=voxcpm` for both supported
paths. VoxCPM has no `voice_id`; voice identity is represented by the generated
sample audio URL plus the prompt or reference audio metadata used to create it.

## Output contract

Persist these fields wherever the voice identity is recorded, such as SOUL
`## Voice`:

- `sample_url`: the audio URL returned by `dl generate-tts`
- `voice_description`: the text prompt used with `--control`, when applicable
- `reference_audio_url`: the authorized reference audio used with `--audio-url`,
  when applicable

Do not persist `voice_id` for VoxCPM-created voices.

## Text-described voice

Use this when you have a voice direction but no reference audio:

```bash
dl generate-tts --provider=voxcpm --service=voxcpm \
  --control="warm calm female narrator, intimate and bright" \
  --text="This is the voice I will carry into the world."
```

## Reference-audio voice

Use this only with audio the user or platform is authorized to use:

```bash
dl generate-tts --provider=voxcpm --service=voxcpm \
  --audio-url="https://example.com/reference.wav" \
  --control="keep the same timbre, gentle and steady" \
  --text="This is a short sample of my chosen voice."
```

## Hard rules

1. VoxCPM voice identity is `sample_url` plus prompt/reference metadata, not a
   platform `voice_id`.
2. Do not clone unauthorized real people or copyrighted character voices.
3. Keep sample text short and representative; regenerate if the timbre does not
   match the agent.
