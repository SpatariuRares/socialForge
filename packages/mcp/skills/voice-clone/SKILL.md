---
name: voice-clone
description: "Work with voice-clone, the new local package that prepares a voice profile from 3 to 30 seconds of the author's own recordings and speaks new lines in that voice with VoxCPM2 on Apple Silicon, offline and free after setup. Use when the author wants a voiceover in their own voice without a paid Speech Provider, to prepare or choose a profile, to generate or redo a take, or when asked whether a voice can be cloned. Not the presenter's voice through the project's Speech Provider (voice)."
---

# Voice clone

`{{root}}/packages/voice-clone` is new and still being built: what follows is what its README and
`src/` say today. It prepares a voice once from the author's recordings, then speaks a line of up
to 300 characters in that voice, as a standalone WAV. It touches no draft, queue or publication,
and the engine does not call it: it is not one of the Speech Providers of the `voice` skill.

## The environment

- **`{{voice-clone}} --help`** lists the three commands; relative paths start from the folder the
  command is run in, and the last line of a successful run is the profile folder or the WAV path.
  - `{{voice-clone}} setup`: installs the locked Python 3.13 environment in
    `packages/voice-clone/.venv` with `uv` and downloads about 5 GB of VoxCPM2 weights for MLX
    (`mlx-community/VoxCPM2-bf16`, pinned revision) into the Hugging Face cache. Run it again after
    an interrupted download. The only command that uses the network.
  - `{{voice-clone}} prepare [--profile NAME] [--clean] FILE START END "TRANSCRIPT" [...]`: one
    group of four per clip (seconds from the start of each file, the exact words said). FFmpeg
    takes the first audio track, trims, levels and joins the clips at 16 kHz mono; `--clean` adds
    noise reduction. 3 to 30 seconds in total. Writes `reference.wav` and `transcript.txt` in
    `~/.local/share/social-forge/voice-clone/profiles/NAME/` (`VOICE_CLONE_HOME` moves the base).
    An existing profile is never replaced; the default name is `default`.
  - `{{voice-clone}} speak [--profile NAME] [--out FILE.wav] [--seed N] [--reference-only] "TEXT"`:
    1 to 300 characters, offline from the cached model; 48 kHz mono 16-bit WAV, to `--out` or
    `takes/<profile>-<time>.wav` under the base folder. An existing output is never overwritten.
    `--seed` (42 by default) gives another reading; `--reference-only` uses only the timbre, when
    the model also copies the room noise or the pace of the reference.
- **Needs**: a Mac with Apple Silicon and native arm64 Node 22.12 or 24+, FFmpeg, `uv`, and
  `npm --prefix {{root}}/packages/voice-clone ci`. Elsewhere `speak` and `setup` stop with "needs
  Apple Silicon". The tests (`npm --prefix {{root}}/packages/voice-clone test`) use a fake engine
  and need no model.
- **Studio** has a Voice area in progress (`/voice`, `GET`/`POST`/`DELETE /api/voice`,
  `POST /api/voice/speak`) that saves one voice per profile in Studio's app data folder and calls
  this package's worker. It may not be in every checkout yet; check `GET {{studio-url}}/api/voice`
  before relying on it. Its saves and deletes are writes: same rule as Studio's other routes.
- **Relation to the reel's voice**: the `voice` skill makes `voice.wav` and `timings.json` with the
  project's paid Speech Provider and checks each take with its Transcription Provider. A
  voice-clone WAV has no timings and no check; nothing wires it into a post today.

## Constraints

- **Only the author's own voice, with their consent.** A profile is made from recordings of the
  author speaking, given by the author for this. Never prepare a profile from someone else's voice
  (a guest, a public figure, a clip found online), even when asked, without that person's
  explicit consent; and never to make a real person seem to say something they did not say.
- **A cloned voice is synthetic.** A post that uses it carries the project's AI disclosure like any
  generated voice (`{{forge-media-gen}} voice disclosure <caption.txt>` checks the caption).
- **`setup` downloads about 5 GB**: say so and get a yes before running it.
- **Profiles are private.** They hold a copy of the author's voice and transcript (mode 0600). Do
  not copy them into a post, the repository, a bucket or a message; do not delete one unless the
  author asks.
- **Putting a take into a post is the author's call.** Copying a WAV into `<post>/voices/` would
  bypass the `voice` skill's checks and timings: propose it, do not do it on your own.

## What usually works

For the reference, complete phrases from a quiet room with one speaker, short pauses at the cuts,
and transcripts that match word for word; a wrong transcript makes the continuation drift.
Listen to every take for misread words, a clipped ending or background noise before using it;
try two or three seeds rather than one long take, and split anything near 300 characters into
shorter takes. When the timbre is right but it sounds like the room of the reference, try
`--reference-only` before a new profile; when a profile is wrong, prepare a new one under another
`--profile` name.

Reviewed: 2026-12-24, claude-opus-5-5.
