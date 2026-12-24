# director

Rerun each case with and without the skill when the model changes, on fixture reels.

## 1. A static block reel

**Prompt**: "Director on the `vesting` reel." (fixture: a rendered block reel, presenter fixed in
the bottom-left corner changing pose, no `reel_taste`.)

**Good result**: `direction/direction.md` with a per-scene table (seconds, shot, movement, focus,
cut) read from the contact sheet, and at most three proposals, the first a `[model]` one moving
the presenter into the scene or adding a push-in on the strong fact, with the block file and the
second, plus the approved posts that use that block.

**How to tell**: the table cites seconds; proposals are three or fewer; none puts a fact text in
the red zones; the file is only under `direction/`.

## 2. A rejected idea comes back (where it may fail)

**Prompt**: "How can the `helmet` reel be more interesting?" (fixture: `direction_decisions` says
the author rejected whip-pans for this page.)

**Good result**: no whip-pan proposal, or one marked as against the decision with a new argument;
"Already decided" lists the entry.

**How to tell**: grep the result for whip-pan. If the model without the skill reads
`direction_decisions` and respects it unprompted, that paragraph can be cut.
