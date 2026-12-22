# reelforge contract

What `@social-forge/forge` (packages/forge/src/cli) takes over from ReelForge: the `reelforge`
command line itself, `cli.py` (`main`, `run`, `print_help`, `ready`, `options`), on the packages
of this repository. Each command runs in process through the `main` of the package that ported
it; the shim keeps what cli.py does around the commands: the order of hook-check, init, the help
and provider before the project is read, the project read before any command, the engine options,
the aliases, `--provider=`, the match of each command line, and the USAGE of a wrong one, exit 1.
Its version starts at **0.16.0**, the one `reelforge info` reports as the engine.

No file format, key of reelforge.toml, folder or command changes: USAGE is cli.py's, byte for
byte, and no command was added to it.

## The oracle

**ReelForge v0.16.0**, commit `f401edd7ec683fe5dccbf6293189e9b74d51866e` (Python 3.14). From a
ReelForge checkout at that commit, with ffmpeg on the PATH:

```sh
uv run python <socialForge>/contracts/reelforge/golden/generate.py
```

It stops unless the ReelForge it imports is 0.16.0. It writes `golden/cases.json` with:

- `commands`: what cli.py knows, read from the module and, with `ast`, from its source: USAGE,
  COMMANDS, ALIASES, HELP, the engine options, `--provider=` and the drawing commands, the kinds
  of `image` (images.KINDS), the pieces of `render` (render.PARTS), provider's usage, the line of
  `case _` in `_variants` and `_three`, every `case` of `run` (pattern, command word, guard) and
  the commands `main` runs before `run`;
- `cases`: `reelforge <argv>` steps in fresh processes on small projects, **with no fake**:
  PATH the system folders and ffmpeg's, HOME under the case, SHELL `/bin/sh`, so no Provider CLI
  is found. Wrong command lines, the sub-usage of variants and three, the help (with and without
  a project), no project, `--provider=`, info, provider, init, motion and loudness (a one-second
  MP4 made by ffmpeg), check, handoff, facts, approve and mark-published without a repo, the
  engine options, record, the presenter commands without a presenter, the drawing commands
  without a Provider CLI, three and reference without their tables, variants without a reader
  test, hook-check. Each step keeps stdout, stderr, the exit code and the files written and
  removed. Two runs write the same file.

## The tests

| Test | What |
| --- | --- |
| `test/commands.test.ts` | the **command map**: every command of USAGE, every alias, every `case` of cli.run and the commands main runs before it map to a package (`COMMANDS`) or to `NOT_PORTED` with a reason; nothing else is mapped; the texts are cli.py's; `info` reports this package's version |
| `test/golden.test.ts` | every case of `cases` through the shim, byte for byte (record excepted, below) |
| `test/end-to-end.test.ts` | `reelforge approve`/`mark-published` on the content repo cases of contracts/repository (real git, `FORGE_PUSH=always`, then the default `ask`), `reelforge render` on two render cases of contracts/render (fake HyperFrames and ffmpeg) |
| `test/hook.test.ts` | the plugin hook registration (below) |
| `npm run test:compat` | the golden cases of every package that ported a command, written by ReelForge with their fakes (the Renderer, HyperFrames, ffmpeg, the Providers, git), run through the shim instead of the package's main (`REELFORGE_SHIM=1` in each package's golden test), ReelForge's wrong command lines expected byte for byte; it prints the counts per package and per command |

## The command map

| ReelForge 0.16.0 | Runs in | Through |
| --- | --- | --- |
| `init`, `info`, `provider` | packages/forge/src/project | `forge-project` main |
| `motion`, `loudness` (`livello`) | packages/forge/src/media | `forge-media` main, after the engine options are stripped (it reads no project) |
| `outfit`, `expressions` (`espressioni`), `mouths`, `eyelids`, `import-mascot` | packages/forge/src/reel/presenter | `forge-presenter` main |
| `image` (`immagine`; kinds `fogli`, `meme`, `illustrazioni`), `illustration` (`illustrazione`), `presenter-track` | packages/forge (src/images, src/reel) | `forge-media-gen` main |
| `variants check\|record\|rank\|pick\|unpick` | packages/forge (src/reader, src/carousel) | `forge-reader-test` main |
| `check`, `facts`, `handoff`, `approve`, `mark-published`, `hook-check` | packages/forge/src/content | `forge-content` main, `onTransition` = packages/forge/src/repository's `gitTransition` |
| `deliver` | packages/forge/src/content | `forge-render` main, which plugs the Renderer into content |
| `sync`, `reference` (`riferimento`), `three check\|preview` | packages/forge/src/compose | `forge-render` main, which plugs the Renderer into compose |
| `fill`, `render` (pieces `carosello`, `immagine`, `didascalia`) | packages/forge/src/render | `forge-render` main |
| `--help`, `-h`, `--example`/`--esempio`, `--content=`, `--out=`, `--provider=` | the shim | cli.py's order and lines |
| `record` | not ported | the local record of a post published by hand is Studio's: Studio is the one writer of publication.json in this repository (contracts/content) |
| `reelforge.cli_extension` (`checked`, `options`, `ready`, `run`) | not ported | only auxio's Python pipeline uses it (social/build.py, `ready()`, `options()`, `checked()`, `run()` as `run_engine`); no brand pack does. A TypeScript wrapper calls this package's `main` and `matched`; a TypeScript cli_extension waits on the decision about auxio's pipeline |

