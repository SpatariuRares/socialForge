# Insights contract

The Instagram readings of a published post, and the report made from them.
An app that collects Insights writes `insights.json` (Studio, from the
readings of the analytics collector, contracts/analytics); `forge-analytics
report` (packages/analytics) reads it, with the post's Handoff and its
`publication.json`.

| File | Written by | Read by | Schema |
| --- | --- | --- | --- |
| `insights.json`, beside the post | the app that collects Insights (by hand until then) | `forge-analytics report` | [`schema/insights.schema.json`](schema/insights.schema.json) |
| `forge-analytics report --json` output | `forge-analytics report` | ReelForge's `analyze`, people | [`schema/report.schema.json`](schema/report.schema.json) |

## `insights.json`

It keeps its name and its place beside the post:
`<content>/<state>/<post>/insights.json`, or `<content>/<post>/insights.json`
in a stateless folder. ReelForge leaves it out of a render's source
fingerprint by name, so neither may change.

```json
{
  "reel": {
    "id": "17900000001",
    "permalink": "https://www.instagram.com/reel/EXAMPLE1/",
    "published": "2026-11-20T12:30:00+01:00",
    "hook": "How does vesting work? Three facts.",
    "readings": {
      "7": {
        "at": "2026-11-27T11:30:00+00:00",
        "age_days": 7.0,
        "metrics": { "views": 1200, "reach": 950, "saved": 42, "shares": 18, "ig_reels_avg_watch_time": 11400 }
      }
    }
  }
}
```

- The top-level keys are the kinds the post was published as, named as
  the formats of its `publication.json` (`reel`, `carousel`, `image`);
  each is an entry. Studio writes the entries of a recorded post under
  these keys.
- `published`: ISO 8601 with a required offset (`Z` or `+01:00`). The
  report takes the date, weekday and hour on this offset. Required once the
  entry has a reading.
- `readings`: by checkpoint day, positive integers in ASCII digits (`"2"`,
  `"7"`, `"28"`). Empty (`{}`) before the first reading: the entry is
  skipped.
- Each reading has `at` (when it was taken), `age_days` (the media's age
  then) and `metrics`: Instagram metric names and their values. An
  unavailable value is `null` or absent; a real zero is `0`.
  `ig_reels_avg_watch_time` is in milliseconds.
- `hook` (optional): the first line of the caption that went out, used
  only for a post with no Handoff.

The report refuses, with one line naming the file: invalid JSON, a root or
an entry that is not an object, `readings` or a reading or its `metrics`
that is not an object, a day key that is not a positive integer, a `hook`
that is not text, and, for the reading it reports, a `published` that is
missing, not ISO 8601 or without an offset, or a metric it reads that is
not a number or null.

## The report

The 23 columns, their meaning and the TSV form are in the
[analytics README](../../packages/analytics/README.md#report).

## The creative choices

They come from the post's Handoff, `<renders>/<post>/handoff.json`, the
public contract ReelForge writes for external apps (`handoff_version: 1`):
`model`, and `creative.hook`, `creative.outfit`, `creative.slides`. The
report refuses a Handoff version it does not know.

## Examples

- [`examples/valid`](examples/valid): `insights-*.json` the report reads,
  and `report.json`, what `--json` prints for the example page.
- [`examples/invalid`](examples/invalid): `insights-*.json` the report
  refuses.
- [`examples/page`](examples/page): a page with one post in a state folder
  with a Handoff and a reader test, and one in a stateless folder with
  neither.

The analytics tests read these files by relative path.
