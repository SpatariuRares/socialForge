---
name: studio
description: "How to work with Studio, the local web app of the editorial calendar, approval, the publishing queue and Analytics - its read API (calendar, post media, analytics, profiles), what each calendar field means, which write routes are live, and what the publisher Worker does after a post is queued. Use to answer what is planned, ready, queued, failed or published, to find a post's media, or before any scheduling, unscheduling, recording or cleanup of the queue."
---

# Studio

Studio (`{{root}}/packages/studio`) is the author's desk: an editorial calendar of one project per
profile, the approval and planning of posts, the publishing queue, and the readings of published
posts. It runs on this machine only. Its README is the reference for every field and route; this
page says how to read it and where the edges are.

## The environment

- **Start**: `{{studio}}`, which builds the web app when needed and answers at `{{studio-url}}`.
  Check first whether one already runs (`curl -s {{studio-url}}/api/profiles`); one Studio per
  project. Profiles are kept in the app data folder (`profiles.json`, macOS
  `~/Library/Application Support/Social Forge Studio`), or come from `STUDIO_*` variables, which
  then override them. R2 keys live in the system credential store, never in that file.
- **Profiles**: `GET /api/profiles` lists `{id, label, problem?}`. Every profile has its routes
  under `/api/p/<id>/` (`/api/p/<id>/calendar`); with a single profile they also answer without
  the prefix. Nothing crosses profiles.
- **Voice** at `/voice` stores a reference per profile. Use the channel ID as
  `studioProfile` with `voice_clone_status` and `voice_clone_speak`. The
  `voice-clone` skill covers preparation and the separate CLI profiles.
- **The read API** (curl from this machine; a page from elsewhere is refused):
  - `GET /api/calendar`: the whole picture, described below.
  - `GET /api/post-media?cf=<folder>&format=reel|carousel|image` (repeat `cf` for each `alsoIn`
    folder): every slide or the reel with its `coverMs`, the caption with its counts and limits,
    and `renderedAt`, the time of the newest rendered file, to tell whether the render is current.
    The files themselves are at `GET /api/media?cf=…&file=post-3.jpg`.
  - `GET /api/preview?id=<calendar id>`, the preview image; `GET /api/export?cf=…&format=…`, the
    plan B export (a ZIP of the slides in order, or the reel or image) for publishing by hand.
  - `GET /api/analytics`: the readings of the posts (see the `analytics` skill).
  - `GET /api/credentials` (the status of the R2 keys, no secret), `GET /api/setup`,
    `GET /api/ideas`, `GET /api/ideas/paths`, and `GET /api/schedule/slots?post=<id>&from=YYYY-MM-DD`
    (free slots of the next 7 days, with scheduling on).
- **Loading the calendar is not inert.** Every `GET /api/calendar` (and `GET /api/ideas`, which
  loads it first) is what the open page does every five minutes, and it carries the sync steps:
  it resolves recorded publications to their Instagram media and writes the missing fields of
  their `insights.json`, merges the collector's readings into them, writes `analytics/follow.json`
  in R2 when the followed list changed, and moves Idea Lake notes whose linked post was queued or
  published. All of those are additive and idempotent, so reading the calendar is fine; knowing it
  avoids surprise at a changed file.

## Reading the calendar

`posts` holds one entry per post and format. The fields that carry the meaning:

- `id` is `<cf>#<format>`, or `queue#<item id>` for a queue item; `cf` is the post folder
  relative to its source (`approved/<post>`, `programmati/2026-12-23-<post>`), never a path. Only
  `shared/postIdentity.ts` builds them; reuse them as given.
- `state` is the release state: `planned` (a dated folder), `queued` (in the queue), `published`.
  `readiness` is the content's axis, the state folder of its content post: `draft`, `approved`,
  `published`. The author-facing states combine them (Draft, Ready, Queued, Published, Published
  elsewhere, Failed: `shared/postStates.ts`). Ready means approved and on its day, not in the
  queue: nothing goes out.
- `date` and `dateSource`: the first available of `publication` (publication.json), `instagram`
  (an off-plan media's own time), `queue` (the item's `at`, which also gives `time`), `folder` (the
  `YYYY-MM-DD-` prefix). The entries that lost are in `alsoIn`. `handoff.json` is never a date.
- `offPlan: true` with `cf` `instagram/<media id>`: a media found only on Instagram, matching no
  known post; its title is its caption's first line. `publishedElsewhere: true`: a dated post that
  went out outside Studio, matched to its media by day, format and the caption's first line.
  `published` holds the media id and permalink when a source links them.
- `lastRound`: what the latest publisher round did with a queued item it did not publish:
  `postponed` with `limit`, `processing`, `spacing` or `quiet-hours`, or `failed` with its error
  (`container-kept`: a reel container already PUBLISHED, kept so it is never published twice; check
  Instagram, then the entry is removed by hand).
