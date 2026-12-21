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
| [`status.ts`](status.ts) | reading the collector's status (`readStatus`), its states, the Insights permission (`INSIGHTS_PERMISSION`), removing a token from a URL (`scrubToken`) | the collector, which writes it; Studio, which shows it |
| [`readings.ts`](readings.ts) | the default checkpoints (2, 7, 28 days), their windows (`openCheckpoint`), the age (`ageDays`), the metrics asked per format (`FEED_METRICS`, `REELS_METRICS`, `METRICS`), reading a readings file (`readReadings`) | the collector; Studio when it merges readings (#70) |

| File | Written by | Read by | Schema |
| --- | --- | --- | --- |
| `analytics/follow.json` | Studio | collector | [`schema/follow.schema.json`](schema/follow.schema.json) |
| `analytics/readings/<media id>.json` | collector | Studio | [`schema/readings.schema.json`](schema/readings.schema.json) |
| `analytics/status.json` | collector | Studio | [`schema/status.schema.json`](schema/status.schema.json) |
| `token.json` | publisher | publisher, Studio, collector (read only) | [`../queue/schema/token.schema.json`](../queue/schema/token.schema.json) |

One writer per file: Studio and the collector never write the same key.

## Versions

All three files have `"version": 1`. A reader refuses a version it does not know.
A refused follow list stops the collector for that profile; a refused
readings file is left as it is, never overwritten, and its media is not read.
A refused status file is replaced by the collector at its next change, and
shown by Studio as a problem.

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

## The status file

`analytics/status.json`: `{ "version": 1, "state", "since", "message", "action", "permission", "code", "subcode", "resume_after", "media" }`.

| `state` | When | What the collector does |
| --- | --- | --- |
| `ok` | collecting | written only to clear an earlier stop, once Instagram answers again or a pause ends |
| `permission` | Instagram answers a code 200-299: the token lacks `instagram_business_manage_insights` (`permission` names it) | stops the run at the first refusal; tries again at the next hourly run |
| `token` | `token.json` is missing, unreadable or past `expires_at`, or Instagram answers code 190 (subcode 463 expired, 460 password changed, 458 app removed, 467 or none revoked or invalid) | stops the run; tries again at the next hourly run |
| `rate-limited` | HTTP 429, codes 4, 17, 32, 341, 613 or 80002, or a usage header (`X-App-Usage`, `X-Business-Use-Case-Usage`) at 95% or more of a limit | stops the run and makes no call before `resume_after`: now plus Meta's `estimated_time_to_regain_access`, capped at one hour, or one hour without it |

- A code 10 on one media is not a stop: that media is skipped for the run,
  the others are read, and `media` lists it (`[{ "id", "code", "message" }]`,
  each media skipped by the last run that wrote the file), whatever the
  state. The next run in the window tries it again; once no media is
  skipped, `media` is left out.
- `resume_after` is never more than an hour after the stop, whatever Meta
  estimates, so every open checkpoint is tried at least hourly. A window
  can still close while Instagram keeps refusing for longer than a day
  (Meta can limit an account for hours): that checkpoint stays missing.
- A metric refused for the media's type (code 100, "does not support the
  <metric> metric") is not a stop: the metric stays `null` (above).
- `since` is when the state began. The file is written only when its
  content changes, never while the collection has never stopped.
- `message` says what happened, with Meta's message; `action` what the
  owner must do. Both are free of the token: the collector replaces it,
  and any `access_token=` value of a quoted URL, by `[token]`.
- A stop loses nothing: the readings already stored stay as they are, and
  since each checkpoint is written once, the run after the stop takes only
  the readings still missing whose window is still open. A window that
  closes during a pause stays missing, as any missed checkpoint.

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
| `status-unknown-state.json` | a state the readers do not know |
| `status-without-action.json` | a stop without `action` |
| `status-rate-limited-without-resume.json` | a rate limit without `resume_after` |
| `status-media-without-id.json` | a skipped media without its media `id` |

When you add or change a file here, add its examples and update the tests of
both packages that read it.
