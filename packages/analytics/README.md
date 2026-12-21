# Analytics

Reads the `insights.json` of published posts and reports their numbers
beside their creative choices. It takes over `reelforge report`: same 23
columns, same meaning, with a versioned JSON output.

The contract it reads, and the shape of its JSON output, live in
[`contracts/insights`](../../contracts/insights/README.md).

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

## Develop

```sh
npm --prefix packages/analytics test
npm --prefix packages/analytics run typecheck
```

The tests run the command line on pages made in a temporary folder, and
read the examples of `contracts/insights`.
