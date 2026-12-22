# Compose contract

What `@social-forge/forge` (packages/forge/src/compose) takes over from ReelForge: the Scene Plans of a
post (`compose.py`, and `plans.py` that builds them: the carousel, the single image and the reel
with its Voiceover, sounds, cuts and music, and the sources the Renderer stages), its cover (the
built-in cover and `cover.art`), the reference of the example projects (`reference.py` and
`reelforge reference`), the staging part of the Three.js models (`three/__init__.py`) and the
commands `reelforge sync`, `reference` and `three check|preview`, with the render as a seam.
packages/forge/src/project reads the `[three]` table and its catalog, packages/forge/src/models the models, blocks
and the composed post, packages/forge/src/assets the Voiceover, the presenter track, the wardrobe and the lip sync of a scene
(`presenterTrack.talkingScene`), packages/forge/src/content the
Renderer seam and the formats of a post, packages/forge/src/reader the unified diff: all reused.

| What | Written by | Read by |
| --- | --- | --- |
| `content/<state>/<post>/copy.json`, `facts.json`, `voices/voice.wav`, `timings.json`, `presenter-track.json` | people, the skills, the media tools | `plans.of` |
| `brand.toml` `[presenter]`, `[style] sfx`, `[style.sfx_roles]`, `[cover] art`, `[models] examples`, `[three]` | people | `plans.of`, the cover, `sync`, `reference`, `three` |
| `<presenter.folder>/<outfit>/*.png`, `mouth-fit-<pose>.json` | packages/forge/src/reel/presenter | `plans.of` (the wardrobe, the lip sync) |
| `<project>/assets/art.svg`, `assets/cover.css` | `stageCover` (built-in) or the `art()` of `cover.art` | the render |
| `<renders>/preview/<model>/<format>/` | the Renderer, through `sync` | people (`npx hyperframes preview`) |
| `folders.reference` (`<model>/<format>/…`, `binari.txt`) | `reference` | `reference.differences`, the tests of a project |
| `<renders>/three/<model>.png`, `<renders>/three/<model>/` | `three preview` (the still is the Renderer's) | people |
| `golden/cases.json` | ReelForge, through [`golden/generate.py`](golden/generate.py) | the tests of packages/forge (test/compose) |

Every file keeps ReelForge's bytes: art.svg (`NO_ART`), cover.css
(`:root {\n  --hook-size: <px>px;\n}\n`), the reference (text files whole, binari.txt with
`<name>  <size>  <sha256>` lines, the stand-in font `segnaposto: il font vero viene da
frontend/node_modules\n`). The Scene Plans are not written to disk; their numbers keep Python's
int and float apart (a bigint is an int), so the tests compare them with ReelForge's as the text
of json.dumps. The TypeScript API is camelCase (`hookSize`, `musicAfterCuts`, `fadeIn`); the keys
on disk do not change.

## The oracle

The port starts from **ReelForge v0.16.0**, commit `f401edd7ec683fe5dccbf6293189e9b74d51866e`
(Python 3.14). To write the golden cases again, from a ReelForge checkout at that commit:

```sh
uv run python <socialForge>/contracts/compose/golden/generate.py
```

It stops unless the ReelForge it imports is 0.16.0. Each case is a synthetic project in a
temporary folder (a brand pack with or without a presenter with talking poses, mouth and eyelid
fits, effects, a `[three]` folder, a `cover.art` module, a reference folder) and one call or a
list of `reelforge <argv>` steps, each in a fresh Python process started from a bootstrap; it
keeps what the call returned (the Scene Plans as json.dumps of their dataclasses), the line it
stopped with or the exception it raised, stdout, stderr, the exit code and the files written and
removed. It is deterministic: two runs write the same file. The bootstrap replaces what this
package does not own with fakes the tests copy (`test/helpers.ts`):

- **the Renderer's prepare**: composes the post and, for each of its formats (carousel, reel,
  image, in that order), writes `<out>/<post>/<format>/index.html` (`<!-- <post> <format> -->`,
  `<h1><name></h1>`, one `<p><family> <file name></p>` per font of the brand pack it was given),
  copies the fonts into `assets/` and prints the folder, as ReelForge's prepare prints it;
- **the still of a model**: `<project>/.hyperframes/preview/frame-0001.png`, the bytes
  `PNG <model> <the controls as JSON with sorted keys>`;
