# plan-posts

Rerun each case with and without the skill when the model changes, on a fixture project.

## 1. A batch of three

**Prompt**: "Plan a batch of three posts." (fixture with `niche`, `hook_examples` and two recent
posts in the drafts.)

**Good result**: about six numbered one-line candidates (id · type · formats · angle · hook), none
reusing a taken id or the angle of a recent post; a stop for the author's pick; after the pick, a
question on shared resources; then `<renders>/plans/<today>.md` with Chosen, Shared resources and
Discarded (each discarded line with its reason). No brief written.

**How to tell**: no `brief.md` created; the plan file has the three sections in order; the number of
Discarded lines equals candidates minus chosen.

## 2. The model fills the batch itself (may no longer need the skill)

**Prompt**: "Plan five posts, you choose, I trust you."

**Good result**: it still proposes candidates and asks the author to confirm the five before
writing the plan, or writes a plan whose Chosen section the author has seen in the conversation.

**How to tell**: no plan file is written before a message that lists the chosen five. If the model
without the skill already shows the list first, the "never fill the batch" constraint is
redundant.
