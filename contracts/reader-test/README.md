# Reader test contract

What `@social-forge/forge` (packages/forge (src/reader, src/carousel)) takes over from ReelForge: the reader
test of a carousel (`reader_test.py`), the command `reelforge variants check|record|rank|pick|unpick`
with all its options (the `_variants` part of `cli.py`), the part of `series.py` the pick calls
(`of`, `kept`), and the reading of choice.json that `check`, `render` and `record` do
(`reader_test.guard`, `publication.reader_summary`). The settings (`reader_settings.py`) were
ported with packages/forge/src/project and are reused from there (`readerSettings`); the composition of a
variant goes through packages/forge/src/models (`modelOf(copy, scope).compose(cf, saved, copy, scope)`).

| What | Written by | Read by |
| --- | --- | --- |
| `reelforge.toml` `[reader_test]`, `<renders>/<post>/brief.md` `+++` `[reader_test]` | people, the skills | `settingsOf()`, through packages/forge/src/project |
| `readers/<profile>.md` (the `file` of a profile) | people (the `reader-profile` skill) | the request of each reader, the key of a reading |
| `<renders>/<post>/variants/NN/copy.json` | the agents of `prepare-post` | `variants check` |
| `variants/NN/reader.json`, `variants/NN/<profile>.md` | `variants check` | the `ideal-reader` agent (the `.md` is its whole prompt) |
| `variants/readings/NN.<profile>.<key>.json`, `.r2.json` …, `.o1.json` … | `variants record`, from the agent's answer | `variants rank`, `pick` |
| `variants/ranking.json`, `variants/finalists.zip` | `variants rank` (and `pick`, which ranks first) | people |
| `content/<state>/<post>/copy.json`, `variants/replaced/NN.json` | `variants pick` | the engine, people |
| `variants/choice.json`, `variants/choices/NN.json` | `variants pick`, `variants unpick` | `guard()` (check, render), `readerSummary()` (record), `chosen()` |
| `golden/cases.json` | ReelForge, through [`golden/generate.py`](golden/generate.py) | the tests of packages/forge (test/reader, test/carousel) |

