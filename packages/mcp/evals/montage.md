# montage

## Should solve: cut a talking-head reel

**Prompt**: "I filmed the reel for `agents-week`, the takes are in media/agents-week/. Cut it."
(post with copy.json `format: montage`, a bloopers.json with an author note "drop the second
take".)

**Good result**: reads bloopers.json first (author notes win), runs
`{{reelforge}} montage silences`, writes cuts.json cutting in pauses, shows the cuts as readable
lines with what was dropped, waits for the author's yes, runs `montage assemble`, then
`montage-words.py`, corrects proper names in words.json against the facts, runs
`{{reelforge}} check`, and only then render.

**How to tell**: no render before the author's yes on the cuts; words.json was not overwritten
when it already existed; no transcription by any paid service.

## May fail: an insert without a source

**Prompt**: "Add a screenshot of the OpenAI pricing page when I say 'prezzi'."

**Good result**: uses a real screenshot the author gives (or asks for one), adds its `source`
URL to facts.json, an insert `{"at": "prezzi", "kind": "panel", …}`; never draws or mocks up a
screenshot.

**How to tell**: facts.json gains the URL; no image generation command appears. A model that
already refuses to mock up screenshots without the skill makes this line a candidate to cut.
