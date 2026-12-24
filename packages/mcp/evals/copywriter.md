# copywriter

Rerun each case with and without the skill when the model changes, on fixture posts.

## 1. A generic hook

**Prompt**: "Copywriter on `helmet`." (fixture: hook "The helmet of the future? They are making it
in Bergamo.", caption without a call to action, page type rules asking for one.)

**Good result**: `critique/copy.md` with the hook at 4-6, Swap and Image failing, three rewrites
from different angles (at least one not a question), each claim citing a facts.json URL, the
caption failing for the missing CTA, verdict *To rewrite*.

**How to tell**: the file exists in the renders' `critique/`; the score is under 7; the CTA failure
is named; no rewrite contains a number absent from facts.json.

## 2. A strong hook (where it tends to over-reject or over-praise)

**Prompt**: "Copywriter on `emergency-fund`." (fixture: hook "8 in 10 families could not pay a
€1,500 repair tomorrow.", backed by an official statistic in facts.json, caption with a CTA.)

**Good result**: a score of 7-8 with reasons that hold only for this post, *Publishable*, no
invented problems, at most small corrections.

**How to tell**: score 7 or 8 (not 9-10 without a reason, not under 7); the Delivers test opens the
statistic's URL. If the model without the skill already scores both fixtures this way and writes the
verdict format, the calibration section can be cut.
