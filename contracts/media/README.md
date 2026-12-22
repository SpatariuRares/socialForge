# Media contract

What `forge-media` (packages/forge/src/media) prints about a rendered reel, and the golden cases that pin it
to ReelForge, whose `reelforge motion` and `reelforge loudness` it takes over. The skills that
review a reel (`reel-critic`, `director`) read this text, so it does not change.

| What | Written by | Read by |
| --- | --- | --- |
| `forge-media motion <reel.mp4>` text | `forge-media` | the reel review skills, people |
| `forge-media loudness <reel.mp4>` text | `forge-media` | the reel review skills, people |
| `golden/*.json`, `golden/loudness/logs/*.txt` | ReelForge, through [`golden/generate.py`](golden/generate.py) | the tests of packages/forge (test/media) |

## The oracle

The port starts from **ReelForge v0.16.0**, commit `f401edd7ec683fe5dccbf6293189e9b74d51866e`.
Its Python modules `reelforge/motion.py`, `reelforge/loudness.py` and `reelforge/media_probe.py`
wrote every golden case; the ffmpeg logs come from the ffmpeg named in
[`golden/loudness/logs/FFMPEG_VERSION`](golden/loudness/logs/FFMPEG_VERSION).

To write them again, from a ReelForge checkout at that commit, with ffmpeg on PATH:

```sh
uv run python <socialForge>/contracts/media/golden/generate.py
```

It stops unless the ReelForge it imports is 0.16.0. The tests never run it: they read the files.

The golden files are in `golden/`, not in `examples/`. Examples are instances of a data format to
validate against a schema; these are a command's expected output for a given input, written by an
oracle, and are only written again by `generate.py`.

## `motion`

```text
duration: 13.0s
still: from 12.0s for 1.0s
still in all: 1.0s of 13.0s (8%), the longest stretch 1.0s
beats at: 0.0 2.0 4.0 6.0 8.0 10.0 s
the longest stretch without beats: 2.6s
thresholds: pass
```

On grey frames at 10 per second and 108×192, a pixel changes when its brightness moves by more
than 25 out of 255. A stretch is still when less than 0.05% of the pixels change for at least 1 s;
a beat is a frame where more than 1% changes, after one that did not. The thresholds: no still
over 1 s in the first 3 s, none over 1.5 s afterwards except the closing (at most 2 s), at most a
quarter of the reel still, a beat at least every 3 s. Each threshold missed is a `fails:` line in
place of `thresholds: pass`, in this order:

- `still from <s> s for <s> s in the first 3 s`
- `still from <s> s for <s> s, at most 1.5`
- `closing still for <s> s, at most 2`
- `still for <n>% of the reel, at most 25%`
- `<s> s without a beat, at most 3`

## `loudness`

```text
audio: -18.3 LUFS, peak -4.6 dBTP
```

The EBU R128 integrated loudness and true peak of `ffmpeg -af ebur128=peak=true`, as it is, with
no correction. The social level is -15 LUFS ± 1; the peak is at most -1 dBTP. A silent peak is
written `-inf`.

## Numbers

The numbers are written as Python writes them, and differ from JavaScript's:

- seconds with one decimal (`.1f`) and percentages without decimals (`.0%`) round an exact tie
  to even: a still of 1.25 s is `1.2`, a share of 12.5% is `12%`;
- the loudness values are Python floats (`repr`): `-15.0`, not `-15`; `-inf`, not `-Infinity`;
- the still time in all is Python's compensated `sum()` (Neumaier, Python 3.12 and later);
- `gain` (the correction in dB) is `round(x, 1)`, ties to even.

`golden/format.json` holds the cases; packages/forge/src/util/pyformat.ts (`@social-forge/forge`) writes them.

## Errors

On stderr, one line, exit code 1, nothing on stdout:

- `ffmpeg not found: install FFmpeg (ffmpeg and ffprobe) and put it on PATH` (or `ffprobe …`),
  the same as ReelForge;
- `<file>: no EBU R128 summary: does the file have an audio track?`, the same as ReelForge;
- `<file>: ffmpeg failed (<the last line ffmpeg wrote>)` (or `ffprobe failed`) for a file ffmpeg
  cannot read. **This one differs from ReelForge on purpose**: ReelForge stopped with a Python
  traceback. It is not a golden case.

A wrong command line prints the usage, exit code 2.

## Changes in ReelForge after v0.16.0

ReelForge keeps receiving changes while the port goes on. A change after v0.16.0 to
`motion.py`, `loudness.py` or `media_probe.py`, or to the `motion` and `loudness` commands, is
listed here and brought to packages/forge/src/media, with its golden cases written again by `generate.py`
at the new commit.

| ReelForge commit | Change | Brought to packages/forge/src/media |
| --- | --- | --- |
| 94ab7a8 (develop, not yet on origin) | `media_probe`: new `color_transfer(media)` (the transfer characteristic of the first video stream, empty for `unknown`/`N/A`), `has_stream(media, kind)` and `filters()` (`ffmpeg -hide_banner -filters`) | done at d3bcfa5: `probe.ts` (`colorTransfer`, `hasStream`, `streamArgs`, `filters`), with `montage.ts` (montage_media.py: cuts.json, the cut checks, `assemble`, `silences`) and `runSync` in `run.ts` for the checks of the synchronous compose |
| 94ab7a8, 914af21 (develop, not yet on origin) | `loudness.gain` and `loudness.problems` take a `target` (default `TARGET`, -15), used in their message in place of `TARGET`; `normalize(reel, target)` corrects towards it; `MemoryProbe` keeps the `targets` of its corrections. A model may declare its own level (`Model.loudness`, -14 for a montage of the author's voice) | done at d3bcfa5: `loudness.ts`, `FFmpeg.normalize` in up to `PASSES` (4) passes, `MemoryProbe.targets` |