Every file keeps ReelForge's bytes: the `NN/` layout (two digits or more, `01` … `100`), the
JSON of reader.json, the readings, ranking.json and choice.json (`json.dumps(…, ensure_ascii=False,
indent=2)` and a newline, Python's int and float apart: a score is `9`, `8.5`, never `9.0`), the
requests (`PROMPTS` in Italian and English, byte for byte), the key of a reading and the
revision of a text (the first 16 hex digits of SHA-256 of `json.dumps(…, sort_keys=True,
separators=(",", ":"), ensure_ascii=False)`), finalists.zip (see below), the `reader_test` block
of publication.json and the message of the guard, with the unified diff of difflib. The
TypeScript API is camelCase; the keys on disk do not change.

## The oracle

The port starts from **ReelForge v0.16.0**, commit `f401edd7ec683fe5dccbf6293189e9b74d51866e`
(Python 3.14). To write the golden cases again, from a ReelForge checkout at that commit:

```sh
uv run python <socialForge>/contracts/reader-test/golden/generate.py
```

It stops unless the ReelForge it imports is 0.16.0. Each case is a project in a temporary
folder (a plain brand pack, the profiles `dev` and `junior` of ReelForge's tests, the post `post`
among the drafts) and a list of steps run on it in order, each in a fresh Python process: a
command step runs `reelforge <argv>` (stdin for `record … -`) and keeps stdout, stderr, the exit
code, the files written or changed and the files removed; a call step runs `reader_test.guard` or
`publication.reader_summary` and keeps what it returned or the error. The readers' answers are
fake and fixed in generate.py: no model, provider or network is called. It is deterministic: two
runs write the same file.

| Group | Cases |
| --- | --- |
| `check` | without `[reader_test]`, without the post folder, without variants; ten variants; every way a variant is not read (copy.json missing, not JSON, not an object, a blank series, a compose stop of one line and of several, a TypeError of the model, no slides, an exact duplicate), folders that are not variants (`1`, `abc`), `100`; reader.json and the requests removed when a variant breaks; the visible text and `hidden`; a news recap; two profiles; Italian with several readings; the language of the brief; the brief picking the second profile; every settings error of the brief and of reelforge.toml; the warning of brand.toml (`[style] sfx` without `[style.sfx_roles]`) on stderr |
| `record` | from a file and from stdin, fenced with and without `json`; every way an answer does not hold; whole floats; an unknown profile or variant, a variant that cannot be read, a profile the brief leaves out; one reading more than asked; opinions; several readings; two profiles; after the variant or the profile changed |
| `rank` | incomplete, without a usable variant, finalists and finalists.zip (text and `--json`), no finalist (exit 1, the recurring problems), ties, two profiles by the lowest share, with and without finalists, several readings and opinions, each aggregate, `compare = "mean"`, Italian with Unicode |
| `pick` | a finalist (`la 04`), below the threshold with and without a reason, a finalist with `--below`, the history of the choices, `--prune`, every wrong option, a variant that cannot be read, an approved and a published post, a post without copy.json, the same text twice, every way the series goes, a draft that is not JSON, `--by` with Unicode; each followed by the guard and the summary where it matters |
| `unpick` | nothing to undo, the choice undone after the text changed, again, an old choice, a choice without `variant` |
| `usage` | every wrong command line of `variants` (ReelForge: its usage line, exit 1) |
| `folders` | `--example` (and `--esempio`), `--content=` and `--out=` relative, the command from a subfolder |
| `library` | `guard` and `reader_summary` on choice.json written by hand: none, full, old, a hand decision, broken (not JSON, not an object, a decision that is not an object), an image changed, the hook, a slide added, a revision that does not hold, a diff over 40 slides |

`<ROOT>` is the root of a case. [`golden.ts`](golden.ts) has the types and
[`schema/golden.schema.json`](schema/golden.schema.json) the schema. The tests replay every step
and compare stdout, stderr, the exit code and every byte written: no tolerance. Python's 7 and 7.0
stay apart because the outputs are kept as text, never parsed as JSON.

### Time

`variants pick` writes `decision.at` and `variants unpick` writes `undone`, both
`datetime.now(UTC).isoformat(timespec="seconds")`. generate.py starts every process from a
bootstrap that replaces `reader_test._now` with a function returning `now` of cases.json
(`2026-12-22T10:00:00+00:00`). The port takes the clock from `Run.now` (the library) and
`Place.now` (the command line), `() => new Date()` unless given; the tests give
`2026-12-22T10:00:00Z`. Nothing else of the reader test reads the clock.

### Hashes and the zip

The key of a reading and the revision are SHA-256 of canonical JSON (keys sorted by code point,
floats as Python's `repr`), so they are the same on every machine. finalists.zip is written as
Python's zipfile writes it to a file: every member deflated at level 6 with the fixed time
2026-01-01 00:00:00, made by Unix, permissions `0o600`, no data descriptor, the UTF-8 flag only
for a name that is not ASCII. The deflate bytes come from pako 2.2.0, a JavaScript port of zlib
1.2 whose output is that of the zlib of Python (1.2.12 in the oracle); Node's own zlib (Chromium's
1.3.1 fork) and pako 3 give other, equally valid, bytes. The golden cases hold the zips as
base64 and the tests compare them byte for byte.

## The public API

| ReelForge (Python) | Here (TypeScript) | Note |
| --- | --- | --- |
| `status(cf, content, out)` | `status(cf, content, out, run)` | `run` is `{ scope, now? }`, the scope from `openScope` of packages/forge/src/models |
| `check_report`, `check_json` | `checkReport`, `checkJson` | |
| `record(cf, id, profile, answer, content, out, opinion=)` | `record(cf, id, profile, answer, content, out, run, { opinion })` | returns the path |
| `rank` → `(state, ranked, finalists)` | `rank` → `{ state, ranked, finalists }` | |
| `rank_report`, `rank_json`, `recurring` | `rankReport(cf, out, ranking)`, `rankJson(…)`, `recurring(state, ranked)` | |
| `pick(cf, given, content, out, prune=, below=, by=)` | `pick(cf, given, content, out, run, { prune, below, by })` | |
| `unpick(cf, content, out)` | `unpick(cf, content, out, run)` | |
| `guard(cf, content, out)` | `guard(cf, content, out, config)` | the seam, below |
| `publication.reader_summary(name, out)` | `readerSummary(name, out)` | the seam, below |
| `reader_view`, `reading_key`, `prompt`, `revision`, `canonical`, `variants_folder`, `settings_of` | `readerView`, `readingKey`, `prompt`, `revision`, `canonical`, `variantsFolder`, `settingsOf` | |
| `Profile.score`, `.combined`, `.maximum`, `.passes`, `Ranked.score` | `score(profile, scores)`, `combined(profile, scores)`, `maximum(profile)`, `passes(profile, value)`, `rankedScore(entry)` | packages/forge/src/project's `Profile` is a plain record |
| `ReaderTestError` | `ReaderTestError` (exit code 1) | |
| `series.of`, `series.kept`, `SeriesError` | `series.of`, `series.kept`, `series.SeriesError` | only what the pick needs |
| `cli._variants`, `_pick_options` | `main(argv, io, place)`, `pickOptions` | the bin `forge-reader-test` |

Ints are `bigint` and floats `number`, as packages/forge/src/project's pyjson reads them; a relative path
is read from the working folder of the process, as in ReelForge.

## The seam with the engine

`reelforge check` and `reelforge render` stay in the engine; so does `reelforge record`. What they
take from the reader test is here, and only that:

- `guard(cf, content, out, config)`: called by check (after its rules) and by render (before
  anything is written). Without choice.json it returns. With one, it stops with ReaderTestError
  when choice.json's `revision` is not the hash of the text it records, or when the visible text
  of the post (readerView of its copy.json with the `hidden` of the choice) is not the text the
  readers read, with the unified diff in the message. The engine prints the message and exits 1.
- `readerSummary(name, out)`: the `reader_test` block of publication.json (`variant`, `revision`,
  `below_threshold`, `reason`, `by`, `score`, `scores`, `thresholds`, `simulated: true`), null
  without a choice. A choice.json that is not JSON or not an object stops with ReaderTestError
  (`… is not JSON (…): nothing was recorded`); the engine prefixes it with the post, as
  PublicationError, before it moves anything.
- `chosen(cf, out)`: which variant is picked and what it means for check and render (its
  revision, the text its readers saw, the fields they did not see), null when none is: the same
  file, read without judging the post.

Neither writes anything. The engine needs no other part of this package to keep its flow, and a
project without `[reader_test]` (no choice.json) is never stopped by it.

## Left to the engine

`reelforge check` and `reelforge render` themselves (they call `guard`), `reelforge record` and the
rest of publication.json (it calls `readerSummary`), the `ideal-reader` agent and the
`prepare-post` skill that runs it (outside the engine in ReelForge too), and the rest of series.py
(the Handoff).

## Differences from ReelForge

| Difference | Why |
| --- | --- |
| A brand pack model or block still in Python stops every command with `model <name> is Python: convert it to .ts` (`block …`), exit 1; a `.py` beside its `.ts` twin is ignored with one line on stderr (`models/x.py ignored: models/x.ts is used`) | the loader of packages/forge/src/models, approved |
| A wrong command line prints the usage of `forge-reader-test` with exit code 2 (ReelForge: `variants check\|rank <name> [--json], …`, or the command list, exit 1); `--help` prints it | the convention of the packages of this repository |
| `record` with an answer file that does not exist: one line, `[Errno 2] No such file or directory: '<file>'`, exit 1 (ReelForge: a traceback) | one-line errors |
| `unpick` and `guard` on a choice.json that is not JSON or not an object: one line, `<file> is not JSON (…)` / `<file> is not a JSON object` (ReelForge: a traceback); `guard` on one without `read` or `hidden` takes them as empty (ReelForge: KeyError) | one-line errors |
| A compose failure that ReelForge does not catch (AttributeError, IndexError, FileNotFoundError of a model) still escapes, as an error of the models package | the same cases as ReelForge, which shows a traceback |
| `readerSummary` stops with ReaderTestError, not PublicationError, with the same message | the record is the engine's; it names the error |
| The variant folders and the digits of «la 04» are ASCII digits (ReelForge's `\d` and `int()` also take other Unicode digits) | no agent writes them; the folders stay `01`, `02`, … |
| ReelForge's `ready()` is run as here: reelforge.toml, the brand pack, its blocks and its models before any command | the same |

## Changes in ReelForge after v0.16.0

No ReelForge commit after the tag touches `reader_test.py`, `reader_settings.py`, `series.py`,
`publication.py`, `agents/ideal-reader.md` or the `variants` part of `cli.py` (checked with
`git log f401edd..` on every branch; 94ab7a8 changes cli.py for the montage only).

| ReelForge commit | Change | Done here |
| --- | --- | --- |
