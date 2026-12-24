---
name: prepare-post
description: "Prepare one post (reel, carousel, single image, explainer) from facts to an approved render: research, facts.json and copy.json, the page type's critiques, the design, images and voice, render, review, and the author's approval with `reelforge approve`. Use for a new post, a redo, or one piece only (reel, carousel, image, caption); starts from a Post brief when one exists."
---

# Prepare a post

One post, from its facts to the approved render. Talk to the author in their language; every text
of the post is in `page.language`. Run the engine from the project folder.

## The environment

- `{{reelforge}} info --json`: the folders, `states`, `page` (`language`, `formats`, `preset`),
  `post_types`, `brand.presenter`, `reader_test` and the `knowledge` files. `page.preset` is
  already merged with the brand pack: read it, never merge or guess it. If `info` fails, show its
  line: a missing configuration is the `init` skill's work.
- **Knowledge files** (each may be missing; say in one line which are). `prepare_post` holds the
  project's rules for this flow and wins over this skill, over the brief and over any creative
  idea: read what it names first. `copy_rules`, `voice`, `presenter_character`, `lessons`,
  `hook_examples`, `swipe`, `niche` shape the texts; `image_library`, `meme_library`,
  `direction_decisions` serve the images and the review.
- **The post**: `<id>/` in one of the `states.<state>.path` folders, rewritten where it is;
  otherwise a new draft of a type from `post_types` (ask when there are several). A test post
  lives in `folders.examples` and every command takes `--example`. Work files go in
  `<renders>/<id>/`: `plan.md` (the design), `critique/` (`copy.md`, `substance.md`,
  `critique.md`), `direction/direction.md`. Blank meme templates go in `<drafts>/references/`
  (`bozze/` in the presenter folder, or `folders.brand` without a presenter).
- `{{reelforge}} facts <type> <id>`: writes facts.json from the type's source, keeping any
  `research` and `instagram_site` already there. If the source fails or says the subject lacks
  something, the subject does not suit a post: say so.
- `{{reelforge}} check <id>`: the rules of the model and the page on copy.json and facts.json, the
  formats, the carousel assets, and that captions and slide sources never cite `inspiration`. The
  plugin ran it as a hook after every edit; here nobody does: run it after each edit of copy.json
  or facts.json and fix what it lists.
