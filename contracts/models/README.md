# Models contract

What `@social-forge/models` (packages/forge/src/models) takes over from ReelForge: the models of a post
(explainer, meme, promo, news-recap, montage from ReelForge d3bcfa5, and a brand pack's own), the
blocks of its slides (cover, fact, image, list, number, photo, point, question, scene3d, who, the
montage-* of the montage reel, and a brand pack's own), how a
post is composed from copy.json and facts.json, and the loader of a brand pack's models and
blocks. It is a library: ReelForge has no command that belongs here (`reelforge check` and the
render call into it; they stay with the engine), so the package has no bin.

| What | Written by | Read by |
| --- | --- | --- |
| `content/<state>/<post>/copy.json`, `facts.json`, the images of the post | people, the skills | `composed()`, the models and their blocks |
| `content/<state>/<post>/cuts.json` (`[{clip, in, out, zoom?, focus?}]`) and `words.json` (`[{word, start, end}]` on the cut timeline) of a montage | people (words.json by a transcription outside the engine) | the montage model (`cutProblems` of media's montage.ts, `words.ts`), `montage assemble` |
| `content/<state>/<post>/voices/timings.json` of a montage | the montage's `reelPlan`, from words.json | the render, as any Voiceover |
| the composed post (copy.json completed: `hook_text`, the caption, the variables of the models) | `composed()`, in memory | the engine (render, check, reader test), the skills |
| `brand/brand.toml` `[models]`, `[blocks]`, `[layouts]`, `[variety]`, `[three]` | people | the loader, the models and blocks, through packages/forge/src/project |
| `<[models] folder>/<name>.ts\|.js\|.mjs`, `<[blocks] folder>/<name>/index.ts\|.js\|.mjs` and `<name>/hyperframes/` | the brand pack | the loader |
| `packages/forge/blocks/<name>/hyperframes/*` | ReelForge's built-in templates, byte for byte | `part()` and the Renderer |
| `golden/*.json` | ReelForge, through [`golden/generate.py`](golden/generate.py) | the tests of packages/forge (test/models) |

On-disk keys do not change: copy.json, facts.json, the composed post and brand.toml keep their
snake_case keys and Python's JSON (7 and 7.0 apart). The TypeScript API is camelCase.

## The oracle

The port starts from **ReelForge v0.16.0**, commit `f401edd7ec683fe5dccbf6293189e9b74d51866e`
(Python 3.14). Its `models/`, `blocks/`, `content.py`, `texts.py`, `rules.py`, `assets.py` and
`post_formats.py` wrote every golden case. To write them again, from a ReelForge checkout at
that commit:

```sh
uv run python <socialForge>/contracts/models/golden/generate.py
```

It stops unless the ReelForge it imports is 0.16.0. It runs the oracle in process on temporary
projects, clearing ReelForge's per-process caches between cases, and is deterministic.

| File | Cases |
| --- | --- |
| `golden/compose.json` | 147 posts composed by `composed()`: the examples of the engine (explainer in Italian and English, compound-interest, week-in-review, scheda of the test brand pack), each built-in model, each kind and layout, each check of the point, image and scene3d blocks, the caption rules, facts.json and copy.json of the wrong type or not JSON, every missing field, the default, renamed and missing models; for each, the model, carousel, reel, reel length, image slide and first scene; 42 compose, the rest stop (83 `SystemExit`, the rest Python's TypeError, AttributeError, KeyError, ValueError, JSONDecodeError, FileNotFoundError) |
| `golden/blocks.json` | every built-in block described (fields, words, variables, poses, sounds, formats); its templates; `problems_of` with `Check`; `written` with `Fill` (HTML and the assets copied); `seconds`; the offsets of `who` |
| `golden/library.json` | `hook_text`, `hook_size`, `reading_scene`, `too_long`, `by_source`, `unknown_numbers`, `cover_ms`, `caption_problems`, `slide_themes`, `reference_problems`, and the Python behaviour they rest on: `urlsplit().hostname`, `sum`, `casefold`, `lower` |
| `golden/loader.json` | brand pack models and blocks: one each, several, none; MODEL or BLOCK missing or of another type; the name of an engine model or block; a BLOCK of another name; the old fields `music_track` and `cut_track`; every older layout (templates in the old place, `sounds` a function, `<audio>`, reel.json missing, a sound without a track). Each case has the Python modules ReelForge loaded and their TypeScript or JavaScript twins, with the renamed file in the expected messages (`renamed`) |

`<ROOT>` is the root of a case, `<BLOCKS>` the folder of the built-in blocks. A value is
`{"value": …}` or `{"error": {"type": <Python class>, "message": …}}`; `SystemExit` is a stop,
`ModelsError` here. [`golden.ts`](golden.ts) has the types and
[`schema/golden.schema.json`](schema/golden.schema.json) the schema. The tests replay every case
and compare `json.dumps(…, indent=1)` of both: no tolerance, every string, int and float exact.

## The public API

A brand pack imports only `@social-forge/models` (and its own files by relative path). The names
brand packs use:

| ReelForge (Python) | Here (TypeScript) | Note |
| --- | --- | --- |
| `Model(...)` | `model({...})`, type `Model` | fields camelCase; an unknown or removed field (`music_track`, `cut_track`) throws |
| `Block(...)` | `block({...})`, type `Block` | the same; the block gets its folder from the loader |
| `variable(id, label, default)` | `variable(id, label, default)` | |
| `Fill` | `fill(scope, format, project, post, download?)`, type `Fill` | `download` fetches a photo URL; none: a URL stops |
| `Sound(...)` | `sound(id, src, seconds, volume, {at, fadeIn, fadeOut, role})`, type `Sound` | |
| `standard_fill` | `standardFill` | |
| `reading_scene` | `readingScene(said, [low, high])` | |
| `hook_size` | `hookSize` | |
| `post_folder(name[, content])` | `postFolder(config, name[, content])` | the configuration is passed |
| `post_folders([content])` | `postFolders(config[, content])` | |
| `project()` | `project(start = cwd)` | read each call, not once per process |
| `slug` | `slug` | |
| `models.explainer.FIELDS` | `EXPLAINER_FIELDS` (also `explainer.FIELDS`) | |
| `models.explainer.MODEL` (imported as `EXPLAINER`) | `EXPLAINER` (also `explainer.MODEL`) | the format string, `reelforge.api.EXPLAINER`, is `EXPLAINER_FORMAT` |
| `models.model.require` | `requireFields(cf, copy, fields, scope)` | not `require`, which jiti's CommonJS wrapper defines |
| `models.model.with_slides` | `withSlides(model, saved, copy, slides, maxSeconds, scope)` | |
| `Check` | `check(scope, where, research, {photos, previous, names})`, type `Check` | |
| `blocks.image` | `image` (namespace: `BLOCK`, `fill`, `imageSlideProblems`, `TITLE_CHARS`, …) | |
| `texts.too_long` | `tooLong(slide, where, words, names)` | |
| `post_formats.of`, `FormatsError` | `postFormats.of(copy, page)`, `postFormats.FormatsError` | the page formats are passed; packages/forge/src/content adds `required` |
| `importlib.import_module` of a brand pack module | `loadModule(file)` | a `.ts`, `.js` or `.mjs` file, loaded as the models are (packages/forge/src/content loads `[texts] rules` with it) |

The rest of `reelforge.api` that is about the post: `composed(cf, scope[, folder[, copy]])`,
`firstScene(copy | null, scope)`, `coverMs`, `MAX_SLIDES`, `captionProblems(caption, facts,
scope)`, `slideThemes(slides, scope)`, `bySource`, `hookText`, `CATALOG` (`scope.catalog`),
`language()` (`scope.language`), `brand_pack()` (`scope.brand`), `brand_texts()`
(`scope.texts`). The states, the content repo, the render and `knowledge()` are not here.

Every function ReelForge reads the project in takes a `Scope` (`openScope(root)`), which carries
the configuration, the brand pack and its texts, the catalog and the brand pack models: ReelForge
reads them once per process from the working folder. The models' callables take
`(post, scope)`, `compose` takes `(cf, saved, copy, scope)`; `Check` and `Fill` carry it.
Python's errors are `PyException` with Python's class name and message (`type`), a stop is
`ModelsError` (exit code 1); both are recognized across copies of the package.

## The loader

- A model is a file of the `[models] folder`, `<name>.ts`, `<name>.js` or `<name>.mjs`, exporting
  `MODEL` (made with `model()`); they are read in the order of the file names (Python's sort).
  `.d.ts` and other files are skipped.
- A block is a folder of the `[blocks] folder` with `index.ts`, `index.js` or `index.mjs`
  exporting `BLOCK` (made with `block()`), its templates in `<name>/hyperframes/`. Folders without
  an index are not blocks.
- A `.py` model or block with no twin of the same name stops with
  `model <name> is Python: convert it to .ts` (`block <name> is Python: convert it to .ts`); a
  command prints it and exits 1. There is no Python bridge. A `.py` beside its `.ts` twin is
  ignored, so a pack can be converted file by file, with one line on stderr (`OpenOptions.warn`
  takes it elsewhere): `models/x.py ignored: models/x.ts is used`,
  `blocks/x/__init__.py ignored: blocks/x/index.ts is used`.
- The warnings of brand.toml (the `[style] sfx` without `[style.sfx_roles]` one) are printed on
  stderr as ReelForge prints them; `OpenOptions.warn` takes them elsewhere too.
- Two modules of one name (`startup.ts` and `startup.js`) stop with
  `<folder>/startup: model startup has startup.ts and startup.js, keep one`.
- A module that throws while loading stops with `<file>: cannot be loaded (<first line>)`.
- ReelForge's errors are kept, word for word: `a brand pack model has MODEL, a Model`, `«x» is
  already an engine model`, `«x» is already an engine block, pick another name`, `its BLOCK is
  called «y»`, `Model(music_track=…) is the old style, …`, and every older layout.
- As in ReelForge, a broken model or block stops when the models or the catalog are first used,
  not when the project is opened. Each `openScope()` loads the brand pack again, so a changed
  module is seen without restarting.

### TypeScript without flags: jiti

The modules are loaded with [jiti](https://github.com/unjs/jiti) 2.7, which transforms TypeScript
in JavaScript and needs no Node flag, so the same loader works in Node (`^22.12.0 || >=24.0.0`)
and in the Node bundled with Electron. The desktop app is planned on Electron 45.8.2, the latest
stable release, which bundles **Node 24.24.0** (releases.electronjs.org/releases.json). Node's
own type stripping is on without a flag only from Node 22.18 and 23.6, refuses TypeScript-only
syntax (enums, parameter properties), cannot resolve the bare `@social-forge/models` from a
brand pack outside this package, and would tie the brand packs to the Node of each Electron; a `.mjs`-only rule
would make every brand pack drop its types. jiti is MIT licensed, pure JavaScript with no
dependencies and no native binaries (about 1.7 MB), so it is the same on every platform and in
an asar archive. It is created with `fsCache: false`, so nothing is written next to the brand
pack or in `node_modules/.cache`; an alias resolves `@social-forge/models` to this package
wherever the brand pack is. JavaScript (`.js`, `.mjs`) goes through the same loader.

## For whoever converts a brand pack

- `models/<name>.py` becomes `models/<name>.ts` (or `.js`, `.mjs`) exporting `MODEL = model({…})`;
  `blocks/<name>/__init__.py` becomes `blocks/<name>/index.ts` exporting `BLOCK = block({…})`. The
  templates in `blocks/<name>/hyperframes/` do not change.
- Import only from `@social-forge/models`; the table of the public API above gives the TS name of
  every Python one, internal modules of ReelForge included.
- `EXPLAINER` is the explainer **model** (what `reelforge.models.explainer.MODEL` was), not the
  format string `reelforge.api.EXPLAINER` was; that string is `EXPLAINER_FORMAT`. A pack that did
  `replace(EXPLAINER, …)` from `reelforge.models.explainer` writes `{ ...EXPLAINER, … }`.
- Every callable gets the `Scope` as its last argument, in place of ReelForge's global project.
- The Python file can stay beside its twin while the conversion goes on: it is ignored, with one
  warning line. Remove it when the pack is done.
- `[cover] art` and `[texts] rules` still name Python modules: they are not loaded here and are
  converted when their format is decided.

## Left to the engine

compose.py (the Scene Plans and the cover, `cover.art`), the render and the HyperFrames staging,
the music and media probes, `reelforge check` and the reader test (they call `composed()` and
`modelOf(copy).compose()`, which are here), `creative_summary` and `slide_kinds` of content.py,
and the download of a photo given by URL (`Fill.download`).

## Not changed

- `[texts] rules` of brand.toml names Python modules that add hashtags and caption problems.
  They are not run: `captionProblems` runs the rules the caller passes as
  `openScope(root, {captionRules})`. The key and its meaning are untouched.
- `[cover] art` names a Python module that draws the cover; it belongs to compose.py and the
  render, not here. Untouched.
- `[models]` and `[blocks]` folders now hold TypeScript or JavaScript modules (approved).

## Differences from ReelForge

| Difference | Why |
| --- | --- |
| Brand pack models and blocks are `.ts`, `.js` or `.mjs`; a Python one stops with `… is Python: convert it to .ts` | approved: no Python in the desktop app |
| A `.py` beside its `.ts`/`.js`/`.mjs` twin is ignored with one warning line on stderr, not an error | a pack can keep its Python while it is converted |
| Two modules of one name stop | Python has one extension, so the case cannot arise there |
| A module that throws while loading is one line, `<file>: cannot be loaded (…)` (ReelForge: the traceback) | one-line errors |
| A block folder whose index has no BLOCK, or a BLOCK that is not a Block, stops with `<file>: a brand pack block has BLOCK, a Block` (ReelForge: AttributeError or TypeError traceback) | one-line errors, as for models |
| A brand pack is loaded again by each `openScope()`, not once per process | a desktop app opens projects and sees edits without restarting |
| The project is a `Scope` passed in, not read from the working folder; `project()` reads reelforge.toml each call | no process-wide state |
| `[texts] rules` are not run; the caller may pass `captionRules` | they are Python modules |
| A photo given by URL needs `fill.download`; without one it stops (ReelForge downloads with urllib) | no network in the library |
| `python_path` of reelforge.toml is not used for brand pack modules; they import `@social-forge/models` and their own files | it is a Python search path |
| A module that passes an unknown field to `model()` or `block()` stops at load with `Model(x=…): Model has no field x` (ReelForge: Python's `unexpected keyword argument` TypeError traceback) | one line |
| `require` is `requireFields`; `reelforge.api.EXPLAINER` (the format string) is `EXPLAINER_FORMAT`, `EXPLAINER` is the explainer model | see the API table |

## Changes in ReelForge after v0.16.0

| ReelForge commit | Change | Done here |
| --- | --- | --- |
| 914af21 (develop, not yet on origin) | `models/montage.py`: a new engine model, `montage` | done at d3bcfa5: `models/montage.ts`, with `words.ts` (words.py) |
| 914af21 | the blocks `montage-captions`, `montage-card`, `montage-footage`, `montage-opener`, `montage-panel` | done at d3bcfa5: packages/forge/blocks/montage-*, byte for byte |
| 914af21 | `models/model.py`, `models/__init__.py` (the montage in ENGINE) and `compose.py` changed for the montage | done at d3bcfa5: `model.ts` (`loudness`, `reelPlan`, `cover`, `LOUDNESS` -15), `models/index.ts`; the Scope may carry the clip probe of the cut checks (`Scope.clips`) |
| 94ab7a8, 577842a (develop, not yet on origin) | `reelforge montage assemble` and the montage skill | the command in packages/forge/src/render; the skill skipped: socialForge has no place for plugin skills, and its words.json script transcribes, which the engine never does (words.json is an input of the post) |
