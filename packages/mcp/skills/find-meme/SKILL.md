---
name: find-meme
description: "Recommend a meme for a post's cover, above all an explainer - three known formats where the post's tension becomes the joke, with the presenter as protagonist, the lettering and a blank template. Use in the post flow when the page type's critiques list find-meme, or when asked for a meme for a post."
---

# Find a meme

A meme on the cover is the post's **hook**: full width, as the first slide (an `image` block),
making a phone scroller laugh at first sight. The work is finding the format where the post's
**tension** (what one expects against what happens) becomes the joke. A meme stuck onto a post is
worth less than the usual cover, and "none reaches the bar" is a good answer.

## The environment

- `{{reelforge}} info --json`, from the project. In the post flow this skill belongs only when
  `page.preset.critiques` lists `find-meme`; otherwise the page type takes no meme cover, say so.
  Asked directly on such a page, or for a post whose model has no image block first
  (`{{reelforge}} check <post>` stops on that), the proposals are ideas, marked as such.
- The post: `copy.json` and `facts.json` in its state folder. Its neighbours and their covers: the
  three before and after in the `calendar` knowledge file, else on Studio's calendar
  (`{{studio-url}}/api/calendar`, when Studio runs), else the latest approved and published posts.
- `page.language` for lettering and title; `brand.presenter` and the `[presenter]` table of
  `brand.file` (`folder`, `base_outfit`, `poses`, `expressions`).
- Knowledge files, each a calibration (a missing one is a skipped calibration: say which): `voice`,
  `niche` (whose memes count), `lessons`, `images` (rules for images and covers, such as post types
  that never get a meme), `presenter_character`, `presenter_guide`, `meme_library` (else
  `image_library`: memes already made and where they went out).
- Blank templates go into `<drafts>/references/`, where `<drafts>` is `bozze/` in the presenter
  folder (in `folders.brand` without a presenter): `ffmpeg -loglevel error -y -i <url>
  <drafts>/references/<format>.png`, from imgflip or similar. Look at each file you download.
- The chosen meme is drawn by the `images` skill (`{{reelforge}} image meme …`), which costs an
  Image Provider call: not this skill's job.

## What a proposal must pass

- **The joke is the post**: every panel is a piece of it (promise, reality, reaction); the joke
  reads alone and makes one want to swipe.
- **One protagonist**: the presenter, else an anonymous drawn figure. Other roles become objects,
  signs or lettering. Keep the composition, never real faces or recognisable characters.
- **The true reaction**: the original's expression, one the presenter has or that can be
  described to the image generator.
- **Short lettering**: at most 5 words per panel, readable on a phone; every figure from
  `facts.json`.
- **The page's tone**: it teases a situation or a stereotype, never a company or a person. A
  delicate topic gets no meme.
- **Variety**: different from the neighbours' memes. A library meme is fine if the joke holds; say
  where it already went out.
- **The title**: the image block puts a `title` above the picture, at most 5 words and 20
  characters.
- **A clean blank template exists**: a format without one gives its place to the next.

Formats age fast: when unsure a format is still alive for the `niche` audience, in the page's
language and culture, search the web before proposing it.

## The answer

Three proposals, best first, each with: format, template file and link, the joke in one line,
panel by panel what the presenter does and the lettering, the `title`, why it stops the thumb and
what might not be understood. The author chooses. If none reaches the bar, the cover stays the
usual one.

Reviewed: 2026-12-24, claude-opus-5-5.
