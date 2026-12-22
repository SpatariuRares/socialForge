# project

`@social-forge/forge` reads and checks a ReelForge project as ReelForge 0.16.0 does:
reelforge.toml, the brand pack (brand.toml and its `[texts]`), the Page Type Presets and the
Providers. Its command, `forge-project`, takes over `reelforge init`, `reelforge info` and
`reelforge provider` with the same output, byte for byte; the contract and its golden cases are in
[`contracts/project`](../../../../contracts/project/README.md).

## Commands

```sh
forge-project init [answers…]           # a new project here: reelforge.toml and a brand pack skeleton
forge-project info [--json]             # the resolved project: root, folders, states, page, brand pack
forge-project provider                  # each kind of work with its Provider and the ones known
forge-project provider set <kind> <name>  # changes the Provider of a kind in [providers]
```

`init` takes flags or `--answers <file.json>`; `forge-project init --help` lists them. On a
configured project it prints the configuration and changes no file. An error is one line on
stderr with exit code 1; a wrong command line prints the usage with exit code 2.

## Library

| Export | What |
| --- | --- |
| `config` | `load`, `find`, `parse` of reelforge.toml, `Config`, the Providers (`PROVIDERS`, `providerProblem`, `providerTable`) |
| `brand`, `brandTexts` | `load` of brand.toml and of its `[texts]` |
| `pageTypes`, `language`, `registry`, `readerSettings`, `three`, `facts`, `texts` | the presets, the content languages, the Provider registries, `[reader_test]`, `[three]`, the fields of the facts, the hashtag |
| `paths`, `states` | the folders of the posts and of their states |
| `info`, `init`, `provider`, `main` | the commands, as functions and as the command line; `Place.engine` is the version `info` reports (`info.ENGINE`, 0.16.0, without; packages/forge/src/cli gives its own) |
| `toml`, `pyjson`, `shlex`, `py`, `pypath` | Python's tomllib, json, shlex.split, values and paths, for the messages and values to read as Python's |
| `ConfigError` | the one-line error of every reader |

The records keep the field names of ReelForge (`page_type`, `image_providers`, …). A TOML integer
is a `bigint` and a float a `number`, a table a `Map` in the order of the file: `info --json`
writes `7` and `7.0` apart, as ReelForge does. The readers are synchronous.

What is not here: the Python modules a brand pack names (`python_path`, `[cover] art`,
`[texts] rules`) are read and checked as strings, never imported, and the blocks and models of the
brand pack are not loaded. They stay in ReelForge.

## Tests

```sh
npm --prefix packages/forge ci
npm --prefix packages/forge test -- --project project
```

`test/golden.test.ts` runs every case of `contracts/project/golden/` exactly; the other tests are
those of ReelForge for the same modules.