- Flags: `unrendered` (nothing rendered: render it with the engine), `overSlideLimit` (more than 10
  slides: publish by hand from the export), `unreachableMedia` (files at an address Instagram
  cannot download from: unschedule and queue again), `overdue`, `draftSoon`.
- `offers`: what the post allows now, decided on the server: `approve`, `returnToDraft`, `move`
  (`by: plan|queue`), `unplan`, `publish` (`onItsDay`), `unschedule`, `markPublished`
  (`by: queue|detected|manual`), `export`. Each is `{ok: true}` or `{ok: false, reason}`, and the
  write routes refuse with that same reason. Read the reason to the author instead of guessing why.
- Beside `posts`: `problems` (what a source could not read, by source and path: the queue, the
  Instagram source, a readings file, the collector's stop), `attention` (Needs attention: skipped
  queue entries, failed and postponed rounds, overdue, draft soon, broken links, published twins,
  no theme, over 10 slides, not rendered, idea stages, media not found), `signals` (empty days
  against the posts-per-day target, reels per week against the quota, same-theme pairs),
  `candidates` and `candidatePool` (undated posts that could fill empty days), `scheduling`
  (present when a queue is connected; its `problem` says why nothing can be queued now),
  `slotTimes`, `timeZone`, `recording`, `planning`.

## The writes

Every write is a local `POST` with `content-type: application/json`, and the README's
"The scheduling API" lists each body and answer.

- **Live: they reach the queue, Instagram or R2.** `/api/schedule` and `/api/schedule/batch`
  (queue a post: on R2 the publisher posts it at its time, with the computer off), `/api/schedule/move`,
  `/api/unschedule`, `/api/cleanup` (removes published items and their files from the bucket),
  `/api/publication/record` and `/api/publication/post/record` (write `publication.json` and move
  the post to `published` in the project), `/api/credentials` and `/api/credentials/remove` (the R2
  keys), `/api/setup/*` (profiles, folders, buckets).
- **Local editorial changes**: `/api/plan` (a date, off the calendar with `date: null`, or the
  readiness `draft`/`approved`; it moves folders of the project), and the Idea Lake routes
  (`POST /api/ideas`, `/api/ideas/stage`, `PUT /api/ideas/links`, `/api/ideas/note`), which write
  the author's vault.
- **Previews that write nothing**: `/api/schedule/check`, `/api/schedule/batch/preview` (it returns
  a `revision` the batch must send back), `/api/publication/preview`,
  `/api/publication/post/preview`, `/api/cleanup/preview`. Show their problems and warnings before
  any write.

## After a post is queued

The queue is `manifest.json` with the media files, in the private and public R2 buckets when the
profile's queue is connected (else a local folder, which nothing publishes from). The publisher
(`{{root}}/packages/publisher`, a Cloudflare cron Worker, one round every 15 minutes) takes the due
items, skips any already on the profile (duplicate guard on recent media and caption), postpones
for quiet hours, spacing (120 minutes by default, so one item per round at most) or the publishing
limit, publishes images and carousels within a round when Meta has processed their containers
(else postponed with `processing`), and reels over several rounds (the container Meta processes is
tracked in `containers.json`, which is why such an item cannot be unscheduled). The outcome goes to
`published.json`, and a report under `reports/`. A failure is retried at the next round. Studio reads those back as
`lastRound`, `published` and the attention items. Once published, recording the publication and
cleaning up the queue are the author's next two actions.

## Constraints

- **No write route without the author's explicit yes for that action**, and above all no schedule,
  move, unschedule, cleanup, record or credentials change: they act on a live queue, on Instagram,
  or on the project's state. A yes to one post is not a yes to the batch. Run the matching
  preview, show it, then ask.
- **A date is intent; approval makes a post eligible; only an explicit queue operation schedules
  it.** Moving a post to a day or approving it never queues it, and is not a reason to.
- **Never read, print or copy secrets**: the R2 keys in the credential store, `token.json` in the
  private bucket. Studio's answers never carry them; keep it that way.
- **Do not write the queue's files by hand** (`manifest.json`, `published.json`,
  `containers.json`, the follow list): Studio and the publisher write them with conditional writes
  and checks; a hand edit breaks the guard against publishing twice.
- **Do not start a second Studio on the same project**, and do not stop one the author started.

## What usually works

Answer "what is going out this week" from `posts` filtered by date, with the state and
`offers.publish.reason` for anything Ready that is not queued. For "why did this fail", read
`lastRound`, then `attention`, then `problems`, in that order. When a render looks stale, compare
`renderedAt` in post-media with the time of the last edit before suggesting a new render.

Reviewed: 2026-12-24, claude-opus-5-5.