- **the staging** of the tokens, fonts, effects and 3D models (`hyperframes.base`,
  `staged_three`): nothing, so the cover cases show only the cover.

| Group | Cases |
| --- | --- |
| `plans` | every format, each alone, with and without music; no presenter, poses without a presenter; the effects of the brand pack; a long hook; a Voiceover, shorter than the scenes, with a presenter track (lip sync, pose changes, blinks), a track without a presenter; every stop on the way (a Voiceover that does not fit, a pose missing, another outfit missing); a slide without the presenter; illustrations; a meme with and without a presenter; `cover.art` |
| `cover` | the built-in cover (100 px and 88 px), the cover art of the brand pack, a module without `art()` |
| `three` | `Three.files` and `staged_files` (node_modules, `__pycache__`, hidden files and folders left out), an empty folder |
| `differences` | the same as the reference, a changed line and an extra file, a missing project, no reference yet, no `folders.reference` |
| `commands` | `sync` from the engine examples, from the brand pack's, a page of carousels, from a subfolder, with `--out=`; `reference` twice, over an old one, `riferimento`, without `folders.reference`; `three check`, `three preview` (with and without controls, nested, in `--out=`), an unknown model, every wrong control, every wrong `three` command line, without `[three]`, a broken catalog |

[`golden.ts`](golden.ts) has the types and [`schema/golden.schema.json`](schema/golden.schema.json)
the schema.

## The public API

| ReelForge (Python) | Here (TypeScript) | Note |
| --- | --- | --- |
| `compose.Sound` constants `MUSIC`, `UNDER_VOICEOVER`, `WHOOSH`, `VOICEOVER`, `SLIDE_SECONDS` | the same | `Sound` is packages/forge/src/models' |
| `compose.Cover`, `Sources`, `ImagePlan`, `CarouselSlide`, `CarouselPlan`, `ReelScene`, `ReelCut`, `ReelPlan` | the same, as interfaces | `CarouselPlan.total`/`seconds` are `carouselTotal(plan)`/`carouselSeconds(plan)` |
| `compose.image_plan`, `carousel_plan`, `reel_plan(post, scenes, voiceover, music=)`, `scored`, `effect` | `imagePlan`, `carouselPlan`, `reelPlan(post, scenes, scope, voiceover, music, cwd)`, `scored`, `effect(cue, scope, cwd)` | |
| `plans.PostPlans`, `of(cf, post, content, formats, music=)`, `sources`, `switched` | `PostPlans`, `of(cf, post, content, formats, scope, { music, art, cwd })` (async), `sources`, `switched` | `of` loads `cover.art` unless given |
| `presenter_track.attached` | `plans.attached` | |
| `brand._art` | `coverArt(scope)` | below |
| the cover part of `hyperframes.staged_sources` | `stageCover(project, post, cover)` | creates `assets/` (ReelForge's `base` does) |
| `reference.folder`, `differences`, `write`, `generate`, `snapshot`, `stored`, `stand_ins` | `reference.folder(config)`, `differences(scope, renderer, target)`, `write(scope, renderer, target)`, `generate(out, scope, renderer)`, `snapshot`, `stored`, `standIns(brand, folder)` | async |
| `render.examples_of`, `render.preview` | `reference.examplesOf(model, scope)`, `sync(scope, renderer)` | |
| `three.SKIPPED`, `staged_files`, `Three.files`, `cli.three_controls` | `three.SKIPPED`, `stagedFiles`, `files(three)`, `controls(pairs)` | the table and catalog are packages/forge/src/project's `three` |
| `cli.main` for `sync`, `reference`, `three` | `main(argv, io, place)` | the bin `forge-compose` |

## `cover.art` (provisional)

Its format is not decided, so it is read like `[texts] rules` in packages/forge/src/content: a name ending
in `.ts`, `.js` or `.mjs` is a module of the project (a path from its root, `art = "brand/art.ts"`),
loaded with packages/forge/src/models' `loadModule` (jiti); any other name is a Python module and stops with
`cover.art <name> is Python: convert it to .ts`, exit 1. The module exports what ReelForge calls on
its Python module:

```ts
export function art(project: string, post: PyDict, cf: string, content: string): void | Promise<void>
```

`project` is the folder of the Renderer project (for HyperFrames `<renders>/<post>/<format>/`,
its `assets/` there), `post` the composed post with Python's values (a `Map`, ints as `bigint`),
`cf` the post and `content` the content folder. It writes the files of the art (for HyperFrames
`assets/art.svg`, the shape, and `assets/cover.css`, its measures); what it returns is ignored. A
module without `art()` stops as ReelForge does: `<brand.toml>: cover.art is «<name>», a module
without art()`. With `cover.art`, `Cover.hookSize` is null and the built-in cover is not written.

## The seams

**The render.** compose hands the examples and the stills to packages/forge/src/content's Renderer, with
what it adds:

```ts
interface Renderer extends content.Renderer {
  prepare(cf: string, content: string, out: string, formats: readonly string[],
          options?: { brand?: Brand; music?: boolean; quiet?: boolean }): void | Promise<void>
  threePreview?(project: string, model: string, controls: PyDict): string | Promise<string>
}
```

`prepare` is ReelForge's `render.prepare` (it composes the post, builds its Scene Plans with
`plans.of`, writes the projects and prints each folder); `sync` calls it per model with the
formats of the example post. `reference` calls it with `brand` (the brand pack with stand-in
fonts), `music: false` (a silent reel) and `quiet` (print nothing), as ReelForge patches
`brand.current` and `render.music` and silences stdout. `threePreview` is
`hyperframes.three_preview`: it writes a still of the model in `project` and returns the PNG,
which `three preview` copies to `<renders>/three/<model>.png`. The command line has none
(`NO_RENDERER`): `sync`, `reference` and `three preview` stop with `<post or model>: the render is
not in forge-compose: give a Renderer`, exit 1; `three check` needs none. The HyperFrames staging
(the projects, the tokens, fonts, effects, presenter poses and illustrations, the 3D models and
the engine runtime three/runtime.mjs, the render, the stills) is the render's: packages/forge/src/render.

