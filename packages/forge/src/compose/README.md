# compose

`@social-forge/forge` builds the Scene Plans of a ReelForge post as ReelForge 0.16.0 does: the
carousel, the single image and the reel with its Voiceover, the sounds of its blocks, the cuts,
the music and the lip sync of the presenter, with the sources the Renderer stages (the presenter
poses, the illustrations, the cover). It has the built-in cover and loads the brand pack's
`cover.art`, keeps the reference of the example projects, and stages the files of the Three.js
models. A model that builds its own reel (the montage of ReelForge d3bcfa5, `Model.reelPlan`)
gets a Scene Plan with no scenes: its footage, overlays, captions, cover and loudness, optional
fields of `ReelPlan` the other models leave out. It is the command `forge-compose` (ReelForge's `reelforge sync`, `reference` and
`three check|preview`) and a library; the render plugs in through the `Renderer` seam. The
contract, the golden cases, the seams and the differences from ReelForge are in
[`contracts/compose`](../../../../contracts/compose/README.md).

## Use

From a ReelForge project (a folder with reelforge.toml, or one below it):

```sh
forge-compose three check                               # the models of [three], their controls
forge-compose three preview robot expression=felice gaze=15   # needs a Renderer
forge-compose sync                                      # needs a Renderer
forge-compose reference                                 # needs a Renderer
```

`--example`, `--content=<dir>` and `--out=<dir>` work as in ReelForge. Errors are one line on
stderr with exit code 1; a wrong command line prints the usage (or, for `three`, its one line),
exit 2. The command line has no Renderer: `sync`, `reference` and `three preview` stop with one
line. A program that has the render passes it:

```ts
import { main, plans, type Renderer } from '@social-forge/forge'

const renderer: Renderer = { prepare: async (cf, content, out, formats, options) => { … }, render: async () => { … }, threePreview: async (project, model, controls) => png }
await main(['sync'], io, { cwd: process.cwd(), renderer })

const planned = await plans.of(cf, post, content, ['carousel', 'reel'], scope, { music: (seconds) => track })
```

## `cover.art` (provisional)

A `.ts`, `.js` or `.mjs` path from the project root (`[cover] art = "brand/art.ts"`), loaded with
jiti, exporting `art(project, post, cf, content)`: it writes the art into the Renderer project
(for HyperFrames `assets/art.svg` and `assets/cover.css`). A Python module name stops:
`cover.art <name> is Python: convert it to .ts`. The format waits for the decision on the modules
of the brand pack; the details are in the contract.

## Library

| Export | What |
| --- | --- |
| `plans.of`, `plans.sources`, `plans.switched`, `plans.attached` | the Scene Plans of a post and what they stage |
| `imagePlan`, `carouselPlan`, `reelPlan`, `scored`, `effect`, `MUSIC`, `WHOOSH`, `VOICEOVER`, `UNDER_VOICEOVER`, `SLIDE_SECONDS`, the plan types | compose.py |
| `coverArt`, `stageCover`, `NO_ART`, `Art` | the cover |
| `reference.write`, `differences`, `generate`, `snapshot`, `stored`, `examplesOf`, `ENGINE_EXAMPLES` | the reference |
| `three.files`, `stagedFiles`, `controls`, `checkText`, `SKIPPED` | the Three.js models |
| `main`, `sync`, `USAGE`, `Renderer`, `NO_RENDERER`, `PrepareOptions`, `ComposeError` | the command line and the seam |

## Packaging

The runtime dependencies are the sibling packages: assets-read (with the lip sync of a scene,
`presenterTrack.talkingScene`), content, models, project, pyformat and reader-test. None of them
brings a native module (no `@napi-rs/keyring`, no `sharp`). `examples/` is
the example post of the engine model (ReelForge's `reelforge/examples/`, byte for byte), read at
run time by `sync` and `reference`: keep it next to `dist/`.

## Tests

```sh
npm --prefix packages/forge ci
npm --prefix packages/forge test -- --project compose
```

`test/golden.test.ts` replays every case of `contracts/compose/golden/` with the fakes of its
bootstrap (`test/helpers.ts`), the Scene Plans compared as the text of json.dumps;
`test/port.test.ts` the Python `cover.art`, the command line without a Renderer, its usage and
the Scene Plan functions on their own.
