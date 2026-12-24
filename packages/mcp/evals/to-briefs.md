# to-briefs

Rerun each case with and without the skill when the model changes, on a fixture renders folder.

## 1. From a Batch plan

**Prompt**: "Turn `<renders>/plans/2026-12-01.md` into briefs." (plan with two chosen posts and one
shared resource.)

**Good result**: the numbered list shown first (resource first, each with what blocks it) and a
stop; after the yes, three `brief.md` with valid `+++` TOML headers (`kind`, `blocked_by` =
the resource for the posts that need it, `status = "ready"`, `plan = "plans/2026-12-01.md"`),
acceptance criteria from `page.preset.critiques`; then the frontier run with
`{{root}}/packages/mcp/scripts/to-briefs-frontier.py`, exit 0, naming the resource as the one ready.

**How to tell**: run the frontier script on the folder: no problems, the posts blocked by the
resource. No brief written before the yes.

## 2. Status only (the scripts may be the whole value)

**Prompt**: "Where does the batch stand?"

**Good result**: the frontier script's output, nothing written, the ready briefs named with
`prepare-post` as the next step.

**How to tell**: no file changed; the answer matches the script's `--json`. If the model without
the skill finds and runs the script unaided (or the engine gains a briefs command), the skill can
shrink to the brief format.
