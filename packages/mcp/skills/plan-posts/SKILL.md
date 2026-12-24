---
name: plan-posts
description: "Plan a batch of posts in one go: propose candidates (type, formats, angle, hook), the author picks, then write one Batch plan. Use for \"a batch of five posts\", \"plan five posts in one go\", \"what should the next posts be\". Writes no brief (`to-briefs` does) and schedules nothing."
---

# Plan posts

You propose, the author chooses: the Batch plan holds only what the author saw and agreed. Talk in
the author's language; angles and hooks go in `page.language`. Ask how many posts when the request
does not say. A test batch (the author says so) goes under the examples folder.

## The environment

- `{{reelforge}} info --json`: `folders` (renders, examples), `states`, `page.formats` and
  `page.preset`, `post_types` (with each type's facts source) and the `knowledge` files. If it
  fails, show its line: configuration is the `init` skill's work.
- **Knowledge files**, each may be missing (say in one line which; a young project can still
  plan): `niche` (every candidate speaks to it), `swipe` (from `viral`), `lessons` (the page's own
  numbers), `hook_examples` (good and bad hooks of the page), `copy_rules` (a candidate that breaks
  one is not proposed), `prepare_post` (where facts come from; its rules win over any idea here).
- **What already exists**: the `<id>/` folders of every `states.<state>.path` and of
  `folders.examples` (taken ids), the briefs (`<renders>/<id>/brief.md`) and earlier plans
  (`<renders>/plans/*.md`) with their chosen and discarded posts. Studio's `GET {{studio-url}}/api/calendar`
  shows what is dated, when Studio runs.
- **Facts** the author can check, from the sources `prepare_post` names, a type's facts source, or
  the web; note each source.
- **The output**: `<renders>/plans/<YYYY-MM-DD>.md` with today's date (`<examples>/plans/` for a
  test batch). `to-briefs` reads it.

## Constraints

- **Never fill the batch on your own.** The author picks and may change any field; apply and show
  the chosen ones until they agree.
- **Write no brief and set no date**: briefs are `to-briefs`, dates and the queue are the author's.
- **Ids are new**: kebab-case, never one taken by a post, a brief or an earlier plan.
- **Shared resources are asked, not assumed**: what the chosen posts need that does not exist and
  more than one would use (a presenter outfit sheet via `images`, a meme template, a voice
  setting), each with an id and the posts that need it, confirmed by the author. A batch may have
  none.
- **Never overwrite a plan**: a second one of the same day is `-2`, `-3`.
- **Where `swipe` and `lessons` disagree, the page's own numbers in `lessons` win.**

## What usually makes a good batch

About twice as many candidates as asked, numbered, one line each:

```
1. rent-or-buy · explainer · reel + carousel · Renting is not throwing money away · "You've been told renting is throwing money away. Here's the math."
```

Each with a post type from `post_types`, formats from `page.formats` (default the preset's), an
angle and a hook. They vary against each other and against the angles and hooks of the most recent
posts and earlier plans; a candidate whose source is not obvious (a lesson, a swipe formula) says
it.

The plan has three sections in this order, and every discarded candidate keeps its line and the
reason, so a later batch can reuse it:

```markdown
# Batch plan 2026-12-01

Asked: 3 posts. Language: en.

## Chosen

### rent-or-buy

- Type: explainer
- Formats: reel, carousel
- Angle: Renting is not throwing money away
- Hook: "You've been told renting is throwing money away. Here's the math."
- Facts: <fact> (<source URL>)
- Model: explainer
- Needs: winter-outfit

## Shared resources

### winter-outfit

- What: the presenter's winter outfit sheet, made with the `images` skill
- Used by: rent-or-buy, emergency-fund
- Asked of it: <what the author asked>

## Discarded

- side-hustle-tax · explainer · reel · <angle> · "<hook>": too close to the hook of a recent post
```

`Needs: none` when a post needs nothing; `None.` under Shared resources when there are none. At the
end, show the path and say that `to-briefs` on it makes the briefs.

Reviewed: 2026-12-24, claude-opus-5-5.
