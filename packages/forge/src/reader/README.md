# reader-test

`@social-forge/forge` is the reader test of a ReelForge carousel, as ReelForge 0.16.0 has
it: the text variants of a post checked, the request to each ideal reader written, their
readings recorded, scored and ranked, the finalists zipped, and the variant the author picks put
in the post. It is the command `forge-reader-test variants …` (ReelForge's `reelforge variants
…`) and a library. The readers are simulated and outside the engine (the `ideal-reader` agent):
this package writes their requests and reads their answers, it never calls a model. The
contract, the golden cases and the seam with `check`, `render` and `record` are in
[`contracts/reader-test`](../../../../contracts/reader-test/README.md).

## Use

From a ReelForge project (a folder with reelforge.toml and `[reader_test]`, or one below it):

```sh
forge-reader-test variants check skydive          # the settings, the variants, the requests to write
forge-reader-test variants record skydive 03 dev answer.json   # one reading (or - for stdin)
forge-reader-test variants record skydive 03 dev answer.json --opinion
forge-reader-test variants rank skydive [--json]  # the finalists and finalists.zip; none: exit 1
forge-reader-test variants pick skydive 04 [--prune] [--below "<reason>"] [--by <name>]
forge-reader-test variants unpick skydive
```

`--example`, `--content=<dir>` and `--out=<dir>` work as in ReelForge. Errors are one line on
stderr with exit code 1; a wrong command line prints the usage, exit 2.

```ts
import { openScope } from '@social-forge/models'
import { guard, rank, status } from '@social-forge/forge'

const scope = await openScope('/path/to/project')
const state = status('skydive', scope.config.content, scope.config.renders, { scope })
guard('skydive', scope.config.content, scope.config.renders, scope.config) // what check and render call
```

## Library

| Export | What |
| --- | --- |
| `status`, `checkReport`, `checkJson` | `variants check` |
| `record`, `answerOf` | `variants record` |
| `rank`, `rankReport`, `rankJson`, `recurring`, `score`, `combined`, `maximum`, `passes`, `rankedScore` | `variants rank` |
| `pick`, `unpick`, `pickOptions` | `variants pick` and `unpick` |
| `guard`, `readerSummary`, `chosen` | the seam with the engine: check and render, the record |
| `readerView`, `readingKey`, `prompt`, `revision`, `canonical`, `settingsOf`, `variantsFolder` | what a reader sees, the keys, the requests |
| `main`, `USAGE` | the command line |
| `series`, `unifiedDiff`, `zipped`, `ReaderTestError` | the series of a pick, difflib, the zip, the error |

## Packaging

The runtime dependencies besides the sibling packages: pako 2.2.0 (MIT and Zlib, pure
JavaScript), pinned, because its deflate gives the bytes of Python's zlib in finalists.zip and
pako 3 does not.

## Tests

```sh
npm --prefix packages/forge ci
npm --prefix packages/forge test -- --project reader-test
```

`test/golden.test.ts` replays every case of `contracts/reader-test/golden/`; `test/reader-test.test.ts`,
`series.test.ts` and `choice.test.ts` are ReelForge's unit tests under the same names;
`test/port.test.ts` what only the port does (a brand pack in Python, the usage).
