---
name: init-presenter
description: Set up a Social Forge page's presenter and resume where it stopped - character, prompts and `[presenter]`, base outfit sheet (or `reelforge import-mascot`), expressions, guide, talking poses, voice. A status script reports each step. Use when a page has no presenter yet, to continue a half-made one, add an outfit, or ask where she stands.
---

# Init presenter

## The environment

Everything runs from the project root. `{{reelforge}} info --json` gives `root`, `folders.brand`,
`page.language`, `providers`, `brand.file`, `brand.presenter` and `knowledge`; when it fails, its
one line is the answer (configuration is `init`'s work).

- **Where she stands**: `uv run --no-project --python '>=3.11' python
  {{root}}/packages/mcp/scripts/init-presenter-status.py <root> --json` returns `{"complete",
  "next", "steps": [{"step", "status", "reason"}]}` for `character`, `presenter`, `base-outfit`,
  `expressions`, `guide`, `talking`, `voice`, each `done`, `missing` or `broken` with its reason
  (the script's docstring says what "done" means for each). Exit 0 complete, 1 a step pending, 2
  the project cannot be read. It reads brand.toml itself, so a half-made `[presenter]` the engine
  refuses still gets its step reported. Asked "where is the presenter?", this is the whole answer;
  after each step it shows what is next, so the owner can stop and resume any time.
- **Drawing**: `{{reelforge}} image sheets <draft> <prompt.txt> [<reference>]` prints the draft,
  `<presenter folder>/bozze/fogli/<draft>.png`. It is paid.
- **Cutting**, which draws nothing: `{{reelforge}} outfit <sheet> <outfit>` (3×2 sheet, six poses;
  needs `magick` and `uvx` on the PATH), `{{reelforge}} expressions <sheet> <outfit> <1-4>`
  (same tools), `{{reelforge}} mouths <sheet> <outfit> <pose>` (4×2) and `{{reelforge}} eyelids
  <sheet> <outfit> <pose>` (2×1), both writing `mouth-fit-<pose>.json` without erasing each other.
  Each keeps its sheet in the outfit folder (`foglio.*`, `espressioni-<n>.*`,
  `mouth-sheet-<pose>.*`, `eyelid-sheet-<pose>.*`) and stops with one line on an empty cell or a
  head it cannot find.
- **Importing**: `{{reelforge}} import-mascot <mascot folder> <outfit> [--force]` turns a Talking
  Explainer mascot (a folder with `poses/`, `mouths/`, `mouth-fit.json`, `blink-fit.json`) into an
  outfit: poses, mouths, eyelids, fit files, faces as expressions, and prints the TOML to paste
  after `# paste into brand.toml`. It draws nothing and costs nothing. It stops, writing nothing,
  on an existing outfit folder unless `--force`.
- **Hearing a draft voice**: `node {{root}}/packages/mcp/scripts/init-presenter-hear-voice.mjs
  <voice file> show|take <folder> "<text>" [seeds…]` runs the engine's `voice show` and `voice
  take` on a voice file not yet declared in `[knowledge]`. The template is
  `{{root}}/packages/forge/speech-voice.toml`; the settings themselves are the `voice` skill's.
- The sheet prompts that work, and the size of each grid: [sheets.md](sheets.md).

## Constraints

- **One question at a time**, in the owner's language. Knowledge files are written in the language
  the project already uses for them (else `page.language`); prompts are in English.
- **Every drawn sheet is paid**: say it uses Image Provider credits and wait for the yes, every
  time, redraws included. At most three in parallel.
- **Nothing approved is lost.** Never overwrite an approved sheet, a cut pose or an existing
  knowledge file. A done step is redone only when the owner asks, and only what they name. A sheet
  already kept in an outfit folder is cut again, never redrawn. Cut only after a yes on the draft.
- **She stays the same person**: every sheet after the first is drawn with a reference (the base
  `foglio.*`, its real name from `ls`; for an imported outfit, one of its pose PNGs; for mouths and
  eyelids, the pose PNG itself). Sheets are drawn with `image sheets` directly, not through the
  `images` skill, which always attaches `foglio.webp`.
- **brand.toml is the owner's file**: only `[presenter]`, `[presenter.talking]` and `[knowledge]`
  change, every other line and comment kept, and `{{reelforge}} info --json` after each edit.
  Knowledge files go beside the others (else `<brand>/knowledge/`), declared relative to `root`.
- **`[presenter.talking]` comes last**, with only poses whose fit file has mouths: a talking pose
  without them breaks every command. A pose with mouths and no eyelids talks without blinking.
- **The voice is declared only once heard and kept.** `voice_id` comes from the owner, never
  guessed or picked from a catalogue. The take is paid: a yes first. Keys are never read, printed
  or passed; a missing key stops the take with nothing spent: name the variable
  (`{{forge-media-gen}} key set <VARIABLE> speech` or `.env.local`) and leave the file as an
  undeclared draft.

## What each step holds

- **character**: `presenter_character`, in the owner's words: her name and role on the page, a few
  traits and what she never does, how she speaks, her look (drawing style, palette, the traits that
  must never change).
- **presenter**: `presenter_prompts` with the base sheet prompt under the outfit's heading, and
  `[presenter]`: `folder` (default `<brand folder>/presenter`), `base_outfit` (default `base`),
  `poses` in sheet order (the engine's six: `present`, `hello`, `explain`, `point`, `think`,
  `celebrate`), `[presenter.roles]` each on an existing pose. `brand.presenter` turns true.
- **base-outfit**: a mascot imported, or the base sheet drawn without a reference and cut. From an
  import, `[presenter]` takes the printed `poses` and `expressions` and `[presenter.talking]` the
  printed line, never edited by hand; a role whose pose is gone is the owner's to move. What the
  import made is not drawn again; character, prompts, guide and voice still are.
- **expressions**: one to four sheets of six half-length faces, names distinct from the poses,
  appended to `expressions` in prompt order (the cutter cuts by number and order).
- **guide**: `presenter_guide`, a section per outfit, a line per pose and per expression with the
  moment it suits, every name exactly as in `[presenter]`. Proposing the "when" lines and letting
  the owner correct them in one pass is quicker than asking. An existing guide only gains what it
  lacks.
- **talking**: the poses she speaks in, each with a mouth and an eyelid sheet. Poses with closed
  eyes or a hand on the face fit poorly; the owner may drop a pose whose fit fails instead of
  redrawing.
- **voice**: `speech-voice.toml` copied from the template into the knowledge folder, comments kept,
  only the section of `providers.speech` filled; `show`, then after a yes one take of a short line
  in her way of speaking into `<presenter folder>/bozze/voce`, played to the owner (`afplay` on
  macOS). Kept: declared as `speech_voice`. An undeclared file already at that path is an earlier
  draft: ask before reusing it.

Another outfit later: its prompt in `presenter_prompts`, drawn with the base sheet as reference,
cut with `outfit`.

Reviewed: 2026-12-24, claude-opus-5-5.
