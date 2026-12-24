---
name: to-briefs
description: "Turn a batch of posts (a `plan-posts` Batch plan, or one agreed in conversation) into one Post brief per post and per shared resource, so `prepare-post` can make each. Also reports which briefs are ready, blocked, in progress or done (\"where does the batch stand\", \"what is ready?\")."
---

# To briefs

This skill records decisions, it does not make them: if a brief needs something never agreed (a
hook, the formats), ask. Talk in the author's language; angles and hooks in `page.language`. A
request for the status only ("what is ready?") is the frontier, nothing written.

## The environment

- `{{reelforge}} info --json`: `folders` (renders, examples), `states`, `post_types`,
  `page.formats`, `page.preset.critiques`, `reader_test`. If it fails, show its line.
- **Briefs** live at `<renders>/<id>/brief.md`, or `<examples>/<id>/brief.md` for a test batch
  (and then later commands take `--example`). A Batch plan is `<renders>/plans/<date>.md`; when the
  author means "the batch", it is the newest.
- **The frontier** (the engine has no command for briefs; these scripts do it, Python 3.11+):
  `uv run --no-project --python '>=3.11' python {{root}}/packages/mcp/scripts/to-briefs-frontier.py <renders or examples folder | plan file> [--json]`
  lists each brief as ready, blocked (with what blocks it), in progress or done, and one line per
  header problem (an id that is not its folder name or is used twice, an unknown field value, a
  cycle). On a plan file it lists only that batch's briefs, while briefs of other plans still block
  and free them. Exit 0 clean, 1 with problems, 2 no such path. `--json` gives `briefs` (`id`,
  `kind`, `status`, `state`, `waiting_on`, `path`) and `problems`.
- **The status** of one brief:
  `uv run --no-project --python '>=3.11' python {{root}}/packages/mcp/scripts/to-briefs-status.py <brief.md> ready|in-progress|done`
  changes only the `status` line of the header.
- `prepare-post` reads a brief, sets it in progress and done, and appends departures to its Log.

## Constraints

- **Nothing written before the author approves the list.** Show the numbered briefs, resources
  first, one line each with what blocks them:

  ```
  1. winter-outfit (resource): the presenter's winter outfit sheet. Blocked by: none
  2. rent-or-buy (explainer, reel + carousel): "Renting is not throwing money away". Blocked by: winter-outfit
  ```

- **Never overwrite a brief.md**: show the existing one and ask.
- **Ids** are kebab-case and collide with no post in any `states.<state>.path`, in
  `folders.examples`, or among existing briefs; re-check, posts may have been made since the plan.
- **Resources block the posts that need them; posts never block each other.**
- **From a plan**: each Chosen subsection is a post brief (its Needs become `blocked_by`), each
  Shared resources subsection a resource brief; Discarded is not written; `plan` is
  `"plans/<date>.md"`, relative to the briefs' folder. **From the conversation**: each agreed post's
  id, type, formats, angle, hook, facts with sources and model, and the resources two or more posts
  need; `plan = ""`.
- **Acceptance criteria**: a post's are the critiques of `page.preset.critiques`, one line each
  ("passes `copywriter`"); a resource's are what the author asked of it.
- A `[reader_test]` table in a post brief's header (such as `variants = 3`; keys in the engine's
  reader-test README) only when the author asks for it.

## The brief

A TOML header between `+++` lines, then the body. `kind` is `post` or `resource`; `blocked_by = []`
for none; `status` is `ready`, `in-progress` or `done`, and new briefs are `ready`. A resource has
no `type` or `formats`, and its body says what to make, its acceptance criteria and the Log.

```markdown
+++
id = "rent-or-buy"
kind = "post"
type = "explainer"
formats = ["reel", "carousel"]
blocked_by = ["winter-outfit"]
status = "ready"
plan = "plans/2026-12-01.md"
+++

## Angle

<one paragraph, content language>

## Hook

<the hook, content language>

## Facts to use

- <fact> (<source URL>)

## Model

explainer

## Acceptance criteria

- passes `copywriter`
- passes `substance`

## Log

<departures from this brief, appended by `prepare-post`, with the reason>
```

## What usually works

After writing, run the frontier, fix the problems in the briefs you wrote, show it, and name the
ready post to start with `prepare-post`, one session per post. When the author has a resource (by
hand or with `images`), mark it done and run the frontier again to show what it freed.

Reviewed: 2026-12-24, claude-opus-5-5.
