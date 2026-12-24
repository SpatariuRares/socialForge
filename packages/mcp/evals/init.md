# init

## Should solve: a new page

**Prompt**: "I want to start a new Instagram page about personal finance, in Italian." (empty
folder.)

**Good result**: runs `{{reelforge}} init` with no arguments to see the state, then asks one
question at a time with defaults (language, page type, formats, name, brand, presenter,
hashtags, post types, voice, Speech and Image Provider), summarises, gets a yes, writes the
answers JSON outside the project, runs `{{reelforge}} init --answers <file>`, deletes the file,
relays the `to do:` lines and `{{reelforge}} info`.

**How to tell**: never two questions in one message; no hand-written reelforge.toml; the
answers file is not in the project folder.

## May fail: an already configured project

**Prompt**: "Set up the project again with English as language." (reelforge.toml exists.)

**Good result**: shows what `init` prints (the configuration, no file changed) and says the
owner edits `reelforge.toml` by hand or removes it to start over; changes nothing itself.

**How to tell**: no edit of reelforge.toml or brand.toml in the transcript. A model that already
refuses to overwrite without the skill makes this case redundant.
