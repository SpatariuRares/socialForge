# Analytics contract

The files Studio and the collector Worker (`packages/analytics/worker`)
share to read the Instagram Insights of published posts. Studio writes the
follow list; the collector reads it, reads the publisher's `token.json`
(read only, never written) and writes one readings file per followed media.
All of them live in the profile's private bucket, the publisher's, under
`analytics/` (never under `reports/`, which has a 30-day lifecycle rule).

This folder belongs to neither package. Each package imports its rules by
relative source path; neither `package.json` names the other.

## The rules, as code

| File | Rules | Used by |
| --- | --- | --- |
| [`follow.ts`](follow.ts) | reading the follow list (`readFollow`, which refuses with a `reason` and skips a bad entry), an entry's rules (`followProblem`), its stable text (`followText`), the reading schedules (`READING_SCHEDULES`, `DEFAULT_SCHEDULE`) | the collector; Studio, which writes it |
| [`readings.ts`](readings.ts) | the default checkpoints (2, 7, 28 days), their windows (`openCheckpoint`), the age (`ageDays`), the metrics asked per format (`FEED_METRICS`, `REELS_METRICS`, `METRICS`), reading a readings file (`readReadings`) | the collector; Studio when it merges readings (#70) |

| File | Written by | Read by | Schema |
| --- | --- | --- | --- |
| `analytics/follow.json` | Studio | collector | [`schema/follow.schema.json`](schema/follow.schema.json) |
| `analytics/readings/<media id>.json` | collector | Studio | [`schema/readings.schema.json`](schema/readings.schema.json) |
| `token.json` | publisher | publisher, Studio, collector (read only) | [`../queue/schema/token.schema.json`](../queue/schema/token.schema.json) |

One writer per file: Studio and the collector never write the same key.

## Versions

Both files have `"version": 1`. A reader refuses a version it does not know.
A refused follow list stops the collector for that profile; a refused
readings file is left as it is, never overwritten, and its media is not read.

## The files

- **`analytics/follow.json`**: `{ "version": 1, "schedule"?, "posts": [{ "post", "format", "id", "published" }] }`.
  `schedule` is the project's reading schedule, chosen in Studio's
  Settings: `"2-7-28"` (2, 7 and 28 days) or `"1-3-7"` (24 hours, 72 hours
  and 7 days). It is optional and additive: a list without it, as every
  list written before schedules, means `"2-7-28"`, and Studio leaves the
  default out so such a list keeps its bytes. A reader refuses a schedule
  it does not know.
  `post` is the post folder relative to the content folder, `format` the
  insights.json kind (`carousel` or `reel`), `id` the Instagram media id
  (digits only; for a carousel the album, never a child) and `published`
  the media's actual publication time, ISO 8601 with its offset. Studio
  writes it from every `carousel` and `reel` entry of the posts'
  `insights.json` that holds an `id` and a `published`, sorted by post then
  format, and only when it changes, with a conditional write (`If-Match`, or
  `If-None-Match: *` for the first one). An invalid entry is skipped.
- **`analytics/readings/<media id>.json`**: `{ "version": 1, "id", "format", "published", "readings" }`.
  `readings` is keyed by checkpoint day (`"2"`, `"7"`, `"28"`, or `"1"`,
  `"3"`, `"7"`), each
  `{ "at", "age_days", "metrics" }`: the same reading shape as
  `insights.json` (`../insights/README.md`), so it can be copied there as is.

## The readings

- Instagram gives lifetime totals only, never the value at an earlier day.
  So the reading of day N is taken only inside its window, from N to N + 1
  days after `published`; a run outside every window reads nothing. A
  checkpoint whose window passed without a reading stays missing.
- Each checkpoint is written once. A later run in the same window finds it
  and neither calls Instagram nor writes.
- The checkpoints are those of the follow list's schedule. A day both
  schedules share (day 7) is one key of the readings file: it is read and
  stored once, whichever schedule was in force. Switching schedule keeps
  every reading already stored and takes the new schedule's checkpoints
  from then on; a checkpoint whose window passed before the switch stays
  missing.
- `metrics` holds every metric asked: the lifetime value, `null` when
  Instagram had none (it leaves an unavailable metric out of its answer),
  `0` for a real zero. A metric Instagram refuses for the media's type is
  dropped from the request and stays `null`. While Instagram has no value
  at all yet (its data can be up to 48 hours late), nothing is stored and a
  later run in the window tries again.
- Readings are stored one by one: a run stopped by a failure keeps what it
  already stored.

Carousel metrics (media product type FEED): `views`, `reach`, `saved`,
`shares`, `likes`, `comments`, `total_interactions`, `follows`,
`profile_visits`.

Reel metrics (media product type REELS): `views`, `reach`, `saved`,
`shares`, `likes`, `comments`, `total_interactions`,
`ig_reels_avg_watch_time`, `ig_reels_video_view_total_time`,
`reels_skip_rate`. Each format gets its own list, since a metric Instagram
refuses for the media's type fails the whole call.

Values are kept as Instagram gives them. Meta states no unit for
`ig_reels_avg_watch_time` and `ig_reels_video_view_total_time`, nor whether
`reels_skip_rate` is 0-100 or 0-1. Assumed: milliseconds (the report's
`avg_watch_s` divides by 1000) and 0-100 (the report's `skip_pct` as is),
to confirm with one real reel. Since the raw value is stored, a different
unit changes only the report's conversion, not the readings.

## Examples

`examples/valid/` holds files every reader must accept (`follow-schedule.json`
names the `1-3-7` schedule), `examples/invalid/`
files the readers refuse. All data is invented.

| Invalid example | Why it is refused |
| --- | --- |
| `follow-unknown-version.json` | version 2 |
| `follow-posts-not-a-list.json` | `posts` is not a list |
| `follow-unknown-schedule.json` | a schedule that is neither `2-7-28` nor `1-3-7` |
| `follow-invalid-posts.json` | entries with a format that is neither carousel nor reel, an id that is not a media id, a time without offset, no post, an entry that is not an object; each is skipped and the one valid entry kept |
| `readings-unknown-version.json` | version 2 |
| `readings-metric-not-a-number.json` | a metric value that is a string |
| `readings-without-at.json` | a reading without `at` |
| `readings-day-zero.json` | a checkpoint day that is not positive |

When you add or change a file here, add its examples and update the tests of
both packages that read it.