- `{{reelforge}} sync`: previews each model's example under `<renders>/preview/`.
- `{{reelforge}} render <id>`: fills, checks and renders `page.formats` (or the post's `formats`)
  into `<renders>/<id>/`: `reel.mp4`, `post-N.jpg` (`post-N.mp4` for an animated slide),
  `image.jpg`, always `caption.txt` and `handoff.json`. `render <id> reel|carousel|image|caption`
  renders only that piece, even one not configured, and refreshes `handoff.json`. It stops on a
  rule (fix copy.json) or on a slow reel (the cause is almost always a block). HyperFrames runs at
  the version the project pins.
- `{{reelforge}} approve <id>`: moves the post to the approved and commits the move when the
  content folder is a git repo. Unlike ReelForge, it pushes only by `FORGE_PUSH`: with the default
  (`ask`) it prints `committed, not pushed` and the `forge-repository push` command to run; with no
  repo of its own it says nothing was committed: commit as the project does, or tell the author.
  On a post already approved, only its changed files are committed. Show any line where it stops.
- **Blocks and models** are TypeScript: a brand pack block is `brand/blocks/<name>/index.ts` with its
  templates in `hyperframes/` (a sound needs its track in `hyperframes/reel.json`). A Python model
  or block stops with `… is Python: convert it to .ts`. `{{root}}/packages/forge/src/models/README.md`
  has the contract.
- **A Post brief**, `<renders>/<id>/brief.md`, exists when the post was planned in a batch
  (`to-briefs`). Its state comes from
  `uv run --no-project --python '>=3.11' python {{root}}/packages/mcp/scripts/to-briefs-frontier.py <renders or examples folder> --json`
  and its status is set with
  `uv run --no-project --python '>=3.11' python {{root}}/packages/mcp/scripts/to-briefs-status.py <brief> in-progress|done`.
  The engine has no command for briefs.
- **The critiques**: `page.preset.critiques` lists the ones this page runs; each is a skill of
  that name (`copywriter`, `substance`, `find-meme`, `director`, `reel-critic`, or a project's
  own). A critique not listed is not run: say once which ones the page type skips.
- **The reader test**: when `reader_test` is not null and the post makes a carousel, the texts are
  chosen by simulated readers before any design: [reader-test.md](reader-test.md).
- Other skills this flow calls: `images` for every image, `voice` for a spoken reel, `find-meme`
  for a meme cover, `director` and `reel-critic` for a reel.

## Constraints

- **The author decides, at three points**: the design before any image or voice is generated, the
  pick among reader-test variants, and the approval. Show and wait for an explicit yes at each.
  When a project tool launches this flow with its own instructions, its stops replace these waits.
- **Approval is where the flow ends.** Run `approve` only after the author's yes. Dates, the queue
  and publishing belong to the project: say the next step `prepare_post` names, if any, and stop.
  Never publish, upload or schedule; push the content repo only when the author says so.
- **Every fact has a source.** Each verifiable fact goes in facts.json `research` with its URL; no
  number in copy.json that facts.json lacks; no copied sentences. No names, roles, emails or phone
  numbers of people anywhere in the post; no figures from unofficial sources. `instagram_site` is a
  profile the company's own site links (a visible link wins over JSON-LD `sameAs`), never one
  found by searching Instagram, never a person's.
- **The brief records decisions already made** (type, formats, angle, hook, facts, model,
  acceptance criteria): do not ask them again or invent others. A brief that the frontier reports
  `blocked`, or names in a problem, stops the work before it starts (show what it waits on).
  `ready` becomes `in-progress` when you start; `done` after approval. Its `formats` replace
  `page.formats` here. Every departure from it is told to the author when it happens and appended,
  dated and with the reason, to its `## Log`; its decisions are never rewritten.
- **Ask the maximum reel length** when the post makes a reel and the model uses `reel_seconds` (not
  a news recap, which lasts as long as its news). A post without a reel has no `reel_seconds`.
- **Images enter the post only once approved**, each one (`images`). Reuse `image_library` and
  `meme_library` when one fits.
- **A change re-runs what it affects**, and you say so: a text change re-runs the text critiques
  that apply and `check`; an image or block change re-renders and re-checks the result. A bare
  render followed by "shall I approve it?" skips that.
- **The engine's blocks are never changed from a project**: report the problem. A new block goes in
  the brand pack, uses its tokens (never copied values) and needs the author's yes.
- A director proposal on a model is applied only after the author's yes, and each answer goes into
  `direction_decisions` with why. A new trait of the presenter goes into `presenter_character`
  only after the yes.

## Writing the facts and the texts in a fresh agent

The plugin had a `post-writer` subagent; MCP cannot ship one. Writing in this session is fine. When
the research is long, a fresh general-purpose agent (in Claude Code, the Agent tool) keeps it out
of this context. Give it the project folder, the post id and type, the reel length if chosen, the
brief's decisions, what to change, and these duties: run `{{reelforge}} info --json` and read the
knowledge files; `{{reelforge}} facts <type> <id>`, then web research on primary sources (for a
company its site and public sources, for a topic the official text in force; a downloaded PDF is
read with `pdftotext -layout <file> -`); copy.json in `page.language`, in its own words, from the
model's example post; done when `{{reelforge}} check <id>` passes. It does not render, approve,
publish or commit. Ask it back for the whole copy.json, the new facts with URLs, the knowledge
files it found missing, and an alternative hook if its own does not convince it. Read the
resulting copy.json yourself either way.

## What usually makes a good post

**The texts.** When `page.preset.model` is an engine model, the format matches it: «spiegazione»
is `"format": "explainer"`, «meme» `meme`, «promo» `promo`, «news-recap» `news-recap`. An explainer
has `name`, `hook`, `emoji`, `tag_hook`, `reel_seconds` (only with a reel), the whole `caption`
with its sources, and `slides`, each with `tag`, `title`, a `pose` with a presenter, and one
content (`text`, `items`, a figure with `value`, `label`, `source`, or an illustration with
`image`, `caption`); a chosen cover meme is the first slide. A promo has `offer`, `proof`, `cta`
instead of slides; a news recap 3-5 `news` (`headline`, `line`, `source`, `tag`, `pose`) and no
`reel_seconds`; a meme `name`, `setup`, `hook` (the punchline), `image`, `caption`. `check` names
what is missing. The slide sequence is the one that tells this post best, varied from nearby
posts, using the brand pack's layout variants (`brand.layouts`) and respecting
`brand.min_compositions`. Three.js models (`{{reelforge}} three check`) can appear as `scene3d`
slides with only the controls it lists. When the model composes the caption, write only the lines
it asks for. The page type's `copy_rules` (in `page.preset`) are tested by the critics: a caption
without the call to action they ask for fails.

**The critiques before the design.** `copywriter` gives a score and rewrites: apply the one it
picks or a better one; if it is still not satisfied after a rewrite, show the author the
alternatives. `substance` corrects claims; when it says to rethink, show the angle it proposes
and let the author choose. `find-meme` runs when the cover can carry a meme (the model's first
slide is an image block) and has none approved, and again if the hook changes.

**The design** (`plan.md`): scenes and timing for a reel, slides for a carousel, one frame for an
image, with the blocks, their content and the assets they need. A meme goes on the cover, full
width, shown with its template (or the brand pack's cover art). With a presenter in a reel, she
lives inside the animation: each scene says where she stands in the reel's world at the scale of
its objects and what she does (walks, points, holds what appears), never a still figure in a
corner changing pose; list the poses she needs. With `director` listed, run it on the plan and put
its proposals next to the scenes they touch.

**Voice.** For a spoken reel (the project's rules or the author's request), `voice` works on the
final texts, one script block per reel scene; with `voice.wav` and `timings.json` in `voices/`,
`fill` and `render` align each voiced scene and put the music under the voice.

**The review.** Look at the rendered media yourself first: readable text, nothing cut, brand
colours. For a reel, `reel-critic` (naming the page's main metric) and `director` on the reel run
together; a redo verdict means fixing the text or the model and rendering again. At the approval
show the files, the caption, the verdicts, the director's proposals and, with a brief, each
acceptance criterion with its verdict.

**One piece only** ("only the reel / carousel / image / caption"): no new research, change only the
fields that piece reads (a shared field, such as a hook carousel and image both use, means
proposing to redo the pieces it touches), a design only if the shape changes, only that piece's
listed critiques (`copywriter` on changed fields, `substance` if a claim changes, `reel-critic`
and `director` only for the reel), and `render <id> <piece>`. A brief's decisions still hold;
skip its frontier and status. At the approval show the redone piece and what changed.

Reviewed: 2026-12-24, claude-opus-5-5.
