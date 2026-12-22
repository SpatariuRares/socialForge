# Social Forge

A monorepo of independent tools for running a social media page. Each tool
lives in `packages/<tool>/` with its own `package.json`, dependencies, tests
and version, and can be installed and run on its own.

| Package | What it does |
| --- | --- |
| [`packages/studio`](packages/studio) | Local editorial calendar with optional [scheduling](packages/studio/README.md#schedule-a-post) and publication records. |
| [`packages/publisher`](packages/publisher) | Publisher: a Cloudflare Worker that publishes the queued posts on a 15-minute cron. |
| [`packages/analytics`](packages/analytics) | `forge-analytics report`: the Insights of published posts beside their creative choices. |
| [`packages/media`](packages/media) | `forge-media motion` and `loudness`: the motion and the loudness of a rendered reel, with ffmpeg. |
| [`packages/project`](packages/project) | `forge-project init`, `info` and `provider`: reads and checks a project (reelforge.toml, the brand pack), as ReelForge does. |
| [`packages/assets-read`](packages/assets-read) | Reads what the media tools wrote: the Voiceover, the presenter track and the outfit poses of a post, with no native module (a library). |
| [`packages/presenter`](packages/presenter) | `forge-presenter outfit`, `expressions`, `mouths`, `eyelids` and `import-mascot`: the presenter's outfits, mouth and eyelid patches, as ReelForge cuts them. |
| [`packages/media-gen`](packages/media-gen) | `forge-media-gen illustration`, `image`, `presenter-track` and `voice`: the images, the presenter's voice and her lip sync track, with the project's Providers, as ReelForge makes them. |
| [`packages/models`](packages/models) | The models and blocks of a post, how it is composed from copy.json and the facts, and the loader of a brand pack's own models and blocks in TypeScript or JavaScript, as ReelForge has them (a library). |
| [`packages/reader-test`](packages/reader-test) | `forge-reader-test variants check`, `record`, `rank`, `pick` and `unpick`: the reader test of a carousel, its variants read by simulated ideal readers, ranked and picked, as ReelForge runs it. |
| [`packages/content`](packages/content) | `forge-content check`, `facts`, `handoff`, `deliver`, `approve`, `mark-published` and `hook-check`: the rules and project checks of a post, its Handoff contract, its delivery and its moves between states, as ReelForge runs them, with the render and git as seams. |
| [`packages/compose`](packages/compose) | `forge-compose sync`, `reference` and `three check\|preview`: the Scene Plans of a post, its cover, the reference of the example projects and the Three.js models, as ReelForge composes them, with the render as a seam. |
| [`packages/render`](packages/render) | `forge-render fill`, `render`, `render <piece>` and `browser ensure`, with `deliver`, `sync`, `reference` and `three` rendering through it: the HyperFrames projects of a post, their check, the reel as MP4, the slides and the image as JPEG, as ReelForge renders them. |
| [`packages/repository`](packages/repository) | `forge-repository push` and the commits of `approve` and `mark-published` in the content repo with the system git, as ReelForge makes them, pushed by `FORGE_PUSH` (`never`, `ask`, `always`). |
| [`packages/reelforge`](packages/reelforge) | `reelforge`: ReelForge 0.16.0's command line, every command and alias dispatched to the package that ported it, with its USAGE and exit codes; the Claude Code plugin hook registration. |
| [`packages/tool-lookup`](packages/tool-lookup) | Where a tool the engine runs is (codex, agy, git): the configured path, the login shell's PATH, the known folders (a library). |
| [`packages/pyformat`](packages/pyformat) | Numbers written as Python writes them, for the outputs that must read as ReelForge's did (a library). |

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
| `npm run media:test`, `media:typecheck` | the same scripts of `packages/media` |
| `npm run project:test`, `project:typecheck` | the same scripts of `packages/project` |
| `npm run assets-read:test`, `assets-read:typecheck` | the same scripts of `packages/assets-read` |
| `npm run presenter:test`, `presenter:typecheck` | the same scripts of `packages/presenter` |
| `npm run media-gen:test`, `media-gen:typecheck` | the same scripts of `packages/media-gen` |
| `npm run models:test`, `models:typecheck` | the same scripts of `packages/models` |
| `npm run reader-test:test`, `reader-test:typecheck` | the same scripts of `packages/reader-test` |
| `npm run content:test`, `content:typecheck` | the same scripts of `packages/content` |
| `npm run compose:test`, `compose:typecheck` | the same scripts of `packages/compose` |
| `npm run render:test`, `render:typecheck` | the same scripts of `packages/render` |
| `npm run repository:test`, `repository:typecheck` | the same scripts of `packages/repository` |
| `npm run reelforge:test`, `reelforge:typecheck` | the same scripts of `packages/reelforge` |
| `npm run reelforge:compat` | every package's golden cases through `reelforge` |
| `npm run tool-lookup:test`, `tool-lookup:typecheck` | the same scripts of `packages/tool-lookup` |
| `npm run pyformat:test`, `pyformat:typecheck` | the same scripts of `packages/pyformat` |

The root has no dependencies of its own: every package keeps its own
`package.json` and lockfile.

## Run Studio

```sh
cd packages/studio
npm install
npm start
```

Then open http://127.0.0.1:4321. Studio does not need ReelForge or any other
package of this repository. See [Studio setup](packages/studio/README.md)
for details. A local queue stays on this machine. For Instagram delivery,
configure [R2 in Studio](packages/studio/README.md#schedule-on-r2) and
[deploy the publisher](packages/publisher/README.md#deploy) separately.
