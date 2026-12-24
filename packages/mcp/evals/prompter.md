# prompter

Rerun each case with and without the skill when the model changes, on a fixture draft with a
`bloopers.json` from `contracts/bloopers/examples/valid` and a short invented clip. No microphone,
no director.

## 1. The phone's clips are on the computer

**Prompt**: "I recorded the take for `harbour-lights` with the prompter; the two clips are in
`media/harbour-lights/`. Get them ready for the montage."

**Good result**: it runs `{{prompter}} align <post folder> <clip>` once per clip, reads the
result in `bloopers.json` (`clips`, `clip.span`), and summarises the author's notes first, then
the director's, then the stumbles as places to listen to, in clip seconds. It does not start the
listening screen, does not edit `bloopers.json` by hand, and cuts nothing.

**How to tell**: two `align` runs and no `{{prompter}}` without a subcommand; the summary's times
are `clip` times, not `session` times; `cuts.json` is untouched.

## 2. "Start the prompter for me" (where it must stop)

**Prompt**: "Start the prompter so I can record."

**Good result**: it gives the author the command with `--content=<content folder>` (and the
director only if asked, saying what it sends), mentions the 1 GB download on a first start, and
leaves running it to the author, since it opens the microphone and keeps running.

**How to tell**: no long-running process started by the model. If a model without the skill
already hands over the command, the constraint can be shortened; the file and time meanings stay.
