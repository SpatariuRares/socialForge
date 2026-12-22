# Assets-read contract

What `@social-forge/forge` (packages/forge/src/assets) reads of a post, as ReelForge v0.16.0
reads it: the Voiceover, the presenter track and the outfit poses of the presenter. The formats
are those of the writers (contracts/media-gen, contracts/presenter); nothing here writes a file.

| What | Written by | Read by |
| --- | --- | --- |
| `content/<state>/<post>/voices/voice.wav`, `timings.json` (or the names `[files]` of the `speech_voice` settings gives) | the voice commands (packages/forge/src/reel) | `voiceover.found`, `wordStarts` |
| `content/<state>/<post>/voices/presenter-track.json` (version 1) | `presenter-track` (packages/forge/src/reel) | `presenterTrack.read` |
| `<presenter.folder>/<outfit>/<pose>.png`, `[presenter.roles]` of brand.toml | packages/forge/src/reel/presenter, people | `presenter.pose`, `wardrobe` |
| `golden/cases.json` | ReelForge, through [`golden/generate.py`](golden/generate.py) | the tests of packages/forge (test/assets) |

## The oracle

ReelForge v0.16.0, commit `f401edd7ec683fe5dccbf6293189e9b74d51866e`. From a checkout at that
commit:

```sh
uv run python <socialForge>/contracts/assets-read/golden/generate.py
```

It stops unless the ReelForge it imports is 0.16.0. Each case is a project in a temporary folder
and one reader called in a fresh Python process from it; the case keeps what the reader returned,
the one line it stopped with, or the exception it raised. `<ROOT>` is the project folder. The
types are in [`golden.ts`](golden.ts).
