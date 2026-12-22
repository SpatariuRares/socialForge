# Media

Measures rendered reels with ffmpeg and ffprobe: their motion (still stretches, beats) and their
loudness (EBU R128), and corrects the loudness towards the level of the reel's model (-15 LUFS,
-14 for a montage) in up to four passes. `montage.ts` (ReelForge's montage_media.py, d3bcfa5)
checks the cuts of a montage, assembles its footage and voice and finds the speech ranges of a
clip, every call through `run.ts` (`runSync` for the checks of the synchronous compose). It takes over
`reelforge motion` and `reelforge loudness`: same text, character for character, pinned by the
golden cases of [`contracts/media`](../../../../contracts/media/README.md).

## Install

You need Node.js 22.12 or later, and FFmpeg (`ffmpeg` and `ffprobe`). From the repository root:

```sh
npm --prefix packages/forge ci          # installs and builds dist/
npm install -g ./packages/forge          # puts forge-media on the PATH
forge-media --help
```

Without a global install, run `node packages/forge/dist/media/bin.js` in its place.

The binaries come from `FORGE_FFMPEG` and `FORGE_FFPROBE` when set, else from PATH.

## Commands

```sh
forge-media motion <reel.mp4>     # still stretches, beats and thresholds of a reel
forge-media loudness <reel.mp4>   # the loudness of a reel (LUFS and peak), as it is
```

The text of each, its thresholds and its errors are in
[`contracts/media`](../../../../contracts/media/README.md#motion). An error is one line on stderr with
exit code 1; a wrong command line prints the usage with exit code 2.

## Library

`@social-forge/forge` exports what the engine needs from a rendered reel:

| Export | What |
| --- | --- |
| `FFMPEG`, `FFmpeg` | the probe: `hasAudio`, `loudness`, `normalize` (in place, towards -15 LUFS, video copied), `motion` |
| `MemoryProbe` | the probe for tests: values set in advance, the files it measured |
| `duration`, `videoSize`, `jpeg`, `animation`, `loopSeconds` | the length of a file, the size of its video, a PNG as JPEG, an animated image as a looping MP4 |
| `motion`, `loudness` | the measures and the thresholds, without ffmpeg |
| `MediaError`, `MISSING`, `run`, `binary` | the one-line error, and how ffmpeg is found and run |
| `pyformat` | numbers written as Python writes them, re-exported from `@social-forge/forge` (packages/forge/src/util/pyformat.ts) |

Every function that runs ffmpeg is async and takes a `Runner`, so a test can replace it.

## Tests

```sh
npm --prefix packages/forge test -- --project media
```

The golden cases run everywhere. The tests on real files make a one-second video with ffmpeg and
are skipped when ffmpeg or ffprobe is missing.
