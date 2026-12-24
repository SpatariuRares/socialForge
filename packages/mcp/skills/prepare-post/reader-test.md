# The reader test

Part of `prepare-post`, when `{{reelforge}} info --json` has a `reader_test` and the post makes a
carousel. Several text variants are each read by fresh simulated ideal readers, one per profile,
and the author picks one before anything is designed. Picking a text is not approving the post.
The README of `{{root}}/packages/forge/src/reader/` and `{{root}}/contracts/reader-test/` have the
data and every key.

## The environment

- `{{reelforge}} variants check <id> [--json]`: the effective settings (variants, language,
  profiles with their grid, scale, threshold, readings; the brief's `[reader_test]` over the
  page's), each variant in `<renders>/<id>/variants/NN/copy.json` checked by the rules of `check`
  and against exact duplicates, and the readings still missing. `--json` has `to_read`: one item
  per missing reading, each with the `prompt` file (`variants/NN/<profile>.md`), the whole request
  to one reader. The engine writes requests and records answers; it never calls a model.
- `{{reelforge}} variants record <id> <variant> <profile> <reply.json|->`: one reader's answer,
  checked (the story, a score per criterion on the scale, the doubt and its slide). A reading that
  does not hold is not kept; one more than asked stops. `--opinion` keeps an extra view the author
  asked for: shown, never counted.
- `{{reelforge}} variants rank <id> [--json]`: the finalists, strictly above the threshold of every
  profile, with what each reader understood, and finalists.zip. No finalist: the recurring
  problems, exit 1.
- `{{reelforge}} variants pick <id> <variant>`: the choice into the post's copy.json (drafts only)
  with choice.json. `--below "<reason>" --by <who>` picks a non-finalist every reader read;
  `variants unpick` undoes; `--prune` deletes the other variants. After a pick, `check` and
  `render` stop when the visible text changes.

## The readers, as fresh agents

The plugin had an `ideal-reader` subagent with no tools; MCP cannot ship one. For every item of
`to_read`, start a **new** general-purpose agent (in Claude Code, the Agent tool) whose whole
prompt is the text of its `prompt` file, verbatim. Nothing else: no brief, caption, other variant,
earlier reading, threshold, or a word of framing from you. The request already says who the
reader is, how to read and the JSON to answer with. Save its final message to a file and `record`
it. One fresh agent per item; run as many in parallel as you can. The agent has tools the old one
lacked: a reply that quotes files, other variants or the web did not read only the text, and is a
failed reading.

## Constraints

- **The settings are the author's**: show the first lines of `variants check` and do not change
  them; the author changes them in reelforge.toml or the brief.
- **A variant is a different angle** on the same brief (the opening situation, the explanation,
  the proof or the conclusion); a new title alone is not one. Facts are checked once for all; the
  variants keep sources out of the visible text and never touch the post's own copy.json. Writing
  them can go to a fresh agent as in `prepare-post`, asked for N variants in
  `variants/01/`, `02/`, …, returning each variant's hook and angle in one line, never a ranking.
- **Never re-read a text to get a better score** (`record` refuses once a profile has its
  readings). A failed or rejected reading is missing: run `check --json` again and start fresh
  readers for what is still `to_read`; when an item keeps failing, tell the author.
- **Show `rank` as it prints.** Without a finalist, show the recurring problems and stop before
  the render: the threshold stays, the author chooses new variants or a pick below it.
- **The author picks**, even with one finalist: "04" means `variants pick <id> 04`. A non-finalist
  is picked only when the author says so and gives the reason, in their words, for `--below`.
  Never suggest it to pass the threshold, never write the reason for them.
- After the pick, `prepare-post` continues with the critiques on the picked copy.json. A later
  change of the visible text goes into the next variant folder and is read, ranked and picked
  again before the render; an image, layout or caption change needs no new reading.
