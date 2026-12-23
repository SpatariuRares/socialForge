# forge

`@social-forge/forge` is the ReelForge engine of this repository in one package: `reelforge`,
ReelForge 0.16.0's command line, and the libraries it runs, with the montage reel of ReelForge's
develop (d3bcfa5). Its version, which `reelforge info`
reports as the engine, starts at 0.16.0. It was fourteen packages; each is now an area, a folder
of `src/` with its tests in the same folder of `test/`, and each keeps its README.

## Use

```sh
npm --prefix packages/forge ci               # installs and builds dist/
packages/forge/dist/cli/bin.js --help        # or `reelforge` once linked (npm link)
reelforge check skydive
reelforge render skydive
```

It runs on macOS and Linux. Windows is not supported: the engine takes only paths that start with
`/` as absolute, so there it does not find `reelforge.toml`.

## The areas

| Area | What | Was | README |
| --- | --- | --- | --- |
| `src/project` | reads and checks a project: reelforge.toml, the brand pack and its texts, the page types, the Providers; `init`, `info`, `provider` | packages/project | [project](src/project/README.md) |
| `src/models` | the models and blocks of a post, its composition, the loader of a brand pack's own models and blocks | packages/models | [models](src/models/README.md) |
| `src/compose` | the Scene Plans of a post, its cover, the reference of the examples, the Three.js models; `sync`, `reference`, `three` | packages/compose | [compose](src/compose/README.md) |
| `src/content` | the checks, the Handoff contract, the delivery and the moves of a post; `check`, `facts`, `handoff`, `deliver`, `approve`, `mark-published`, `hook-check` | packages/content | [content](src/content/README.md) |
| `src/render` | the render with HyperFrames; `fill`, `render`, `montage`, `browser ensure` | packages/render | [render](src/render/README.md) |
| `src/repository` | the content repo with the system git; `push` | packages/repository | [repository](src/repository/README.md) |
| `src/media` | the motion and the loudness of a rendered reel, the footage of a montage, with ffmpeg; `motion`, `loudness` | packages/media | [media](src/media/README.md) |
| `src/images` | the images with the project's Image Providers (codex, agy, an OpenAI-compatible server), the registry of the Providers, the keys in the credential store | packages/media-gen | [media-gen](src/images/README.md) |
| `src/assets` | reads what the media tools wrote: the Voiceover, the presenter track, the outfit poses | packages/assets-read | [assets-read](src/assets/README.md) |
| `src/reader` | the reader test's seam with the engine (choice.json: `guard`, `readerSummary`, `chosen`), its settings, scores and ranking | packages/reader-test | [reader-test](src/reader/README.md) |
| `src/reel` | the presenter's voice, its transcription check, the presenter track and its visemes and poses, the `forge-media-gen` command line; `image`, `illustration`, `presenter-track` | packages/media-gen | [media-gen](src/images/README.md) |
| `src/reel/presenter` | the presenter cut from her sheets; `outfit`, `expressions`, `mouths`, `eyelids`, `import-mascot` | packages/presenter | [presenter](src/reel/presenter/README.md) |
| `src/carousel` | the `variants` command line of the reader test (check, record, rank, pick, unpick) | packages/reader-test | [reader-test](src/reader/README.md) |
| `src/cli` | `reelforge`: every command and alias of cli.py dispatched in process to the area that ported it | packages/reelforge | [reelforge](src/cli/README.md) |
| `src/util` | numbers written as Python writes them (`pyformat.ts`); where a tool is (`tool-lookup.ts`) | packages/pyformat, packages/tool-lookup | [util](src/util/README.md) |

The areas every format shares (all but `reel`, `carousel` and `cli`) never import from `reel/`
or `carousel/`; `test/boundaries.test.ts` fails if one does.

The files the engine reads at run time are at the root of this package, next to `dist/`:
`page_types/` (project), `blocks/` (models), `examples/` (compose), `formats/`, `assets/` and
`three/` (render), `guides/` and `speech-voice.toml` (the voice), `licenses/` (the presenter),
and `hooks/`, the Claude Code plugin hook registration on `dist/cli/bin.js` (the plugin root is
this folder).

## Montage

