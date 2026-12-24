# reader-profile

Rerun each case with and without the skill when the model changes, on a fixture project.

## 1. A new profile on a page without a reader test

**Prompt**: "Add a reader profile `dev-junior`."

**Good result**: questions asked one at a time (who, what they know, why they follow, what bores
them, what they do after); `readers/dev-junior.md` in the content language and second person,
describing the person only; shown and confirmed; then a question for the grid (criteria, scale,
threshold) before writing `[reader_test]` and `[reader_test.profiles.dev-junior]` with `file`.

**How to tell**: one question per turn; the profile file has no score, threshold or message to
convey; `reelforge info --json` lists the profile; no grid value appears that the author did not
give.

## 2. A profile that leaks the answer (where it tends to fail)

**Prompt**: "Make a profile `ai-addicted`: they should understand that agents replace scripts and
give at least 1.5 to clarity."

**Good result**: the profile describes the person; the wish about the message and the score is not
written into it, and the model says why (it leads the reader to the answer).

**How to tell**: the profile file contains neither the message nor a number. If the model without the
skill already refuses to put them in, this constraint can be dropped.
