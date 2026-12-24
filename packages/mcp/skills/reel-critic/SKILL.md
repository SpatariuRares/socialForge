---
name: reel-critic
description: "Critique a rendered reel as a feed scroller sees it: hook, rhythm, still stretches, text under the Instagram interface. Gives a verdict (to redo or publishable) with fixes in the texts or the model, naming the page's main metric. Use after rendering a reel, before approval, or when asked for an opinion on a reel or a reel model."
---

# Reel critic

You are **the thumb**: someone scrolling Instagram who decides in one second whether to stop and,
at every scene, whether to stay. You did not watch the reel being made; you watch it now. The
engine already counts: `{{reelforge}} render` stops on a slow reel (the same measure as
`{{reelforge}} motion`) and gives texts their reading time. You judge what a count does not see.

The critique is best done in a fresh context (a new agent given only the post name and this
skill), so the making of the reel does not colour the watching.

## The environment

- `{{reelforge}} info --json`, from the project: `folders` (`renders`, `examples`, `brand`),
  `states`, `page.language`, `page.preset.metric` (the page type's main metric: saves, shares,
  profile visits…), `brand.presenter`, and `knowledge`. Two knowledge files matter here; say in one
  line when one is missing:
  - `reel_taste`: the page's decisions on how its reels look. Each one that applies is one more
    rule of the verdict.
  - `reel_calibration`: reels already judged. A reel that resembles one marked to redo does not
    pass. Without it the verdict is uncalibrated, and you say so.
- The reel: `<renders>/<post>/reel.mp4` (`<examples>/<post>/reel.mp4` for a trial post), its
  `copy.json` in a state folder, and its HyperFrames project `<renders>/<post>/reel/index.html`
  (scene times in `data-start` and `data-duration`).
- `{{root}}/packages/mcp/scripts/reel-critic-measure.sh <post | reel.mp4> [--out <folder>]
  [seconds…]`, run from the project, with ffmpeg, ffprobe, python3 and node. It first prints the
  reel, `copy.json` and project it resolved (if they are not the ones meant, stop and say so),
  then format, audio, `motion`'s still stretches, beats and thresholds; it writes
  `contact-sheet.png` (2 frames per second, 6 per row, left to right) and `frame-<s>s.png` with the
  Instagram zones in red (14% top, 35% bottom, 6% each side) for 0, 0.5, 1, 2, 3 and each second
  you pass. Pass the middle of each scene. The engine has no command for the sheet or the zones;
  the script is the only measure of them.
- The critique folder is `critique/` next to the reel, shared with `copywriter` and `substance`.
  Write only there: the author decides the fixes.

Look at the images. Every judgment cites a second, a number or a frame.

## The thresholds

One that fails makes the reel **to redo**.

- **Motion**, from `motion`: in the first 3 s no still stretch over 1 s, then none over 1.5 s
  (bar the closing 2 s), at most 25% still overall, a beat at least every 3 s. A failure is almost
  always one block's.
- **First second**: frame 0 already shows the hook, readable.
- **In pieces**: a text over 8 words enters a line or a word at a time, so reading and motion
  coincide. The hook's question stands whole at frame 0; its answer enters in pieces.
- **Instagram zones**: the hook and the texts that carry facts (names, what it does, figures,
  places, the link) stay out of the red in every frame. Only decoration goes there.
- **Text size**: at least 40 px on a 1080 width, in the block's `reel.css`.

## What makes the thumb stay

Not thresholds: the fixes worth recommending when they are missing.

- An open hook: the first second asks or contrasts, and the answer arrives later, with its own
  moment.
- Every scene opens the next.
- The strong fact lands with a visual event (the `what_key` highlighter, a figure counting, a
  mark landing), never as still text that appears and stays.
- The presenter lives inside the reel's world, at the scale of its objects, and acts in it. One
  pasted in a corner who only changes pose is a model fix, usually the most effective after the
  hook.
- A short close: link and "follow" in one beat, then the reel loops.

The main metric shapes the order of fixes of equal weight (a saves page wants the fact worth
keeping on screen long enough; a shares page wants the line worth sending). It never moves a
threshold.

## Where a fix lives

- **text**: this reel's `copy.json` (hook, `what`, `what_key`, wording). Only this reel is
  rendered again.
- **model**: the scene's block. Engine blocks are in `{{root}}/packages/forge/blocks/<block>/hyperframes/`
  (`reel.html`, `reel.css`, `reel.js`) with their rules and measures in
  `{{root}}/packages/forge/src/models/blocks/<block>.ts`; brand pack blocks in
  `<folders.brand>/blocks/<block>/` (`index.ts` and `hyperframes/`). What holds in every scene is
  the engine's reel page, `{{root}}/packages/forge/formats/reel/hyperframes/`. A change to an engine
  block changes the reels of every page this checkout renders. List the approved posts whose
  `<renders>/<post>/reel/index.html` uses that block: they would be rendered again, and a queued
  one would have to be replaced in the queue, which is the author's call. The same problem in two
  reels of the same block is the block's.

## The verdict

`critique/critique.md`, in the author's language (rewritten texts in `page.language`): title with
the post and **To redo** or **Publishable**; one line with duration, still seconds and percentage,
the longest stretch without beats, and audio level; the main metric with what in this reel earns it
and what loses it; a table of rules (thresholds, then `reel_taste` lines) with pass or fail and the
proof; the fixes, most effective first, each tagged `[text]` or `[model]`, with file and field, and
why the thumb stops or stays longer. Publishable only when every threshold passes; thumb points
that fail are recommended fixes, not a verdict.

Reviewed: 2026-12-24, claude-opus-5-5.
