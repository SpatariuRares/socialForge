# Social Forge

A monorepo of independent tools for running a social media page. Each tool
lives in `packages/<tool>/` with its own `package.json`, dependencies, tests
and version, and can be installed and run on its own.

| Package | What it does |
| --- | --- |
| [`packages/studio`](packages/studio) | Local editorial calendar with optional [scheduling](packages/studio/README.md#schedule-a-post), publication records and [per-channel voiceovers](packages/studio/README.md#voice). |
| [`packages/publisher`](packages/publisher) | Publisher: a Cloudflare Worker that publishes the queued posts on a 15-minute cron. |
| [`packages/analytics`](packages/analytics) | `forge-analytics report`: the Insights of published posts beside their creative choices. |
| [`packages/prompter`](packages/prompter) | A screen that listens while you record without a script: OK or NOT OK at every pause, the speaking pace, and the stumbles saved in the post's draft. |
| [`packages/voice-clone`](packages/voice-clone) | Builds a local voice profile from selected recordings and reads new text aloud with VoxCPM2 on Apple Silicon. |
| [`packages/forge`](packages/forge) | The ReelForge engine: `reelforge`, ReelForge 0.16.0's command line, and the libraries it runs (the project, the models, the Scene Plans, the content checks, the render with HyperFrames, the media, the images, the presenter's reel and the carousel's reader test), with the Claude Code plugin hook registration. [Its README](packages/forge/README.md) lists the areas. |

## Run from the root

You need Node.js 22.12 or later. From the repository root:

```sh
npm run setup      # once: installs the dependencies of every package
npm run studio     # starts Studio; PORT=4324 npm run studio picks the port
npm test           # the tests of every package
npm run typecheck  # the type checks of every package
```

Each package can also be run on its own:

| Command | Runs |
| --- | --- |
| `npm run studio:test`, `studio:typecheck`, `studio:build` | the same scripts of `packages/studio` |
| `npm run publisher:test`, `publisher:typecheck` | the same scripts of `packages/publisher` |
| `npm run publisher:deploy:check`, `publisher:deploy` | a dry run, then the real deploy of the Worker |
| `npm run analytics:test`, `analytics:typecheck` | the same scripts of `packages/analytics` |
| `npm run prompter -- --content=<folder>` | starts the [prompter](packages/prompter/README.md) |
| `npm run prompter:test`, `prompter:typecheck` | the same scripts of `packages/prompter` |
| `npm run voice-clone -- --help` | instructions for [voice cloning](packages/voice-clone/README.md). Only `npm run voice-clone -- setup` downloads the model. |
| `npm run voice-clone:test`, `voice-clone:typecheck` | the offline tests and TypeScript checks of `packages/voice-clone` |
| `npm run forge:test`, `forge:typecheck`, `forge:build` | the same scripts of `packages/forge` |
| `npm run <suite>:test` | one Vitest project of `packages/forge`, named after the package it was merged from: `pyformat`, `media`, `project`, `assets-read`, `presenter`, `tool-lookup`, `media-gen`, `models`, `reader-test`, `repository`, `content`, `compose`, `render`, `reelforge` |
| `npm run test:compat` | the golden cases of the engine through `reelforge` |

The root has no dependencies of its own: every package keeps its own
`package.json` and lockfile.

## Run Studio

```sh
cd packages/studio
npm install
npm start
```

Then open http://127.0.0.1:4321. Studio runs independently. To enable local
voiceovers, [set up Voice Clone](packages/voice-clone/README.md#quick-start)
once and open **Voice** in the selected Studio profile.
See [Studio setup](packages/studio/README.md) for details.
A local queue stays on this machine. For Instagram delivery,
configure [R2 in Studio](packages/studio/README.md#schedule-on-r2) and
[deploy the publisher](packages/publisher/README.md#deploy) separately.
