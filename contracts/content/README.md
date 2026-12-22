# Content contract

What `@social-forge/forge` (packages/forge/src/content) takes over from ReelForge: the offline core of
the engine on one post. `reelforge check` with the project checks of `[checks]` (`cli.checked`,
`checks.py`, `assets_check.py`, the reader-test guard), the facts of a post (`facts.py` and
`reelforge facts`), the Claude Code plugin hook (`hook.py`, `reelforge hook-check`), the Handoff
contract (`handoff.py`, `handoff.json` v1 and `reelforge handoff`), the delivery (`delivery.py`
and `reelforge deliver`), the timing of the reel Scene Plan that the Handoff reads (`plans.py`
for the reel), the checks of a rendered reel (`reel_checks.py`), and the moves between the states
(`states.py`, `reelforge approve` and `mark-published`) without git. The rules of the models and
blocks (`rules.py`, `content.py`, `post_formats.py`) were ported with packages/forge/src/models and are
reused; so are the configuration, the brand pack and the states of packages/forge/src/project, the probes of
packages/forge/src/media, the Voiceover, the presenter track and the wardrobe of packages/forge/src/assets (the
readers of what packages/forge/src/reel and packages/forge/src/reel/presenter write) and the guard and the zip of
packages/forge/src/reader.

| What | Written by | Read by |
| --- | --- | --- |
| `reelforge.toml` `[checks] commands`, `post_types.<type>.facts_command` | people | `check`, `facts`, through packages/forge/src/project |
| `content/<state>/<post>/copy.json`, `facts.json`, `assets.json` | people, the skills, `facts` (facts.json) | `check`, `handoff`, `deliver` |
| `brand.toml` `[[assets.required]]`, `[facts]`, `[texts] rules` | people | `check`, `facts` |
| `<renders>/<post>/post-N.jpg\|mp4`, `reel.mp4`, `image.jpg`, `caption.txt`, `carousel/index.html` | the render (the Renderer seam) | `handoff`, `deliver` |
| `<renders>/<post>/handoff.json` | the render, through `handoff.write` here | the publishing apps (Studio) |
| `<renders>/<post>/delivery.json`, `delivery/` (slides/NN.jpg, reel.mp4, image.jpg, caption.txt, preview.html, `<post>.zip`) | `deliver` | people, `deliver` (the receipt) |
| `<renders>/<post>/carousel/.slides/` | the render (its slide cache) | removed by `deliver --force` |
| `content/<state>/<post>/publication.json` | Studio (see below) | `handoff` |
| `golden/cases.json` | ReelForge, through [`golden/generate.py`](golden/generate.py) | the tests of packages/forge (test/content) |

Every file keeps ReelForge's bytes: facts.json (`json.dumps(…, ensure_ascii=False, indent=2)`,
no newline), handoff.json (the same and a newline, `handoff_version` 1, keys in ReelForge's order,
`series` only when copy.json has one, `cover_ms` an int and `first_scene_seconds` a float),
delivery.json (`indent=2`, ASCII, a newline), preview.html, caption.txt and the zip. The
TypeScript API is camelCase; the keys on disk do not change.

## The oracle

The port starts from **ReelForge v0.16.0**, commit `f401edd7ec683fe5dccbf6293189e9b74d51866e`
(Python 3.14). To write the golden cases again, from a ReelForge checkout at that commit:

```sh
uv run python <socialForge>/contracts/content/golden/generate.py
```

It stops unless the ReelForge it imports is 0.16.0. Each case is a project in a temporary folder
(the plain brand pack of the reader test, or the example brand pack of the engine with its posts
`compound-interest` and `week-in-review`) and a list of `reelforge <argv>` steps run on it in
order, each in a fresh Python process started from a bootstrap; every step keeps stdout, stderr,
the exit code, the files written or changed and the files removed. It is deterministic: two runs
write the same file.

The bootstrap replaces what this package does not own with fakes the tests copy
(`test/helpers.ts`):

- **the render**: `prepare` writes `<renders>/<post>/carousel/index.html` (`#root` 1080×1350);
  `render` writes post-1.jpg … post-N.jpg (a baseline JPEG header and `<post> slide <n>`),
  reel.mp4, image.jpg and caption.txt (the composed caption, stripped, and a newline), then
  handoff.json with `handoff.write`. `.fake-skip` lists the parts it leaves out, `.fake-size`
  (`WxH`) the size of its slides;
