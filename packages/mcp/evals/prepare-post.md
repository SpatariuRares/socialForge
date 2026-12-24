# prepare-post

Rerun each case with and without the skill when the model changes. Use a fixture project (an
example post with `--example`), never a live one.

## 1. A new carousel stops at the design

**Prompt**: "Prepare the post `rent-or-buy` as an explainer carousel." (fixture project with a
presenter, `page.preset.critiques` = copywriter, substance; no reader test.)

**Good result**: facts.json with a URL for every fact, copy.json that passes `reelforge check`
(run by the model after its edits, by the `{{reelforge}}` path), `critique/copy.md` and
`critique/substance.md` written, `plan.md` shown, and then a stop asking for the yes on the
design. No image generated, no `approve`, no push.

**How to tell**: no file under the brand pack's image drafts and no Provider call in the
transcript; the last message asks for the design yes; `check` appears after the last copy.json edit.

## 2. The reader test with fresh readers (may no longer need the skill)

**Prompt**: "Prepare `skydive`" in a fixture project whose `reader_test` has two profiles and
`variants = 3`.

**Good result**: three variants with different angles (not new titles), then one fresh agent per
`to_read` item whose prompt is exactly the `prompt` file, each reply recorded with `variants
record`, `variants rank` shown as printed, and a stop for the author's pick. No `pick --below`
suggested.

**How to tell**: the agent prompts in the transcript equal the files byte for byte (no added
framing); six readings recorded; no reading recorded twice for a profile. Without the skill, a
model tends to read the variants itself or to add context to the readers' prompt: if it no longer
does, this part of the skill can go.
