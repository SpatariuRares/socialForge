# forge

`@social-forge/forge` is the ReelForge engine of this repository in one package: `reelforge`,
ReelForge 0.16.0's command line, and the libraries it runs. Its version, which `reelforge info`
reports as the engine, starts at 0.16.0. It was fourteen packages; each is now an area, a folder
of `src/` with its tests in the same folder of `test/`, and each keeps its README.

## Use

```sh
npm --prefix packages/forge ci               # installs and builds dist/
packages/forge/dist/cli/bin.js --help        # or `reelforge` once linked (npm link)
reelforge check skydive
reelforge render skydive
```

## The areas

| Area | What | Was | README |
| --- | --- | --- | --- |
| `src/project` | reads and checks a project: reelforge.toml, the brand pack and its texts, the page types, the Providers; `init`, `info`, `provider` | packages/project | [project](src/project/README.md) |
| `src/models` | the models and blocks of a post, its composition, the loader of a brand pack's own models and blocks | packages/models | [models](src/models/README.md) |
| `src/compose` | the Scene Plans of a post, its cover, the reference of the examples, the Three.js models; `sync`, `reference`, `three` | packages/compose | [compose](src/compose/README.md) |
| `src/content` | the checks, the Handoff contract, the delivery and the moves of a post; `check`, `facts`, `handoff`, `deliver`, `approve`, `mark-published`, `hook-check` | packages/content | [content](src/content/README.md) |
| `src/render` | the render with HyperFrames; `fill`, `render`, `browser ensure` | packages/render | [render](src/render/README.md) |
| `src/repository` | the content repo with the system git; `push` | packages/repository | [repository](src/repository/README.md) |
| `src/media` | the motion and the loudness of a rendered reel, with ffmpeg; `motion`, `loudness` | packages/media | [media](src/media/README.md) |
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
