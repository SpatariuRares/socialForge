---
name: reader-profile
description: "Create or change an ideal reader profile for a page's reader test: asked of the author one question at a time, written to a profile file and declared in [reader_test] of reelforge.toml. Use for a new ideal follower (\"AI addicted\", \"dev junior\"), to change one, or when `reelforge variants check` finds no reader test."
---

# Reader profile

A profile is the text a fresh simulated reader becomes when it reads a text variant in the reader
test of `prepare-post`. It describes a person; the engine turns it into the request each reader
gets. Its name is short, lowercase and hyphenated: ask for one when the author gives none.

## The environment

- `{{reelforge}} info --json`: `reader_test` (null when there is none, else its profiles),
  `page.language` and the `niche` knowledge file, which may suggest defaults but never replaces
  the author's answers.
- The engine reads profiles only from `[reader_test.profiles.<name>]` of reelforge.toml, with
  `file` pointing at the profile. The keys (`variants`, `criteria`, `scale`, `threshold`,
  `compare`, `readings`, `aggregate`) and how they combine with a brief's `[reader_test]` are in
  `{{root}}/packages/forge/src/reader/README.md` and `{{root}}/contracts/reader-test/`.
- `{{reelforge}} variants check <post>` shows the effective settings, and asks for new readings
  when a profile's text changed.

## Constraints

- **The author's answers, one question at a time**, in their language: who the reader is (role,
  age, where and when they scroll); what they already know of the subject and which words they
  would not know; why they follow pages like this and what stops their scroll; what bores or
  annoys them; what they do after a post that worked.
- **The profile describes the person only**: never the message a post should carry, a concept to
  remember, a score or the threshold. Any of those leads the reader to the answer and spoils the
  test.
- **The grid is the author's**: `criteria`, `scale` (e.g. `{ min = 0, max = 2, step = 0.5 }`),
  `threshold` (a finalist scores strictly more), `compare = "mean"` when not the sum; `readings`
  and `aggregate` (`first`, `mean`, `median`, `min`) only when the author wants several readers per
  text. Never invent them. With `[reader_test]` already there, ask whether this reader keeps the
  page's grid, else ask its own.
- **Show the profile and wait for the yes** before declaring it; then edit only the reader test in
  reelforge.toml and show the lines added.
- **Changing an existing profile makes its earlier readings not comparable**: the next
  `variants check` asks for new ones. Say so before changing it.

## What usually works

`readers/<name>.md` (or the author's path), in `page.language`, in the second person ("You
are…"), a few short paragraphs. Done when `{{reelforge}} info --json` loads and
`reader_test.profiles` lists it. A post uses every profile unless its brief picks some
(`profiles = […]`).

Reviewed: 2026-12-24, claude-opus-5-5.
