# Analytics

Reads the `insights.json` of published posts and reports their numbers
beside their creative choices. It takes over `reelforge report`: same 23
columns, same meaning, with a versioned JSON output.

The contract it reads, and the shape of its JSON output, live in
[`contracts/insights`](../../contracts/insights/README.md).

It also holds the [collector](#collector), a Cloudflare Worker that reads
the Insights of published carousels and reels at 2, 7 and 28 days, even when no
computer is on.

## Install

You need Node.js 22.12 or later. From the repository root:

```sh
npm --prefix packages/analytics ci          # installs and builds dist/
npm install -g ./packages/analytics          # puts forge-analytics on the PATH
forge-analytics --help
```

`npm install -g` links the folder: after a `git pull`, run
`npm --prefix packages/analytics run build` again to update the command.
Without a global install, run `node packages/analytics/dist/bin.js` in its
place.

## Report

```sh
forge-analytics report [checkpoint] [--json] --content=<folder> [--renders=<folder>] [--states=<drafts,approved,published>]
```

| Argument | Meaning |
| --- | --- |
| `checkpoint` | A positive integer day (`2`, `7`, `28`): report that reading of each entry, and skip entries without it. Without one, each entry reports its highest recorded day. |
| `--json` | Print JSON instead of the TSV table. |
| `--content` | The page's content folder (required). Posts are found in its stateless folders (`<content>/<post>/insights.json`) and in its state folders (`<content>/<state>/<post>/insights.json`). |
| `--renders` | The renders folder: the creative choices of a post come from `<renders>/<post>/handoff.json`, its Handoff. |
| `--states` | The state folder names, comma-separated, when the page renames them. Default `drafts,approved,published`. |

Each row is one post and kind (the key of the entry in `insights.json`),
newest first by the moment of `published`, ties by post, then kind.

- `published`, `weekday` and `hour` are on the entry's own offset.
- `model`, `hook`, `outfit` and `slides` (joined with `-`) come from the
  post's Handoff. A post with no Handoff is still reported, with the
  entry's `hook` without its emoji, empty `model`, `outfit` and `slides`,
  and a one-line warning on stderr.
- `saved_pct` and `shares_pct` are on reach (empty with no reach),
  `avg_watch_s` is `ig_reels_avg_watch_time` in seconds (it is in
  milliseconds), all three with one decimal; `interactions` is
  `total_interactions` and `skip_pct` is `reels_skip_rate`.
- `reader_score` and `reader_below` come from `reader_test.score` and
  `reader_test.below_threshold` of the post's `publication.json`; empty
  without one.

A malformed `insights.json` or Handoff, or an invalid checkpoint, stops
with a one-line error on stderr naming the file or the argument, exit
code 1, and nothing on stdout. An entry with no readings yet is skipped.
A wrong command line prints the usage, exit code 2.

### TSV

A header line with the 23 columns, then one line per row. An empty cell
is a value that is missing; `reader_below` is `yes` or `no`; the rates
always have one decimal.

```
post	kind	model	published	weekday	hour	reading	hook	outfit	slides	views	reach	saved	shares	interactions	saved_pct	shares_pct	avg_watch_s	skip_pct	follows	profile_visits	reader_score	reader_below
2026-11-20-example-reel	reel	explainer	2026-11-20	Fri	12:30	7	How does vesting work? Three facts.	base	cover-point-point-closing	1200	950	42	18	145	4.4	1.9	11.4	38.2	9	24	8	no
```

### JSON

```json
{
  "schema_version": 1,
  "checkpoint": 7,
  "rows": [
    {
      "post": "2026-11-20-example-reel",
      "kind": "reel",
      "model": "explainer",
      "published": "2026-11-20",
      "weekday": "Fri",
      "hour": "12:30",
      "reading": 7,
      "hook": "How does vesting work? Three facts.",
      "outfit": "base",
      "slides": "cover-point-point-closing",
      "views": 1200,
      "reach": 950,
      "saved": 42,
      "shares": 18,
      "interactions": 145,
      "saved_pct": 4.4,
      "shares_pct": 1.9,
      "avg_watch_s": 11.4,
      "skip_pct": 38.2,
      "follows": 9,
      "profile_visits": 24,
      "reader_score": 8,
      "reader_below": false
    }
  ]
}
```

A missing value is `null`. `checkpoint` is `null` when none was given.
The rows are in [`schema/report.schema.json`](../../contracts/insights/schema/report.schema.json);
a reader refuses a `schema_version` it does not know.

### From ReelForge's `analyze`

`reelforge report [checkpoint] --json` becomes
`forge-analytics report [checkpoint] --json --content=<content> --renders=<renders>`,
with `--states=` when the page renames its states. The rows are the same
objects, now under `rows`.

## Collector

A cron Worker (`worker/`, config `wrangler.jsonc`), run every hour. For each
profile it reads, in the profile's private bucket (the publisher's):

