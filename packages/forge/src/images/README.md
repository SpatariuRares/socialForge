# media-gen

`@social-forge/forge` makes the media of a ReelForge post with the project's Providers, as
ReelForge 0.16.0 does: the images (Codex, agy or an OpenAI-compatible image server), the
presenter's voice (ElevenLabs or an OpenAI-compatible speech API, checked by a Transcription
Provider) and the presenter track that lip syncs her. Its command, `forge-media-gen`, takes over
`reelforge illustration`, `image` and `presenter-track` and the voice skill's `voice.py` with the
same output and the same files; the contract, its tolerance and its golden cases are in
[`contracts/media-gen`](../../../../contracts/media-gen/README.md).

## Commands

```sh
forge-media-gen illustration <name> "<subject>"                 # an illustration in the presenter's style, among the drafts
forge-media-gen image <kind> <name> <prompt.txt> [references…]  # sheets, memes or illustrations, among the drafts
forge-media-gen presenter-track <name>                          # voices/presenter-track.json from voice.wav
forge-media-gen voice lines <script.json> <folder>              # the voice of a script, checked; voice.wav and timings.json
forge-media-gen voice take <folder> "<text>" [seeds…]           # variants of one sentence
forge-media-gen voice pick <folder> <n> <take.mp3>              # block n becomes that take
forge-media-gen voice phrases <folder> [offset]                 # the spans of speech
forge-media-gen voice disclosure <caption.txt>                  # the caption says the voice is AI
forge-media-gen voice show | guide                              # the voice settings, the Script Guide
```

Run them in a ReelForge project: they read reelforge.toml and brand.toml through
`@social-forge/forge`. `illustration` needs ImageMagick 7 (`magick`) on the PATH, the voice
commands FFmpeg (`ffmpeg`, `ffprobe`, or `FORGE_FFMPEG` / `FORGE_FFPROBE`). An error is one line on
stderr with exit code 1; a wrong command line prints the usage with exit code 2.

Keys come from the credential store (`@napi-rs/keyring`, service `social-forge-media-gen`,
account `<VARIABLE>:<kind>`), then the environment variable ReelForge reads, then `.env.local` and
`.env`; codex and agy from `FORGE_CODEX` / `FORGE_AGY`, then the login shell's PATH, then the usual
install folders (packages/forge/src/util/tool-lookup.ts's lookup). Both are described in the contract. `forge-media-gen key set <VARIABLE> <kind>`
saves the key read from standard input in the store and `key delete` removes it (`setKey` and
`deleteKey` in the library); the key is never printed.

## Library

| Export | What |
| --- | --- |
| `register`, `IMAGE_PROVIDERS`, `SPEECH_PROVIDERS`, `TRANSCRIPTION_PROVIDERS` | the registry of the Providers: `register(provider)` adds an `ImageProvider`, `SpeechProvider` or `TranscriptionProvider` here and its name and settings to packages/forge/src/project's registry, and returns the function that takes it out |
| `images`, `imageProviders` | `generate`, `illustration`, the drafts folders; the codex, agy and openai-compatible adapters |
| `voice`, `speechProviders`, `speechSettings` | the voice commands as functions, the Speech and Transcription adapters, the voice settings |
| `visemes`, `poseTrack`, `presenterTrack`, `voiceover`, `reel`, `wav` | the presenter track step, its pose changes, its file (`write`, `read`, `talkingScene`), the Voiceover, the reel scenes of the engine models, Python's wave reader |
| `credentials`, `tools`, `http`, `context` | the key lookup (`secret`, `openKeyring`, `memoryStore`), the codex/agy lookup (`systemTools`, `fixedTools`), the HTTP failures, the `Context` every Provider gets |
| `main`, `USAGE`, `MediaGenError` | the command line, and the one-line error of every command |

The files keep ReelForge's snake_case keys and Python's JSON.

## Packaging

The readers of the Voiceover, of the presenter track file (`presenterTrack.read`) and of WAV
files live in packages/forge/src/assets, which has no native module; `voiceover`, `presenterTrack` and
`wav` give them again, stopping with `MediaGenError` as before.

The credential store binding, `@napi-rs/keyring`, ships prebuilt binaries per platform
(`@napi-rs/keyring-<platform>`), optional dependencies installed for the current one. In an
Electron app keep them out of the asar archive and install for the target platform.

## Tests

```sh
npm --prefix packages/forge ci
npm --prefix packages/forge test -- --project media-gen
```

`test/golden.test.ts` replays every case of `contracts/media-gen/golden/`; the other tests are
those of ReelForge for the same modules. No test calls a Provider, opens the credential store or
runs the real codex or agy (`test/setup.ts`).