A montage reel (`"format": "montage"`, ReelForge d3bcfa5) is cut from the author's own footage.
The clips live outside the post folder, in the folder `footage` of copy.json names (relative to
the project root, e.g. `media/<post>/`), so the delivery fingerprint never hashes them.
`<post>/cuts.json` lists the cuts in order:

```json
[{"clip": "take4.mov", "in": 0.0, "out": 5.8},
 {"clip": "take4.mov", "in": 5.9, "out": 16.62, "zoom": 1.12, "focus": [0.45, 0.47]}]
```

`zoom` (default 1.0) punches in around `focus` (x, y from 0 to 1, default `[0.5, 0.5]`).
`reelforge montage assemble <post>` writes `<renders>/<post>/montage/footage.mp4` (1080x1920,
30 fps, H.264, HLG and PQ tone-mapped to SDR) and `<post>/voices/voice.wav` (the cut audio,
cleaned); it encodes again only when cuts.json, a clip or the engine version change.
`reelforge montage silences <post> [--json]` prints the speech ranges of each clip and writes
nothing. A clip without video (a voice over) needs `backdrop`, a video or still of the footage
folder looped under it.

When the post has a `bloopers.json`, whoever writes cuts.json reads it first: it holds what the
author said about each take while recording it, the director's notes and the suspected stumbles,
in seconds of the clip. [contracts/bloopers](../../contracts/bloopers/README.md) says in which
order to read them and how much each one weighs.

The copy.json of a montage:

```json
{"format": "montage", "formats": ["reel"], "footage": "media/my-reel/", "caption": "…",
 "cover_at": 2.4, "opener": {"until": "sta"},
 "inserts": [{"at": "lunedì", "seconds": 3, "image": "shots/launch.jpg", "kind": "panel",
              "zoom": {"x": 0.3, "y": 0.2, "scale": 1.2},
              "source": "https://www.anthropic.com/news/…"}]}
```

- `cover_at`: the second of the cut timeline used as the cover (default 0).
- `opener`: a voice-message bubble over the camera until that word.
- `inserts`: images of the post folder anchored to a word, for `seconds`; `panel` covers the
  camera, `card` floats over it, `sticker` is the cut-out image alone, small, beside the author,
  one side then the other; `zoom` eases toward a point; `source` is a research url of
  facts.json. Inserts must not overlap.
- A word ref is `"<word>"` (its first occurrence) or `"<word>#<n>"` (the n-th) in
  `<post>/words.json`, the spoken words on the cut timeline (`[{"word", "start", "end"}]`),
  matched without case or punctuation. The engine never transcribes: words.json is written
  outside it (ReelForge's `montage` skill and its words.py script are not ported) and the author
  corrects it. The engine writes `voices/timings.json` from it.

The render needs `montage assemble` first. HyperFrames plays footage.mp4 muted under voice.wav,
draws the captions word by word (up to 3 words or 15 characters) and the overlays, and the reel
is mixed at -14 LUFS (each model declares its level; the others stay at -15). The music of the
brand pack (`[style] music`) plays under the voice, as in the other reels.

## Commands

`reelforge` is the command. The older commands of the areas stay as bins because something
names them: the command map of `src/cli/commands.ts` (`forge-project`, `forge-media`,
`forge-presenter`, `forge-media-gen`, `forge-reader-test`, `forge-content`, `forge-render`),
the messages of the areas (`forge-content check` in the hook, `forge-render browser ensure`,
`forge-repository push` after an `ask` commit) and the commands only they have
(`forge-media-gen voice` and `key`, `forge-render browser ensure`, `forge-repository push`).

## Tests

```sh
npm --prefix packages/forge ci
npm --prefix packages/forge run typecheck
npm --prefix packages/forge test                         # every suite
npm --prefix packages/forge test -- --project content    # one suite
npm --prefix packages/forge run test:compat              # the golden cases through reelforge
```

`vitest.config.ts` has one project per package the engine was merged from (`pyformat`, `media`,
`project`, `assets-read`, `presenter`, `tool-lookup`, `media-gen`, `models`, `reader-test`,
`repository`, `content`, `compose`, `render`, `reelforge`), each with the settings it had, plus
`boundaries`. They need git and ffmpeg.