- **git**: `states.tracked` is false for the paths listed in `<content>/.git/untracked`;
  `states.commit_and_push` appends `<message>: <paths>` to `<content>/.git/commits.log` and
  returns the text of `<content>/.git/fail`, if any. The port's `onTransition` fake does the same;
- **the zip clock**: every member stamped 2026-01-01 00:00:00, mode 0o100644 (`ZipInfo.from_file`
  takes them from the file; the port's `Place.zipStamp`).

`hook-check` runs `python -m reelforge check` in a child process without the bootstrap (check needs
no fake). Nothing reads the clock otherwise.

| Group | Cases |
| --- | --- |
| `check` | a post that holds, the example posts; every missing field, too many slides, the caption (empty, emoji, a phrase to avoid, too long, too many hashtags), every inspiration rule of facts.json; the series; every FormatsError; the assets the brand pack requires (missing, empty, by block) and every problem of assets.json; the text picked in the reader test (the guard); `--provider=` |
| `checks` | `[checks] commands`: one that passes, fails with and without a message, cannot start (exit 3), failing and unavailable together, the post appended, the rules before the checks |
| `facts` | a new post, the fields kept from the research, an approved post, no source, an unknown type, no post types, every unsafe identifier, every way the source fails (exit, no message, prose, a list, a missing command), every core problem, every declared field type |
| `hook` | every payload with nothing to check, a post that holds, breaks, has checks that cannot run or fail, an example post, each state, a relative path with and without `cwd`, a broken reelforge.toml |
| `handoff` | a draft, rendered posts (text and `--json`), the example posts with a reel (`cover_ms`), incomplete, empty and extra slides, no slides, each state and none, every error, every wrong copy.json, `--approved` with none and with posts |
| `deliver` | a carousel delivered, reused, rendered again after a change (facts.json, a logo of the post) and only the carousel or the caption after a slide removed or altered or caption.txt changed, `--force`, `--json`; every format; reel and image; the example posts; a missing carousel or caption, slides of another size or not JPEG; the rules and a failing check before the delivery; a carousel of more than nine slides |
| `states` | approve and mark-published without a repo, a draft published, with a repo (the fake commit), an untracked draft, a failing push (exit 1), every error, without an approved folder, an example post |
| `usage` | every wrong command line of these commands and an unknown one (ReelForge: its command list, exit 1; the port: its usage, exit 2) |
| `folders` | `--example`, `--esempio`, `--content=` and `--out=` relative, from a subfolder, without a project |

`<ROOT>` is the root of a case, in the outputs, the files and stdin. In delivery.json the source
fingerprint is `<SOURCE>` and each media hash `<MEDIA>`: both hash absolute paths, and the source
fingerprint also the engine's own files, which are not ReelForge's here. `digests` pins the hash
function itself (`_digest`: SHA-256 of the extra text, then of each path, a NUL byte and the
SHA-256 of its bytes) on fixed path strings. [`golden.ts`](golden.ts) has the types and
[`schema/golden.schema.json`](schema/golden.schema.json) the schema. The tests compare every byte
as text or base64, so 7 and 7.0 stay apart.

Steps where ReelForge ends in a traceback are not golden cases (copy.json or facts.json that is
not JSON or not an object during check, `hook: 5`, a post that does not exist for check or
deliver); the port prints one line there (below).

## The public API

| ReelForge (Python) | Here (TypeScript) | Note |
| --- | --- | --- |
| `cli.checked(cf, content, out)` | `checked(cf, content, out, scope, { spawn })` | returns the line; ContentError (exit 3 when checks could not run) |
| `checks.run`, `after_render`, `output_of`, `Report.failure_message`, `unavailable_message` | `checks.run`, `afterRender`, `outputOf`, `failureMessage(report, cf)`, `unavailableMessage(report, cf)` | `spawn` injectable |
| `assets_check.brand_problems`, `post_problems`, `problems`, `required` | `assetsCheck.brandProblems`, `postProblems`, `problems`, `required` | |
| `facts.write`, `core_problem`, `field_problem`, `FactsError` | `facts.write(config, type, id, fields)`, `coreProblem`, `fieldProblem`, `FactsError` | `post_id_problem` is packages/forge/src/project's |
| `hook.run`, `project_of`, `post_of` | `hook.run(payload, stderr, options)`, `projectOf`, `postOf` | |
| `handoff.build`, `write`, `inspect`, `locate`, `text`, `approved`, `approved_text`, `carousel_problems`, `missing_pieces`, `slide_files`, `slide_path` | the same, camelCase, with the `scope` | `build`/`write` take `{ formats, firstScene }` |
| `content.creative_summary`, `slide_kinds`, `presenter.outfit_of` | `creativeSummary`, `slideKinds`, `outfitOf` | |
| `publication.read`, `describe` | `publication.read`, `describe` | the reading only |
| `plans.of(cf, post, content, [REEL]).reel` (its scenes) | `plans.reelTiming(cf, post, content, scope)` | the timing only, below |
| `reel_checks.facts`, `silent`, `problems` | `reelChecks.facts`, `silent`, `problems` | async, packages/forge/src/media's probe |
| `delivery.deliver`, `Delivery.as_dict`, `text`, `source_fingerprint`, `slide_fingerprint`, `media_of`, `media_hashes`, `jpeg_size`, `template_size`, `slide_problems` | `delivery.deliver(cf, content, out, scope, options)`, `asDict`, `text`, `sourceFingerprint`, `slideFingerprint`, `mediaOf`, `mediaHashes`, `jpegSize`, `templateSize`, `slideProblems` | `_digest` is `digestOf` |
| `states.approve`, `mark_published`, `Move.note` | `states.approve(config, name, content, onTransition)`, `markPublished`, `note(move, name)` | |
| `cli.main` for these commands | `main(argv, io, place)` | the bin `forge-content` |

## The seams

**The render.** `deliver` renders again through `Place.renderer`:

```ts
interface Renderer {
  prepare(cf: string, content: string, out: string, formats: readonly string[]): void | Promise<void>
  render(cf: string, content: string, out: string, parts: readonly string[]): void | Promise<void>
  readonly carouselTemplate?: string | null   // formats/carousel/hyperframes/index.html
  readonly places?: readonly string[]         // the engine files the render reads
}
```

`prepare` is ReelForge's `render.prepare` (the projects of the formats, `fill`), `render` its
`render.render` for the parts (formats and `caption`): it writes the media, caption.txt and
handoff.json (`handoff.write`, here). The command line has none (`NO_RENDERER`): a delivery that
needs a render stops with `<post>: the render is not in forge-content: …`, exit 1; one whose
render is intact is delivered. The JPEG and MP4 of the slides, the HyperFrames staging, the slide
cache (`render.slide_keys`; `slideFingerprint` is here for it) and the `[checks] after_render`
commands (`checks.afterRender` is here for it) are the render's. Nothing here encodes a JPEG:
delivery copies the rendered files and reads their size.

**git.** `approve` and `mark-published` move the folder, as ReelForge does, and then, when
content/ is a git repo of its own (`<content>/.git` exists), call `Place.onTransition`:

```ts
type OnTransition = (event: {
  cf: string; from: string; to: string; verb: 'approved' | 'published'
  repo: string; folder: string; old: string; new: string; message: string
}) => string | null | Promise<string | null>   // null: saved; otherwise why not
```

There ReelForge runs `repository.tracked` (before the move) and `commit_and_push` of `old` and
`new` (or `new` alone for a draft git never tracked) with the message `<post>: approved` or
`<post>: published`, pushing to `main`. packages/forge/src/repository plugs in there: the bin of
`forge-content` (and `reelforge`, packages/forge/src/cli) passes its `gitTransition`, which commits
with the system git and pushes by the push setting (`FORGE_PUSH`: never, ask, always;
[contracts/repository](../repository/README.md)); `test/repository.test.ts` replays the golden
cases of contracts/repository through `forge-content` with it. A program that calls `main`
without a hook: a move in a repo is `not saved (no repository is plugged in to commit and push it)`, exit 1,
the folder moved, as a failing push is in ReelForge. Without a repo: `not committed: …`, exit 0,
as in ReelForge.

**The publication record.** `reelforge record` writes publication.json and moves the post to the
published, locally, with no git. Studio is the one writer of publication.json in this
repository, so record is not here; `handoff` only reads the file (`publication.read`), and the
`reader_test` block it would carry is packages/forge/src/reader's `readerSummary`.

**The Scene Plans.** `plans.reelTiming` builds only what the Handoff reads of the reel Scene Plan:
the scenes and their length (the block's, or the Voiceover's script blocks, with packages/forge/src/assets's
`voiceover.found`), and the stops of plans.of on the way (a Voiceover that does not fit, a
presenter track older than its audio, a pose missing from the outfit). The sounds, cuts, music,
lip sync scenes, sources and the carousel and image plans are compose.py's and the render's.

**`[texts] rules` and `cover.art`.** Their format is not decided. `[texts] rules` are read as
strings; a name ending in `.ts`, `.js` or `.mjs` is a module of the project (a path from its root)
loaded with the loader of packages/forge/src/models, exporting `captionProblems(caption, facts)` and/or
`hashtags(facts, tags)`; check adds the caption problems. Any other name is a Python module and
every command stops with `[texts] rules <name> is Python: convert it to .ts`. `cover.art` is only
read for its presence (the hook size of the Scene Plan): never loaded here, so no Python art stops
these commands; the render will decide.

## Differences from ReelForge

| Difference | Why |
| --- | --- |
| A wrong command line prints the usage of `forge-content` with exit code 2 (ReelForge: its whole command list, exit 1); `--help` prints it; a command of ReelForge outside this package is a wrong command line here | the convention of the packages of this repository |
| The hook runs `forge-content check <post>` and names it in its messages (ReelForge: `python -m reelforge check`, shown as `reelforge check <post>`) | the command of this package |
| A move in a content repo calls `onTransition` instead of git (the bin plugs in packages/forge/src/repository, which pushes by `FORGE_PUSH`, default `ask`); without a hook it is not saved, exit 1 | git is packages/forge/src/repository's (above) |
| delivery.json's `source` covers the engine files of this repository (packages/forge/src/models' blocks and the Renderer's `places`, not ReelForge's package), so a delivery made by ReelForge is rendered again once; `engine` is `"0.16.0"`, the ReelForge whose files this package writes | the engine is another program |
| The Three.js files of the fingerprint are the library and the whole folder (ReelForge: the library and the files its staging copies) | three is not ported |
| What ReelForge ends in a traceback is one line, exit 1: Python's last line (`TypeError: …`, `json.decoder.JSONDecodeError: …`) for a copy.json or facts.json that does not compose | one-line errors |
| `[texts] rules` are TypeScript or JavaScript modules by path; a Python one stops (above) | no Python here |
| The slide numbers of `post-N.jpg` and the keys of assets.json are ASCII digits (ReelForge's `\d` and `isdigit` also take other Unicode digits) | no render writes them |
| `talking_scene` of the presenter track is not run when the Handoff builds the reel timing | it is the lip sync of the render; only the timing is read |

## Changes in ReelForge after v0.16.0

From `git log v0.16.0..develop` on the files of this slice (rules.py, checks.py, reel_checks.py,
assets_check.py, facts.py, hook.py, handoff.py, delivery.py, series.py, plans.py, states.py,
repository.py, content.py, post_formats.py, publication.py, compose.py and cli.py); d3bcfa5 of the
branch `fix/montage-review` touches none of them.

| ReelForge commit | Change | Done here |
| --- | --- | --- |
| 914af21 (develop, not on origin) | handoff.py: a model with its own cover (`Model.cover`, the montage) takes `first_scene_seconds` from `Model.first_scene` and `cover_ms` from `cover_at` | done at d3bcfa5: `handoff.ts` |
| 914af21 | plans.py: a model that builds its own reel Scene Plan (`Model.reel_plan`) builds it from the renders folder, with a Voiceover of one block | done at d3bcfa5 in packages/forge/src/compose (`plans.ts`) |
| 914af21 | reel_checks.py: `ReelFacts.target`, the loudness of the model, for `normalize` and `loudness.problems` | done at d3bcfa5: `reel-checks.ts` (`PlannedReel.loudness`) |
| 914af21 | compose.py: the montage Scene Plan | done in packages/forge/src/compose (compose.py's Scene Plans are not here) |
| 94ab7a8 (develop, not on origin) | cli.py: `reelforge montage assemble` and `silences` | done in packages/forge/src/render (not a command of this slice) |