## Differences from ReelForge

| ReelForge | Here | Why |
| --- | --- | --- |
| `cover.art` is a Python module, imported when the brand pack is read (every command stops on a broken one) | a TypeScript or JavaScript module, loaded when the Scene Plans need it (`of`, unless given); a Python name stops with one line | the format is pending; nothing runs Python here |
| a wrong `three` command line exits 1 | exit 2, the same line; any other wrong command line prints this package's usage, exit 2 | usage errors exit 2 in this repository |
| `sync`, `reference` and `three preview` render | they go through the Renderer; without one they stop | the render is packages/forge/src/render's |
| the projects of `prepare` are printed by prepare | the same: the Renderer prints them (and not when `quiet`) | |
| the formats of an example post are read inside prepare | `sync` and `reference` read them (`postFormats.required`) and pass them to `prepare` | packages/forge/src/content's seam takes the formats |
| `stage_sources` writes art.svg into the `assets/` that `base` made | `stageCover` makes `assets/` itself | `base` is the render's |

An int `start` in timings.json is no difference: ReelForge reads every start as a float
(`voiceover.starts_of` appends `float(start)`), as packages/forge/src/assets does; contracts/render has
a golden case with int starts.

## Changes in ReelForge after v0.16.0

From `git log v0.16.0..develop` on the files of this slice (compose.py, plans.py, reference.py,
three/, cli.py, assets.py, brand.py, examples/).

| ReelForge commit | Change | Done here |
| --- | --- | --- |
| 914af21 (develop, not on origin) | compose.py: the montage Scene Plan (`FootageTrack`, `Overlay`, the caption groups, `ReelPlan.footage`, `overlays`, `captions`, `cover`, `loudness`) | done at d3bcfa5: `compose.ts` (optional `footage`, `overlays`, `captions`, `cover`, `loudness` of `ReelPlan`, absent for the other models, so their plans are unchanged; `ownReelPlan`) |
| 914af21 | plans.py: a model that builds its own reel Scene Plan (`Model.reel_plan`) builds it from the renders folder, with a Voiceover of one block and no music | done at d3bcfa5: `plans.ts` (`PlanOptions.out`) |
| 94ab7a8 (develop, not on origin) | cli.py: `reelforge montage assemble` and `silences` | done in packages/forge/src/render (`forge-render montage`) |
