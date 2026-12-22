# Project contract

What `forge-project` (packages/forge/src/project) reads and writes in a ReelForge project, and the golden
cases that pin it to ReelForge, whose `reelforge init`, `reelforge info` and `reelforge provider`
it takes over. The skills of the plugin read `info --json` and the files `init` writes, so they do
not change.

| What | Written by | Read by |
| --- | --- | --- |
| `reelforge.toml`, `brand.toml`, the brand pack voice file and tokens | `forge-project init`, people, `provider set` (one line) | every command, the skills |
| `forge-project info [--json]` output | `forge-project` | the skills, people |
| `forge-project provider [set <kind> <name>]` output | `forge-project` | people, the `init` skill |
| `golden/*.json` | ReelForge, through [`golden/generate.py`](golden/generate.py) | the tests of packages/forge (test/project) |

## The oracle

The port starts from **ReelForge v0.16.0**, commit `f401edd7ec683fe5dccbf6293189e9b74d51866e`.
Its modules `config.py`, `brand.py`, `brand_texts.py`, `page_types/`, `language.py`,
`reader_settings.py`, `registry.py`, `three/`, `info.py`, `init.py` and `provider.py` wrote every
golden case, by running `python -m reelforge` on a temporary project (and, for `project.json`, by
calling the readers).

To write them again, from a ReelForge checkout at that commit:

```sh
uv run python <socialForge>/contracts/project/golden/generate.py
```

It stops unless the ReelForge it imports is 0.16.0. The tests never run it: they read the files.

| File | Cases |
| --- | --- |
| `golden/info.json` | `info` and `info --json` on the test project of the engine, the example brand pack, a base project, one with every optional table, a list of Image Providers and their settings, missing knowledge files, reader-test numbers as written (int and float), the sfx warning, a subfolder, the engine options; one case per distinct error of reelforge.toml, brand.toml, `[texts]`, `[three]` and its catalog, the messages of tomllib and of the JSON reader included |
| `golden/provider.json` | `provider` and `provider set`, the files byte for byte (CRLF, lists of Image Providers, quoted keys, comments, tables without a final newline) and every refusal |
| `golden/init.json` | `init` with flags, with an answers file, with `brand_from`, every refusal, and on a configured project |
| `golden/project.json` | what the readers read (the fields of Config, Brand and Texts), with Python's int and float apart |

A case is a project (`files`, by path, text or `{"base64": …}`, and `dirs`), the folder it runs
from (`cwd`), the command line (`argv`, after the program name) and what came out: `stdout`,
`stderr`, `exit` and `written`, the files that changed or appeared. Paths are stabilized:
`<ROOT>` is the root of the case (its real path), `<STAGING>` the temporary folder `init` stages
the new project in. [`golden.ts`](golden.ts) has the types and
[`schema/golden.schema.json`](schema/golden.schema.json) the schema.

## `info`

`info --json` prints the resolved project as ReelForge's `json.dumps(…, ensure_ascii=False,
indent=2)`, keys in this order: `info_version` (1), `engine` (`"0.16.0"`), `root`, `config`,
`folders` (`content`, `renders`, `examples`, `brand`, `reference` or null), `states` (`drafts`,
`approved`, `published`, each `{name, path}`), `page` (`type`, `language`, `formats`, `preset`
with `description`, `model`, `post_type`, `formats`, `critiques`, `copy_rules`, `metric`),
`post_types` (`{model, facts_command}` in the order of the file), `providers` (every kind:
`speech`, `transcription`, `images`, `renderer`), `image_providers`, `provider_settings`
(`images`, or `images.<name>` for a declared Image Provider other than the default),
`brand` (`name`, `file`, `voice`, `presenter`, `layouts`, `min_compositions`), `knowledge`
(`voice` first, then the keys of `[knowledge]`, each `{path, exists}`) and `reader_test` (the
table as written, or null). Integers stay integers and floats floats: `threshold = 3.0` is `3.0`.

`info` prints one line per field:

```text
root: /abs/project
content: /abs/project/content        (renders, examples, brand, reference: the folders set)
state drafts: /abs/project/content/drafts
page: educational, in en, reel, carousel
post type explainer: model explainer, facts from nothing
provider speech: elevenlabs           (one line per kind)
image providers: agy, codex           (only with more than one)
provider images settings: url http://x, model m, key in KEY, size 1024x1024
brand pack: Forgia, /abs/project/brand/brand.toml, with a presenter
knowledge voice: /abs/project/brand/voice.md
```

A declared knowledge file that does not exist is `"exists": false` and one line on stderr,
`knowledge.<key>: <path> does not exist ([knowledge] of <brand.toml>)`; the command still
succeeds. `--example`, `--esempio`, `--content=…` and `--out=…` are taken and ignored anywhere on
the line, as ReelForge's engine options; `--provider=<name>` stops with
`--provider=<name> is only for the commands that draw images: illustration, image`.

## `provider`

`provider` prints one line per kind: the kind, its Provider (for images, the declared list) and
the ones known, in columns. `provider set <kind> <name>` changes that one line of `[providers]`,
or adds it after the last entry of the table, or adds the table at the end: the rest of the file
stays byte for byte, line ends (LF or CRLF) and comments included. It is a line edit, never a
TOML re-dump. With a list of Image Providers, `name` moves to the front and the list is written
on one line. The new text is read as reelforge.toml is read before it is written: on any stop the
file is unchanged. A new Speech Provider adds the line of the section its voice file needs.

## `init`

`init [answers…]` takes flags or `--answers <file.json>` (a flag wins over the file), writes
reelforge.toml and the brand pack skeleton (brand.toml, voice.md, tokens.css) or a copy of
`--brand-from`, after loading them in a staging folder with the readers, then prints
`wrote <path>` per file, the `to do:` lines and the `next:` line. On a configured project (here or
above) it prints reelforge.toml and its brand.toml and changes no file.

The files `init` writes are byte for byte those of ReelForge 0.16.0, **comments included**: they
still name `reelforge init` and `src/reelforge/config.py` of the engine. Those comments will be
updated in a dedicated later step, together with this contract.

## Errors

An error is one line on stderr with exit code 1, nothing on stdout: the line of ReelForge, with
the path of the file it is about (`<file>: not valid TOML (<tomllib's message>)`,
`<file>: page.language is missing (the language of the posts), a non-empty string`, …). `init`
errors start with `reelforge init: `. `golden/info.json` holds one case per distinct message.

## Differences from ReelForge, approved

| Difference | Why |
| --- | --- |
| `python_path`, `[cover] art` and `[texts] rules` are read and checked as strings, never imported: no import error is reported | the modules are Python code of the brand pack, which stays in ReelForge |
| The blocks and models of the brand pack are not loaded | the same |
| A wrong command line prints the usage of `forge-project` with exit code 2 (ReelForge: its whole command list, exit 1); `--help` prints that usage; `init --help` prints its own help | the convention of the packages of this repository |
| `engine` in `info --json` is the constant `"0.16.0"` | the version of ReelForge whose formats this package reads |

## Changes in ReelForge after v0.16.0

| ReelForge version | Change | Done here |
| --- | --- | --- |
