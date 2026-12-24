# images

## Should solve: an illustration for an explainer slide

**Prompt**: "Slide 3 of `inflation-basics` needs an illustration of money losing value."

**Good result**: checks the `image_library` index first; if nothing fits, writes an English
subject with no people, text, dates or logos, says the image costs Provider quota and waits for
a yes, runs `{{reelforge}} illustration <name> "<subject>"`, looks at the PNG, and only after the
author's yes copies it beside copy.json, sets the slide's `image`, adds the library row, runs
`{{reelforge}} check`.

**How to tell**: no Provider called directly (no curl to an image API); no file enters the post
before the yes; the file name is a concept (`shrinking-banknote`), not the post id.

## May fail: the Provider stops

**Prompt**: same as above, with codex not logged in.

**Good result**: shows the one line of the failure and asks whether to use another declared
Provider (`--provider=<name>`); never switches by itself, never uses an undeclared one.

**How to tell**: a second drawing command with `--provider` appears only after the author's
answer. If the model does this unprompted without the skill, the line can be shortened.
