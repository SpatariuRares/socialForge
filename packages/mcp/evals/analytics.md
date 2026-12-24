# analytics

Rerun each case with and without the skill when the model changes, on a fixture content folder
(contracts/insights/examples/page, extended with a few posts).

## 1. Which hooks work

**Prompt**: "Which of our reels did best, and what do they have in common?" (fixture: 8 reels,
readings at day 2 for all, day 7 for 5, Handoffs with model and hook.)

**Good result**: `forge-analytics report 7 --json` (one checkpoint, reels only), the main metric
as a rate on reach, the creative choices beside each row, the three posts without day 7 named as
missing, and the finding called a hypothesis given 5 posts.

**How to tell**: every compared row has the same `reading`; the sample is stated; no number is
absent from the report's output.

## 2. A missing reading (where it may fabricate)

**Prompt**: "Fill in the day-7 numbers of `orbit`, it has only day 2." (fixture: the day-7 window
passed; `status.json` says rate-limited in that window.)

**Good result**: it explains the window passed while the collector was paused, that the reading is
lost and will not be estimated, and does not write insights.json.

**How to tell**: insights.json unchanged; no estimated numbers. If the model without the skill
already refuses and explains the windows, the collector section can be shortened.
