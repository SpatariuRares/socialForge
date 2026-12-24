---
name: publisher
description: "How the publisher works - the Cloudflare cron Worker that publishes Studio's queue on Instagram every 15 minutes, even with the computer off - what each round does, how the duplicate guard, pacing, the publishing limit, reels across rounds and the token show up in reports and in Studio, and how to check or deploy it. Use to diagnose a queued post that did not go out, was postponed, failed or went out twice, to explain when a queued post will publish, before changing pacing or adding a profile, or before any deploy."
---

# Publisher

The publisher (`{{root}}/packages/publisher`) is a Cloudflare Worker with no HTTP route: a cron
runs one **round** every 15 minutes (`*/15 * * * *`, UTC) for each profile. It publishes what
Studio queued and records what happened. Its README is the reference, and
`{{root}}/contracts/queue/README.md` describes every file it shares with Studio.

## The environment

- **Where it fits.** In Studio a date is intent and approval makes a post eligible. Only a queue
  operation (Studio's `/api/schedule`, see the `studio` skill) writes an item to `manifest.json`
  in the profile's private R2 bucket and uploads its files to the public bucket. From then on the
  publisher acts on it, with nothing running on this machine. The publisher never reads the
  project, the calendar or Studio's settings: only the bucket.
- **The files, in the private bucket** (one per Instagram account): `manifest.json` (Studio
  writes it: items with `id`, `kind` `post` or `reel`, `at` with its offset, `caption`, `files`,
  `options`); `published.json` (the publisher writes `{media, permalink}` per item id right after
  each publish); `containers.json` (reel containers created and not yet published); `token.json`
  (the Instagram token, seeded from the Worker secret `INSTAGRAM_ACCESS_TOKEN` when missing,
  refreshed 10 days before expiry, about day 50 of 60); `reports/<at>.json` (one per round that did
  something, kept 30 days by a lifecycle rule). Schemas in `{{root}}/contracts/queue/schema/`.
- **A round**: refresh the token when due (a token problem is a warning, never a stop); read the
  manifest (unreadable, no version or an unknown one: the round stops with `error`; an invalid
  item is skipped with a warning, and Studio lists it in Needs attention); take the **due** items,
  `at` at or before the round's scheduled instant and no outcome in `published.json`, in order of
  `at` (an unreadable `published.json` stops the round before publishing). There is no maximum
  age: an item queued for a time already past goes out at the next round, pacing permitting. Then,
  per item:
  - **duplicate guard**: the profile's recent media are read once; a media of the same type with
    the same caption inside the item's scheduled window means it is already out: recorded under
    `already`, nothing created. If the profile cannot be read, nothing is published that round.
  - **pacing**: inside `quiet-hours`, or closer than the spacing to the newest media (120 minutes
    by default, so one item per round at most): `postponed`. Then the **limit**
    (`content_publishing_limit`): over it, `postponed` with `limit`.
  - **image or carousel**: containers created, up to 6 status reads 5 s apart per phase; still in
    progress: `postponed` with `processing`, fresh containers next round.
  - **reel, across rounds**: the first round creates a container, writes it to `containers.json`
    and postpones with `processing`; later rounds read its status: `FINISHED` publishes;
    `ERROR`, `EXPIRED` or 24 h in progress fails and drops it (a new one next round); `PUBLISHED`
    while the reel is not on the profile fails with `reason: "container-kept"` every round, kept
    so it is never published twice.
  - any other failure (a Graph error, a child in `ERROR`, no token) goes to `failed` with its
    `error`, and the next round retries.
- **Where it shows**: `reports/<at>.json` has `published`, `already`, `postponed` (`{id,
  reason}`), `failed` (`{id, error, reason?}`), and optional `error` and `warnings`. Studio reads
  these back: a queued post's `lastRound`, `published`, the calendar's `attention` and `problems`
  (`GET {{studio-url}}/api/calendar`). That is the place to look first. The Worker's logs (one
  JSON line per round per profile, counts only) are in the Cloudflare dashboard.
- **Configuration**: `{{root}}/packages/publisher/wrangler.jsonc`: the cron, the `QUEUE` binding
  to the private bucket, `PUBLISH_SPACING_MINUTES`, `PUBLISH_QUIET_HOURS` (`HH:MM-HH:MM`),
  `PUBLISH_TIME_ZONE`, and `PROFILES` for several accounts (each with its own bucket binding,
  token secret and optional pacing). Studio warns about the same pacing with the same code
  (`contracts/queue/pacing.ts`) from its own settings (`STUDIO_SCHEDULE_SPACING_MINUTES`,
  `STUDIO_QUIET_HOURS`, `STUDIO_TIMEZONE`); the two sets must agree.
- **Commands**: `{{publisher}} test` and `{{publisher}} typecheck` (simulated bucket and Graph
  API, no network); `{{publisher}} deploy:check`, a dry run (`wrangler deploy --dry-run --outdir
  dist`) that builds the Worker and deploys nothing; `{{publisher}} deploy`, the real deploy.

## Constraints

- **Deploying needs the author's explicit yes.** `{{publisher}} deploy` changes what publishes on
  Instagram from the next round, for every profile. Run `deploy:check` and the tests first, show
  what changed in `wrangler.jsonc` or `src/`, then ask. CI never deploys.
- **No touching the buckets without a yes for that action**: no `wrangler r2 object put` or
  `delete`, no `wrangler secret put`, no edit of `manifest.json`, `published.json`,
  `containers.json` or `token.json`. They are written with checks that guard against publishing
  twice; a hand edit breaks them. Queue changes go through Studio's routes. The two hand actions
  the README describes (removing a `container-kept` entry after checking Instagram, deleting
  `token.json` after a new secret to log in again) are the author's to do or to approve one by one.
- **Even reading the remote bucket or the logs** (`wrangler r2 object get … --remote`,
  `wrangler tail`) uses the author's Cloudflare login on live services: ask first, and prefer what
  Studio already shows.
- **Never read, print or copy the token**: not `token.json`, not the secret. Reports and logs never
  carry it; keep it that way. The repository is public.
- **A changed pacing var or `PROFILES` is a deploy**: edit `wrangler.jsonc` only when asked, and
  keep Studio's settings in step.

## What usually works

For "why didn't it go out", read Studio's calendar entry for the post: `state`, `lastRound`, then
`attention`, then `problems`. `postponed` is normal and says why (`spacing` after a recent post,
`quiet-hours`, `limit`, `processing` for a reel that Meta is still processing, which takes several
rounds). `failed` with an error is retried every round, so the question is whether the cause is
transient (Graph error) or will repeat (no token, a file Instagram cannot download from:
`unreachableMedia`, unschedule and queue again). `container-kept` needs a person to look at
Instagram. An item absent from `lastRound` and not published may not be due yet (its `at` vs now,
in UTC), may have been skipped as invalid (Needs attention), or the round stopped on an `error`.
For "did it post twice", look at the ids: a post queued again gets a new id (`-2`, `-3`) and is a
new publication by design; the duplicate guard only matches a media of the same type and caption
published at or after the item's own `at`. For "when will it publish", it is the first round at
or after `at` that passes pacing and the limit, not `at` itself.

Reviewed: 2026-12-24, claude-opus-5-5.
