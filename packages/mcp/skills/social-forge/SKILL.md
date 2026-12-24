---
name: social-forge
description: Where everything of Social Forge is - the engine commands (reelforge, forge-*), the page's project, Studio, the publishing queue and the analytics - and the constraints that hold for every task. Load it first, before any other social-forge skill, or when asked how Social Forge works.
---

# Social Forge

Social Forge makes Instagram posts (carousels, reels, single images) for a page and publishes them.
This checkout is at `{{root}}`. Each package runs on its own; its README is the reference.

## The environment

- **The engine** (`packages/forge`): `{{reelforge}}` from the page's project folder, the TypeScript
  port of ReelForge 0.16 with the same commands. Call it by that path: a plain `reelforge` on the
  PATH may be the old Python ReelForge. `{{reelforge}} --help` lists every command;
  `{{reelforge}} info --json` gives the project's root, folders, states, post types, brand pack and
  knowledge files. Other bins of the engine: `{{forge-render}}`, `{{forge-content}}`,
  `{{forge-media}}`, `{{forge-media-gen}}`, `{{forge-presenter}}`, `{{forge-reader-test}}`,
  `{{forge-project}}`.
- **The project**: a folder with `reelforge.toml` (found by walking up from the current folder),
  its brand pack and its content folder, one folder per post (`copy.json`, `facts.json`, and for
  some models `cuts.json`, `words.json`, `voices/`). Posts move between state folders (`drafts`,
  `approved`, `published` by default). Renders go to the renders folder, outside the post.
- **Studio** (`packages/studio`): the local web app of the editorial calendar, approval, the
  publishing queue and Analytics. Start it with `{{studio}}`; it answers at `{{studio-url}}`.
  Its JSON API answers curl: `GET /api/calendar`, `GET /api/analytics`,
  `GET /api/post-media?cf=<folder>&format=<format>`, `GET /api/profiles`. Loading the calendar is
  not a pure read: it fills `insights.json`, merges collected readings and updates the collector's
  follow list in R2 (all additive). The `studio` skill has the details and the live routes.
- **Publishing** (`packages/publisher`): a Cloudflare cron Worker that publishes Studio's queue,
  one round every 15 minutes, and writes what each round did to the private bucket, which Studio
  reads back. `{{publisher}} deploy:check` is a dry run; the `publisher` skill has the round.
- **The prompter** (`packages/prompter`): `{{prompter}}`, a local page that listens while the
  author films a take and writes the suspected stumbles and the author's notes to the draft's
  `bloopers.json`, which the montage reads.
- **Voice clone** (`packages/voice-clone`, new): `{{voice-clone}}`, a voice profile from the
  author's own recordings and lines spoken in it, locally with VoxCPM2 on Apple Silicon.
- **Analytics** (`packages/analytics`): `{{forge-analytics}} report` over the `insights.json` of
  posts, and a Cloudflare cron Worker that reads Instagram Insights at fixed days after publication.
- **Shared formats** live in `{{root}}/contracts/`, with their producers and consumers.

If a command says `dist/` is missing, the packages are not built: `npm run setup` in `{{root}}`.

## Constraints

- **The author decides**: the topic, the pick among variants, approval and publication. Show the
  choice; do not make it.
- **Nothing live without an explicit yes**: scheduling into the queue, publishing, deploying a
  Worker, changing the queue in R2. A date on a post is intent, approval makes it eligible, only an
  explicit queue operation schedules it.
- **No paid call without a yes on its price**: image and speech Providers, paid APIs.
- **Facts have sources**: every claim of a post is in `facts.json` with its URL.
- **Run `{{reelforge}} check <post>` after every edit** of `copy.json` or `facts.json`: it stops
  on the rules of the page and the model, the formats and the assets. The old plugin ran it as a
  hook; here nobody runs it for you.
- **Secrets stay out**: tokens are in the Keychain or the private bucket; never print, log or copy
  them.

## The other skills

`prepare-post`, `plan-posts`, `to-briefs`, `copywriter`, `substance`, `reel-critic`, `director`,
`find-meme`, `images`, `voice`, `montage`, `three-model`, `init`, `init-presenter`,
`reader-profile`, `viral`, `studio`, `analytics`, `publisher`, `prompter`, `voice-clone`. Load
the one for the work at hand.

Reviewed: 2026-12-24, claude-opus-5-5.
