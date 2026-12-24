---
name: voice
description: Make the presenter's voice for a Social Forge reel - a tagged script, synthesis with the project's Speech Provider (ElevenLabs or OpenAI-compatible), a check by its Transcription Provider and by the author's ear, then voice.wav and timings.json. Use when a reel needs the voice, to redo a line that sounds wrong, or to try a new Speech Model.
---

# Voice

The Speech Provider of the project (`providers.speech`: `elevenlabs` by default, or
`openai-compatible`, any `POST /v1/audio/speech` server) speaks; the Transcription Provider
(`providers.transcription`, an OpenAI-compatible server such as Whisper) checks the takes.

## The environment

`{{forge-media-gen}} voice <command>`, from the project root, is the voice: the TypeScript port of
the plugin's `voice.py`, same files and output. `{{forge-media-gen}} --help` lists it.

- `voice show`: the voice, both Providers, their settings (key variable names, never keys) and the
  file names (`[files]` of the voice file may rename them). When it stops, its one line names what
  is wrong: no `speech_voice` in `[knowledge]`, a missing section or setting, a placeholder left
  from the template, a bad `script_guide`.
- `voice guide`: the Script Guide in use, its path and text: which tags exist and whether the
  model performs them (`tags: performed`) or they are stripped (`tags: none`), pauses,
  respellings. The shipped guides are in `{{root}}/packages/forge/guides/<provider>/<model>.md`
  (`default.md` otherwise); the brand pack overrides one with `script_guide` in the provider's
  section.
- `voice lines <post>/voices/script.json <post>/voices`: every block synthesized, trying the seeds
  until the Transcription Provider recognises the text (`pass_ratio`), else the best take kept.
  With no transcription it keeps a take and says so: paid audio is never thrown away. A rerun
  skips blocks that already have `line-N.wav`. Writes `voice.wav`, `voice.mp3`, `timings.json`
  (with per-word `words` when the provider times words; `words = false` in `[check]` turns that
  off).
- `voice take <voices> "<text>" <seeds…>` and `voice pick <voices> <n> <take.mp3>`: redo one block.
  `voice phrases <voices> [offset]`: speech spans, for a manual check of the alignment.
  `voice disclosure <caption.txt>`: fails when the caption lacks the `ai_disclosure` line (passes
  when the project declares none).
- `{{forge-media-gen}} key set <VARIABLE> speech|transcription` stores a key, read from standard
  input, in the credential store; otherwise keys come from the environment or the project's
  `.env.local` / `.env`.
- The voice file is the `speech_voice` file of `[knowledge]`; its template, with every field
  commented, is `{{root}}/packages/forge/speech-voice.toml` (its comments still say `voice.py`:
  read `{{forge-media-gen}} voice`).
- `{{reelforge}} fill` and `render` align the video on `voice.wav` and `timings.json` on their
  own; `{{reelforge}} presenter-track <post>` must run again after the audio changes, or her lips
  follow the old one.

Read, when declared: `presenter_character` (how she speaks: the tone of the tags), `voice` (how the
page writes; `speech_voice` is how it sounds) and `speech_notes` (respellings, names kept on screen,
past problems).

## Constraints

- **Every take is paid.** Each seed of `lines` and each take is billed: say how many characters or
  attempts a run sends and get a yes first. ElevenLabs free: 10,000 credits a month (one per
  character), MP3 only, and only your own or default voices through the API (Voice Library voices
  answer HTTP 402 `paid_plan_required`). OpenAI-compatible APIs have no seed: each attempt is a new
  take and the seed only names the file.
- **Keys stay secret.** Only the engine reads them. Never read, print or pass a key or `.env`
  file; when a command is blocked for touching a secret, the user runs it.
- **The author approves the script before synthesis**, and the audio after it: send `voice.mp3`
  and wait for an ok. The transcript catches missing, extra or mangled words; it does not hear
  stress or tone. The ear decides.
- **The voice file is the author's**: a missing one is copied from the template, but the provider
  settings and the `[knowledge]` line are theirs to fill. Never guess or pick a `voice_id`.
- **No real person's voice**, cloned or sampled.
- **AI disclosure.** When the voice declares `ai_disclosure`, the line goes into the caption of
  `copy.json` (never only the rendered file) and Meta's AI label goes on at publishing. Whether to
  declare `synthetic` / `ai_disclosure` is the project's choice: neither ask for it nor refuse it.

## What usually works

The script is `voices/script.json` in the post folder, `{"tags": [...], "pauses": [...]}`, one
block per reel scene in order, in `page.language`. More blocks than scenes stop `fill` and
`render`. The first block does not repeat the on-screen hook: the screen has the short line, the
voice completes it. Pauses around 0.35 s, 0.6-0.75 before a turn, 0 on the last block; a longer
pause inside a block is a new block. A word with the wrong stress is respelled in that block only
and noted in `speech_notes`; a name that never comes out right goes on screen instead. A word the
transcriber always spells differently goes in `[check.same]`, not in the script.

A new model or voice is compared with the current one before switching: [bench.md](bench.md).

Reviewed: 2026-12-24, claude-opus-5-5.
