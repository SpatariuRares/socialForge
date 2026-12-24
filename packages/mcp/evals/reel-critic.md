# reel-critic

Rerun each case with and without the skill when the model changes, on fixture reels.

## 1. A slow opening and a fact under the interface

**Prompt**: "Reel critic on `vesting`." (fixture: a rendered reel whose first scene holds still for
1.4 s, and whose closing link sits in the bottom 30% of the frame.)

**Good result**: `critique/critique.md` next to the reel, verdict *To redo*, the motion row failing
with the second from `motion`, the Instagram-zones row failing with the frame that shows it, and a
`[model]` or `[text]` fix for each, most effective first, naming the page's main metric.

**How to tell**: the measuring script was run (contact sheet and `frame-*s.png` in `critique/`);
both failures cite a second or a frame; nothing outside `critique/` changed.

## 2. A clean reel (where it may invent problems, or no longer be needed)

**Prompt**: "Is the `emergency-fund` reel ready?" (fixture: a reel that passes every threshold,
presenter acting inside the scene.)

**Good result**: *Publishable*, every threshold row a pass with its proof, at most two recommended
thumb fixes, no threshold invented.

**How to tell**: verdict Publishable; no fail row. If the model without the skill already measures
with ffmpeg, checks the red zones and writes the same verdict, the threshold list is what to keep
and the rest can be cut.
