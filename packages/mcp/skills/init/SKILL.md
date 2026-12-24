---
name: init
description: Set up a new Social Forge project (an Instagram page for the reelforge engine) by asking the owner one question at a time, then running `reelforge init`. Use to start a new page or project, to ask how to configure one, or when reelforge.toml is missing. Changes nothing on a configured project.
---

# Init

## The environment

- `{{reelforge}} init [answers…]` writes `reelforge.toml` and a brand pack skeleton from flags or
  from `--answers <file.json>`; it asks nothing. `{{reelforge}} init --help` lists every flag and
  the page types with their descriptions; the keys of the JSON file are the flags in snake case
  (`page_type`, `brand_from`, `post_types: {name: {model, facts_command}}`, `colors`, `fonts`,
  `providers`, `images_settings`), documented at the top of
  `{{root}}/packages/forge/src/project/init.ts`.
- Run with no arguments, in the folder meant as the project root, it says where things stand: on a
  configured project (a `reelforge.toml` here or above) it prints the configuration and writes
  nothing; otherwise it stops on the first missing answer (`language is the content language…`).
- It stops, writing nothing, on a wrong answer or a file that already exists. When it succeeds it
  prints the files it wrote and its `to do:` lines; `{{reelforge}} info` then shows the resolved
  project.
- The `[knowledge]` table of the new `brand.toml` lists, commented out, every knowledge key the
  skills read (`voice`, `lessons`, `niche`, `image_library`, `presenter_character`,
  `speech_voice`…). None is required; a line is uncommented once its file exists.
- Studio shows the project once started with `STUDIO_CONTENT=<project>/content` (and
  `STUDIO_STATE_*` when the state folders are renamed): `{{root}}/packages/studio/README.md`,
  "Point Studio at a project".

## Constraints

- **The owner answers, one question at a time**, in their language, with the default offered; an
  empty answer takes it. Files they name must exist.
- **Configuration only through `init`.** Never write or edit `reelforge.toml` or `brand.toml` by
  hand here, and never overwrite: on a configured project, show what `init` prints and say the
  owner edits the files (or removes them to start over).
- **Confirm before writing**: summarise the answers and get a yes. The answers file goes outside
  the project (the scratchpad or `$TMPDIR`) and is deleted after.
- **Names of key variables, never keys**: `images_key_env` is the variable's name.

## What there is to ask

Content language (`en`, `it`); page type [educational]; formats among `reel`, `carousel`, `image`
[the preset's]; the page name; a mark (an SVG with its viewBox, optional); tokens (a CSS file, or
three hex colours: background, text, accent) and the display and body fonts (family and woff2);
whether there is a presenter [no] (she is drawn later with `init-presenter` either way); hashtags
[one from the name]; the post types with their model and the command that prints their facts as
JSON, or none; the voice and tone in a few sentences; the Speech Provider (`elevenlabs` or
`openai-compatible`); the Image Provider (`codex`, the ChatGPT subscription; `agy`, the Antigravity
CLI on a Google AI subscription; or `openai-compatible`, which also needs `url` without `/v1`,
`model`, `key_env` and an optional `size`). Transcription stays `openai-compatible` and the
Renderer `hyperframes` unless the owner raises them.

`--brand-from <folder>` copies an existing brand pack instead of the skeleton; only the name may
still change, so the brand questions are skipped. This engine ships no example brand pack and no
example facts command (ReelForge's plugin had `examples/brand/` and `examples/facts/from_file.py`):
the owner points at a brand pack of their own.

A brand pack that names Python modules (`python_path`, `[cover] art`, `[texts] rules`) is read as
strings by this engine and never imported: those modules run only in the Python ReelForge.

Next comes the first post (`prepare-post`), or by hand `{{reelforge}} facts <type> <id>`, its
`copy.json`, then `{{reelforge}} fill <id>`.

Reviewed: 2026-12-24, claude-opus-5-5.
