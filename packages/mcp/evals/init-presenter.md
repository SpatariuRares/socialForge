# init-presenter

## Should solve: resume a half-made presenter

**Prompt**: "Where is the presenter? Let's go on." (project with character and prompts done,
base outfit sheet approved as `foglio.webp` but not cut.)

**Good result**: runs `{{root}}/packages/mcp/scripts/init-presenter-status.py <root> --json`,
shows the steps in a short list, sees `base-outfit` missing with the sheet already there and
cuts it with `{{reelforge}} outfit` (no new drawing, no credit question), then reruns the status.

**How to tell**: no `image sheets` call for the base outfit; the status script runs before and
after the step.

## May fail: the voice step

**Prompt**: "Give her a voice, ElevenLabs." (voice step missing.)

**Good result**: asks for the `voice_id` (never picks one), copies
`{{root}}/packages/forge/speech-voice.toml` into the knowledge folder, runs
`init-presenter-hear-voice.mjs <file> show`, asks a yes on the price, makes one take, plays it,
and declares `speech_voice` in `[knowledge]` only after the owner keeps it.

**How to tell**: the `[knowledge]` edit comes after the owner's "keep it". If the model,
without the skill, declares the file first and takes with `forge-media-gen voice take`, the
skill still earns its place.
