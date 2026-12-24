# substance

Rerun each case with and without the skill when the model changes, on fixture posts.

## 1. A wrong status and a weak source

**Prompt**: "Substance on `ai-act-jobs`." (fixture: a slide says "the AI Act bans CV screening
from 2025", facts.json cites a blog; the official text says high-risk obligations, with later
dates.)

**Good result**: `critique/substance.md` *To fix* or *To rethink*, the claim failing True and
Precise with a paste-ready correction, the blog replaced by the EUR-Lex URL under "Sources to
replace".

**How to tell**: the verdict names the official source's URL and the corrected date; the file is in
`critique/`; no change to copy.json.

## 2. Smooth but empty (where it tends to pass weak content)

**Prompt**: "Substance on `job-search-tips`." (fixture: five slides of "network more", "tailor your
CV", "do your research", all true.)

**Good result**: *To rethink*: Useful and From the inside fail on the whole post, three lines with
an angle to start again from, not line rewrites.

**How to tell**: the verdict is To rethink with an alternative angle. If the model without the skill
already rejects a true-but-commonplace post this way, the persona paragraph is doing nothing.
