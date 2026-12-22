# content

`@social-forge/forge` is the offline core of the ReelForge engine on one post, as ReelForge
0.16.0 has it: `check` with the project checks of `[checks]`, the facts of a post, the Claude Code
plugin hook, the Handoff contract (handoff.json v1), the delivery of a post and the moves between
its states. With ReelForge d3bcfa5, the reel checks normalize to the level of the model
(`ReelFacts.target`) and the Handoff of a montage puts its cover at `cover_at`. It is the command `forge-content` (ReelForge's `reelforge check`, `facts`,
`hook-check`, `handoff`, `deliver`, `approve` and `mark-published`) and a library. The render and
git are not here: they plug in through the `Renderer` and `onTransition` seams; the
`forge-content` bin plugs in packages/forge/src/repository's git for `approve` and `mark-published` (the
commit as ReelForge's, then the push by `FORGE_PUSH`: `never`, `ask`, the provisional default,
which prints the `forge-repository push` command, or `always`, as ReelForge). The contract, the
golden cases, the seams and the differences from ReelForge are in
[`contracts/content`](../../../../contracts/content/README.md).

## Use

From a ReelForge project (a folder with reelforge.toml, or one below it):

```sh
forge-content check skydive                 # the rules, then [checks]; exit 3 if checks could not run
forge-content facts explainer skydive       # facts.json from the source of the post type
forge-content handoff skydive [--json]      # the live Handoff contract of one post
forge-content handoff --approved [--json]   # of every approved post
forge-content deliver skydive [--force] [--json]   # delivery/ with the slides, preview.html and the zip
forge-content approve skydive               # drafts → approved, committed in a content repo
forge-content mark-published skydive        # → published, committed in a content repo
printf '%s' "$payload" | forge-content hook-check   # the plugin hook
```

`--example`, `--content=<dir>` and `--out=<dir>` work as in ReelForge. Errors are one line on
stderr with exit code 1; a wrong command line prints the usage, exit 2.

`deliver` here has no Renderer: it delivers a post whose render is intact (the receipt
delivery.json still matches) and stops with one line when something must be rendered again. A
program that has the render passes it:

```ts
import { main, type Renderer } from '@social-forge/forge'
import { gitTransition } from '@social-forge/forge'

const renderer: Renderer = { prepare: async (cf, content, out, formats) => { … }, render: async (cf, content, out, parts) => { … } }
await main(['deliver', 'skydive'], io, { cwd: process.cwd(), renderer, onTransition: gitTransition({ push: 'always' }) })
```

## Library

| Export | What |
| --- | --- |
| `checked`, `checks`, `assetsCheck`, `textRules` | `check`, the project checks, the carousel assets, `[texts] rules` |
| `facts` | `facts`, the core and the declared fields of facts.json |
| `hook` | `hook-check` |
| `handoff`, `creativeSummary`, `slideKinds`, `outfitOf`, `publication`, `postFormats` | the Handoff contract and what it reads |
| `plans` | the timing of the reel Scene Plan |
| `delivery`, `Renderer`, `NO_RENDERER`, `CAPTION`, `PARTS` | `deliver` and the seam with the render |
| `reelChecks` | the checks of a rendered reel, for the render |
| `states`, `OnTransition`, `Transition`, `Move` | `approve`, `mark-published` and the seam with git |
| `main`, `USAGE`, `ContentError`, `HandoffError`, `DeliveryError`, `FactsError` | the command line and the errors |

## Packaging

No runtime dependency of its own besides the sibling packages: models, project, pyformat,
reader-test (the guard and the zip, whose deflate is pako 2.2.0's), media (the probes) and
assets-read (the Voiceover, the presenter track and the wardrobe). It never depends on media-gen
or presenter, so no native module (`@napi-rs/keyring`, `sharp`) comes into its tree; the stops of
those readers are `AssetsReadError`.

The plugin hook calls the compiled `dist/content/bin.js`; only the test harness uses
`node --experimental-strip-types src/content/bin.ts`.

## Tests

```sh
npm --prefix packages/forge ci
npm --prefix packages/forge test -- --project content
```

`test/golden.test.ts` replays every case of `contracts/content/golden/` with the fakes of its
bootstrap (`test/helpers.ts`); `test/port.test.ts` the seams, the time limits, an animated slide,
the reel timing with a Voiceover, the reel checks and `[texts] rules`.
