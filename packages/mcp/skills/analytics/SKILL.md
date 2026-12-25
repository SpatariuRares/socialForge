---
name: analytics
description: "Read how the page's published posts did - the Instagram readings in insights.json, forge-analytics report, Studio's Analytics area and GET /api/analytics, the collector Worker that takes the readings at fixed days - and put the numbers beside the creative choices (model, hook, slides). Use when asked how a post or a kind of post performed, what to repeat, why a reading is missing, or to feed lessons. Not other accounts' reels (viral)."
---

# Analytics

The page's own numbers are the best evidence it has, and the easiest to over-read. This skill is
about reading them honestly: the same checkpoint for every post compared, the creative choice
beside each number, and "not enough data" when that is the answer.

## The environment

- **`insights.json`**, beside each published post (`<content>/<state>/<post>/insights.json`):
  one entry per format it went out as (`reel`, `carousel`, `image`), each with the media `id`,
  `permalink`, `published` (with its offset), `hook`, and `readings` by checkpoint day
  (`"2"`, `"7"`, `"28"`), each `{at, age_days, metrics}`. Metrics are Instagram's names; `null`
  or absent is unavailable, `0` is a real zero. The format is `{{root}}/contracts/insights/README.md`.
- **`{{forge-analytics}} report [checkpoint] [--json] --content=<content> --renders=<renders>
  [--states=…]`**: one row per post and format, newest first, 23 columns: post, kind, model,
  published, weekday, hour, reading, hook, outfit, slides, views, reach, saved, shares,
  interactions, `saved_pct` and `shares_pct` (on reach), `avg_watch_s`, `skip_pct`, follows,
  profile_visits, `reader_score`, `reader_below`. With a checkpoint it reports that reading and
  skips posts without it; without one, each post's highest day, so rows are not comparable. The
  folders come from `{{reelforge}} info --json` (`folders.content`, `folders.renders`). `model`,
  `hook`, `outfit` and `slides` come from `<renders>/<post>/handoff.json`; without a Handoff the row
  still comes, with empty creative columns and a warning. The reader-test columns come from
  `publication.json`. The analytics README has the exact meaning of each column.
- **Studio** (`studio` skill): the Analytics area at `{{studio-url}}/analytics`, and
  `GET {{studio-url}}/api/analytics` (`/api/p/<profile>/analytics` with several profiles):
  `{configured, reason?, posts, problems}`, each post with `path`, `format`, `permalink`,
  `published`, `hook`, `days` (the checkpoints read so far), `day` and `metrics` of the latest one,
  and `readings`, the metrics of every day read. It also lists **off-plan posts** (published on Instagram outside Studio, `path`
  `instagram/<media id>`), whose readings live only in the collector's files in R2: the report does
  not see them. Off-plan rows load Studio's calendar, which runs its sync steps.
- **The weekly report**: Studio's Analytics area, tab Weekly report, and `studio_analytics_week`
  (`GET {{studio-url}}/api/analytics/week?week=YYYY-MM-DD`, the last full week without one). Each
  post of one week (Monday to Sunday, profile time zone) beside the median of the earlier posts of
  its format read on the same day, each metric with `count` (how many earlier posts had it; under
  3, no median), and `brief`, the week written for an AI model, with the same report as JSON. It is
  the comparison this skill asks for, already at the same checkpoint: start a weekly review from it.
- **The collector** (`{{root}}/packages/analytics/worker`, a Cloudflare cron Worker, hourly), with
  the files in the profile's private bucket under `analytics/` (`{{root}}/contracts/analytics/README.md`):
  - `follow.json`, written by Studio on calendar loads from the `insights.json` entries that name a
    media of the account, and from off-plan media; it carries the reading schedule, `2-7-28`
    (default) or `1-3-7` (24 h, 72 h, 7 days), chosen in Studio's Settings.
  - `readings/<media id>.json`: each checkpoint read **only inside its window**, from day N to
    N + 1 after the actual publication time, and written once. Instagram gives only lifetime
    totals, so a window that passed without a reading is lost for good. Data can lag up to 48 hours
    inside the window; the collector retries hourly. Studio merges these into `insights.json` on
    the next calendar load, never replacing a day already there.
  - `status.json` when Instagram stops the collection: `permission` (the token lacks
    `instagram_business_manage_insights`), `token` (missing, expired, revoked), `rate-limited`
    (paused until `resume_after`, at most an hour); `media` lists media skipped one by one
    (code 10). Studio shows it as a calendar problem with what to do.
- Metrics per format: carousels `views`, `reach`, `saved`, `shares`, `likes`, `comments`,
  `total_interactions`, `follows`, `profile_visits`; reels add `ig_reels_avg_watch_time`,
  `ig_reels_video_view_total_time`, `reels_skip_rate`, and have no `follows` or `profile_visits`.
  The units of the watch times (assumed ms) and the skip rate (assumed 0-100) are not confirmed by
  Meta.

## Constraints

- **Never fabricate a reading.** A missing checkpoint stays missing: do not interpolate it, do not
  write one by hand into `insights.json` unless the author gives the numbers and says so, and say
  which readings are missing and why (window passed, collector stopped, not yet due).
- **Compare posts only at the same checkpoint** (`report 7`, never highest-day rows side by side):
  a 28-day reading against a 2-day one says nothing. Compare a reel with a reel and a carousel with
  a carousel; their metrics are not the same list.
- **Small numbers are noise; say so.** A handful of posts, or differences of a few saves, are not a
  finding. State the sample (posts, checkpoint) with every claim, and call a pattern a hypothesis
  until several posts in more than one week show it.
- **Deploying the collector or the publisher, and any edit of R2** (`follow.json`, readings,
  status, `token.json`) need the author's explicit yes. Studio and the collector are the only
  writers of those files; a hand edit breaks their conditional writes.
- **Secrets stay out**: `token.json` is read by the Workers and Studio only; never print it.

## What usually works

Read the creative choices beside the numbers: `model`, `hook`, `outfit` and `slides` from the
Handoff, and the reader-test score, so a finding is "reels with a question hook kept more saves at
day 7", not "post X did well". Use the page type's main metric (`page.preset.metric` of
`{{reelforge}} info --json`) as the first column of the story, with reach as its denominator. When
a finding holds, propose a line for the `lessons` knowledge file with its sample and checkpoint;
the author decides whether it goes in. When a post has no row, look in this order: no
`insights.json` (not recorded, or media not found in Studio's Needs attention), no reading yet (not
due), `status.json` (stopped), a window passed (lost).

Reviewed: 2026-12-24, claude-opus-5-5.