- `analytics/follow.json`, the posts to follow, which Studio writes from the
  resolved `insights.json` entries when it loads the calendar with a
  connected queue, with the project's reading schedule (`2-7-28` by
  default, or `1-3-7`, chosen in Studio's Settings);
- `token.json`, the publisher's Instagram token, read only: the collector
  never seeds, refreshes or writes it, and never logs it. Grant
  `instagram_business_manage_insights` when you log in (publisher README);
- and writes `analytics/readings/<media id>.json`, one reading per
  checkpoint of the schedule (2, 7 and 28 days, or 1, 3 and 7 days, after
  the actual publication time), taken only inside that checkpoint's
  day-wide window and written once. Day 7, in both schedules, is one
  reading; a switch of schedule keeps the readings already taken;
- and `analytics/status.json` when Instagram stops the collection: a
  missing permission, an expired or revoked token, or a rate limit. Studio
  shows it, with what to do. A refused permission (codes 200-299) or token
  stops the run and is tried again every hour; a rate limit pauses the
  collection until the time Meta gives, one hour at most, then the next run
  takes the readings still missing. A long limit can still outlast a
  checkpoint's window, which then stays missing. A code 10 on one media
  skips only that media for the run, listed with its id under `media`, and
  the others are read. Readings already stored are never touched.

The files and the reading rules: [`contracts/analytics`](../../contracts/analytics/README.md).
Carousels and reels are read alike, each with its own metric list; a post
published as both has one entry, and one readings file, per format.

### Set up and deploy

Once, after the publisher is deployed:

1. In `wrangler.jsonc`, set `bucket_name` to the publisher's private bucket,
   under the same binding name (`QUEUE`). For several profiles, copy the
   publisher's `PROFILES` list into `vars` (only `id` and `queue` are read)
   and its `r2_buckets` entries. No secret is needed.
2. Deploy by hand: `npm --prefix packages/analytics run deploy` (CI only runs
   `deploy:check`, a dry run).

Each run logs one JSON line per profile with counts (`followed`, `read`,
`already`, `empty`, `failed`) and, on trouble, `problems`, never the token
nor a URL with it. A run stopped by Instagram adds `stopped` (the state of
`analytics/status.json`); a run skipped during a rate-limit pause adds
`paused` (the moment it resumes).

## Develop

```sh
npm --prefix packages/analytics test
npm --prefix packages/analytics run typecheck
```

The tests run the command line on pages made in a temporary folder, and
read the examples of `contracts/insights`. The collector's tests
(`worker/test`) run its cron handler with a bucket in memory and a
simulated Insights API, never the network, and read the examples of
`contracts/analytics`. `typecheck` checks the report (Node types,
`tsconfig.json`) and the Worker (Cloudflare types, `worker/tsconfig.json`).

```sh
npm --prefix packages/analytics run deploy:check   # wrangler dry run of the collector
```