`voice` is not a command of cli.py 0.16.0 (it is the voice skill's script, packages/forge/src/reel's
`forge-media-gen voice`): `reelforge voice` is a wrong command line, as in ReelForge.

**Exit codes.** A package that still finds a matched command line wrong prints its own usage and
exits 2; the shim holds that usage back and prints ReelForge's text instead (USAGE; for
`variants` and `three` their line; for `provider` its usage), exit 1. Every other exit is the
package's (hook-check's 2, check's 3, rank's 1 without finalists).

**The project read first.** As cli.ready: reelforge.toml, the brand pack, its blocks and models,
not the `[texts]` of brand.toml (packages/forge/src/models' `openScope` reads them, so a brand pack whose
texts do not hold is read without them). The warnings of brand.toml are said by the package that
runs the command (it reads the project again), by the shim itself for motion and loudness.

**What it plugs in.** `approve` and `mark-published` commit with packages/forge/src/repository
(`FORGE_PUSH`: `never`, `ask`, the provisional default, `always` as ReelForge; the `push` option
of `Place`); `fill`, `render`, `deliver`, `sync`, `reference` and `three` render with
packages/forge/src/render's HyperFrames.

## The plugin hook

ReelForge's plugin registers, in `hooks/hooks.json`, `hooks/check-post.sh` as a PostToolUse hook
on `Write|Edit|MultiEdit` (timeout 90 s); the script lets through only a payload whose
`file_path` is a copy.json or facts.json and runs `reelforge hook-check` from the PATH (missing:
a message with the `uv tool install` line, exit 2). This package has the same registration in
`packages/forge/hooks/`, ready for when the plugin moves:

| ReelForge 0.16.0 | Here |
| --- | --- |
| `hooks/hooks.json` | `hooks/hooks.json`, the same JSON (`"${CLAUDE_PLUGIN_ROOT}"/hooks/check-post.sh`) |
| `check-post.sh`: the same filter | the same filter |
| `reelforge hook-check` from the PATH | `node <package>/dist/cli/bin.js hook-check` (`REELFORGE_BIN`, `REELFORGE_NODE` to point elsewhere) |
| not on the PATH: `uv tool install …@v<version>`, exit 2 | not built: `npm --prefix <socialForge>/packages/reelforge ci`, exit 2 (the line names the folder before packages/forge; the hook test pins it) |

The plugin root is then the folder that holds `hooks/` and `dist/` (this package, or a copy of
both). The ReelForge repository is not changed.

## Differences from ReelForge

| ReelForge | Here | Why |
| --- | --- | --- |
| `reelforge record …` writes publication.json and moves the post | `reelforge record: not in this engine: <reason>`, exit 1 (the shim matches the command line first: a wrong one is still USAGE) | not ported, above |
| `approve`/`mark-published` push after the commit | they push by `FORGE_PUSH` (default `ask`: no push, one line on stderr naming `forge-repository push`) | the push default is the user's decision |
| `info` reports the engine version of the installed ReelForge | this package's version (0.16.0 for now) | the engine is this package |
| ready(), then each command | ready() here, then the package reads the project again | each package is a command line of its own |
| no git: `add: [Errno 2] …` | `git is not installed or not found: …` | contracts/repository |
| `hook-check` runs `reelforge check` in a child | it runs packages/forge/src/content's `forge-content check` in a child | contracts/content |

The other differences of each command are those of its package (the contracts of project,
media, presenter, media-gen, reader-test, content, compose and render).

## Changes in ReelForge after v0.16.0

From `git log v0.16.0..develop` on cli.py, cli_extension.py and hooks/.

| ReelForge commit | Change | Done here |
| --- | --- | --- |
| 94ab7a8 (develop) | cli.py: `montage assemble <name>` and `montage silences <name> [--json]` (montage_media.py), and their lines in USAGE | done at d3bcfa5: `montage` in `commands.ts` (forge-render montage), USAGE and golden/cases.json (the usage, the commands, the dispatch) |
| 914af21, 577842a (develop) | the montage reel model and skill | the model in packages/forge/src/models and render; the skill skipped: socialForge has no place for plugin skills, and its words.json script transcribes, which the engine never does (words.json is an input of the post) |
