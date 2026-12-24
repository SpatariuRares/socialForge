# Voice Clone

Prepare a voice once, then speak a new line in that voice. This package runs
independently of Studio and Forge. It writes standalone WAV files and leaves
drafts, queues and publishing alone.

## Quick start

Use a Mac with Apple Silicon, native arm64 Node.js 22.12 or 24+, FFmpeg and
[uv](https://docs.astral.sh/uv/). In this directory, run the following once.

```sh
npm ci
npm start -- setup
```

Setup installs the locked Python 3.13 environment in `.venv` and downloads
about 5 GB of [VoxCPM2 weights for MLX](https://huggingface.co/mlx-community/VoxCPM2-bf16)
into the Hugging Face cache. You can run setup again after an interrupted download.
Preparation uses FFmpeg. Synthesis works offline with the cached model.

Choose one or more complete phrases from recordings of your own voice.
Start and end are seconds from the beginning of each file. Replace the example
times and transcripts with exactly what you said. Keep pauses around each cut
short. Use 3 to 30 seconds in total, preferably in a quiet room with one speaker.

```sh
npm start -- prepare --clean \
  ~/Music/first.m4a 1.0 5.3 "Oggi sono uscito presto e ho fatto un giro in bici." \
  ~/Music/second.mp4 8.2 12.4 "Al ritorno mi sono fermato a prendere il pane."

npm start -- speak "Mi ero dimenticato di dirti che domani parto." --out ~/Music/demo.wav
```

From the repository root, replace `npm start --` with `npm run voice-clone --`.
The last line of a successful run prints the profile directory or the WAV path.

## Profiles and takes

- Repeat the four arguments `FILE START END TRANSCRIPT` for each clip.
  Preparation uses the first audio track, trims and levels each clip, then
  joins them in order at 16 kHz mono. `--clean` applies extra background noise
  reduction. Omit it for clean recordings.
- The default profile is named `default`. Add `--profile quiet` to both commands
  for a separate profile. Existing names and output files are protected.
- The [VoxCPM2 cloning method](https://huggingface.co/openbmb/VoxCPM2)
  uses the same audio as a speaker reference and a continuation prompt with
  the transcript. No training step is needed. Try `speak --reference-only`
  to use just the timbre when the model also copies room noise or speaking pace.
- Use up to 300 characters per take. Change `--seed 42` to try another reading.
  The output is 48 kHz mono, signed 16-bit PCM WAV. Listen for misread words,
  a clipped ending or unwanted background noise before using it.
- Profiles contain a copy of the selected audio and its transcript. Keep them
  private. They live in `~/.local/share/social-forge/voice-clone/profiles/NAME/`.
  Without `--out`, recordings go to `takes/` under the same base directory.
  Set `VOICE_CLONE_HOME` to move the base directory for a run. Removing a
  profile folder forgets the reference. The original recordings and exported
  takes are separate.

## Studio and desktop hosts

Select the Studio channel and open [Voice](../studio/README.md#voice) to
choose its recordings. To reuse a CLI profile, select `reference.wav` and
`transcript.txt` together in Studio. Leave the full selection and noise
reduction off to preserve the prepared samples.

The [local worker](../../contracts/voice-clone/README.md) runs one job in
a temporary directory supplied by the host. It never uses the CLI profile
directory. Both entry points use the same preparation and VoxCPM2 code.

## Development

`npm test` exercises the CLI with generated PCM fixtures and a fake engine.
Install FFmpeg to run all audio tests. `npm run typecheck` checks the TypeScript.
Neither command needs Python, the model, personal recordings or a GPU.
