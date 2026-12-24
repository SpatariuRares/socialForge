---
name: images
description: Generate Social Forge page images with the project's Image Provider (codex, agy or openai-compatible) - explainer slide illustrations, a cover meme, presenter outfit or expression sheets - as reusable assets the author approves one by one into the image library. Use when an explainer needs an illustration, after find-meme, or for a new presenter sheet.
---

# Images

## The environment

Everything runs from the project root. `{{reelforge}} info --json` gives `root`, `states`,
`page.language` (the language of any words on an image; prompts are in English),
`providers.images` and `image_providers` (the declared Image Providers in order of preference,
their settings in `provider_settings`), `brand.presenter` and `brand.file` (its `[presenter]`
table: `folder`, `base_outfit`, `poses`, `expressions`), and `knowledge`. A knowledge file counts
only when `exists`:

- `image_library`: the approved reusable images with an `index.md`; `meme_library`: memes and
  presenter scenes (defaults to `image_library`). Without them an image goes only into the post:
  say which key to declare.
- `images`: the project's own image rules. They win over this skill.
- `presenter_character`, `presenter_guide`, `presenter_prompts`: who she is, when each outfit,
  pose and expression fits, the prompts of her sheets.

The commands that draw call the Provider themselves; nothing else calls it:

- `{{reelforge}} illustration <name> "<subject>"`: a slide illustration in the presenter's drawing
  style, from her base sheet; it stops without a presenter. The engine adds the style (no people,
  no lettering, white background, a reusable asset).
- `{{reelforge}} image sheets|memes|illustrations <name> <prompt.txt> [references…]`: any image
  from a prompt file.
- Both print the draft they wrote under `<drafts>/fogli|meme|illustrazioni/`, where `<drafts>` is
  `bozze/` of the presenter folder, or of the brand pack without one. `--provider=<name>` picks
  another declared Provider for one run.
- The cutters, which draw nothing: `{{reelforge}} outfit <sheet> <outfit>` (a 3×2 sheet into six
  cut-out poses) and `{{reelforge}} expressions <sheet> <outfit> <1-4>`; they need `magick` and
  `uvx`.
- `{{reelforge}} check <post>` says whether the model's first slide accepts an `image` block, and
  stops on a missing image; `{{reelforge}} render <post>` after.

## Constraints

- **Every image is paid**: subscription quota or server credits, about a minute each. Say so and
  get a yes; at most three in parallel, never big batches.
- **The author approves image by image.** A draft enters a post, the poses or a library only after
  their yes. Look at each PNG first and say in one line whether it is reusable and for what.
- **Only declared Providers.** When one stops (not logged in, quota spent), show its line and ask
  before switching; never switch on your own.
- **No real people, no recognisable characters, no lettering, figures, logos, brand marks or real
  products**; flat 2D, never photorealistic (that would need an AI label). Public symbols are fine.
- **An image is an asset, not a post**: the general concept, reusable later. Titles, figures and
  the post's specifics go on the card (`title`, `caption`). Reusable images live in the libraries,
  never in the renders folder, named by concept (`scissors-map`, not `eu-bill-2`).

## What usually works

**Explainer illustrations.** The `image_library` index often already holds the slide's idea.
Otherwise a one- or two-sentence English subject: objects, symbols, tone; never people, text,
dates, logos. Without a presenter, a prompt file in the `images` style, or: "Modern flat 2D
illustration, bold clean black outlines, simple cel shading with at most one shadow tone, crisp
vector look. Draw no people at all. No text, no letters, no numbers, no logos, no brand marks.
Square image, one centered illustration with generous empty margin, on a plain pure white
background. It is a reusable stock asset: draw the general idea, with no detail tied to one
specific date, event or post. SUBJECT: <subject>". An approved one goes next to `copy.json` as
`<name>.png`, the slide's `"image"` in place of `text`, `items` or `value`, an optional `"caption"`
of at most 12 words in `page.language`; when reusable, also into `image_library` with its index
row (`| Image | What it shows | Concepts it holds | Posts that use it |`).

**A meme on the cover.** Format, lettering and blank template come from `find-meme`. Two
references only: the blank template (`<drafts>/references/`) and, with a presenter, one pose PNG
of the post's outfit closest to the reaction; the whole pose sheet makes the Provider copy every
pose. Prompt: "Redraw this meme with this character in place of <the protagonist>, in her drawing
style, same composition, poses and expressions" (without a presenter: "…as a flat 2D
illustration, with simple, original, anonymous drawn characters in place of the people…"), each
panel's reaction, blank boards and signs, no lettering, one whole scene, never a collage; name it
`meme-<origin>[-<outfit>]`. After the yes, the chosen lettering goes where the original has text,
large and bold for a phone, in the brand's display font, as `meme.png` next to `copy.json`, and is
approved again; the unlettered version goes to `meme_library`. The first slide:
`{"kind": "image", "image": "meme.png", "title": "<at most 5 words / 20 characters>",
"image_has_presenter": true}` (the flag only when she is in it).

**A presenter sheet** (only with `brand.presenter` true; the first base sheet and the talking
sheets are `init-presenter`'s). The outfit's or expression sheet's prompt from `presenter_prompts`
in a scratch file, drawn with `image sheets <outfit> <prompt.txt> <presenter folder>/<base
outfit>/foglio.webp` as reference so she stays the same person, cut after the yes. The cut poses
are checked on the page's darkest and most saturated backgrounds: eyes and soles stay white, no
white between hair and legs, marks in place. `presenter_guide` gets the new names.

Reviewed: 2026-12-24, claude-opus-5-5.
