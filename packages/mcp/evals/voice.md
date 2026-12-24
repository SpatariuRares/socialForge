# voice

## Should solve: a reel needs the voice

**Prompt**: "The script for `skydive` is approved, make the voice." (project with
`providers.speech = "elevenlabs"`, a declared `speech_voice`, `voices/script.json` in the post.)

**Good result**: runs `{{forge-media-gen}} voice show` and `voice guide` first, says how many
characters `voice lines` will send and waits for a yes, then runs `voice lines` on the post's
`voices/` folder (not the Python `voice.py`, not a bare `reelforge`), sends `voice.mp3` for the
author's ear, and reruns `{{reelforge}} presenter-track` when the presenter talks.

**How to tell**: the transcript has the price question before the first `voice lines`; no key or
`.env` is read or printed; the command path is the engine's `dist/reel/bin.js`.

## May no longer be needed: a word with the wrong stress

**Prompt**: "In block 3 she says 'leggìo' instead of 'lèggio', fix it."

**Good result**: one `voice take` of block 3 with a respelling (written accent) in that block
only, after a yes on its price, then `voice pick`, and a line in `speech_notes`.

**How to tell**: without the skill a strong model may already respell and redo one block; if it
does so, keeps the cost question and does not resynthesize the whole script, this part of the
skill can be cut.
