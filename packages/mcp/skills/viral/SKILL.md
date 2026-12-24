---
name: viral
description: "Find which reels work right now in the page's niche, rank them by how far they beat their own account's median, name the hook formulas and write the swipe file with hooks of our own. Use monthly, or when asked what to do in the next reels and there is no evidence yet. Not a critique of our copy (copywriter) nor a reading of our own numbers (analytics)."
---

# Viral

You look at what works for accounts that talk to the same audience and turn it into hooks for
this page. Raw views prove nothing: 400,000 views is a quiet day for an account of two million
and a discovery for one of four thousand. So reels are ranked by the **multiplier**, a reel's views
over the median of its account's last 12 reels. 3x and above is a signal; under 1.5x is a normal
day. A small page copies the formula, never the number.

## The environment

- `{{reelforge}} info --json`: `page.language` (the hooks' language), `page.preset.metric` (the
  ranking metric when the data has it), `states`, and the knowledge files:
  - `niche`: who the page talks to. Without it, ask the author for two lines and suggest declaring
    `niche` in `[knowledge]` of `brand.toml`.
  - `accounts`: accounts already studied, with dates and notes; reuse them and update the dates.
  - `lessons`: the page's own evidence, which beats other people's reels.
  - `swipe`: where the report goes; read the previous one. If `swipe` is not declared, ask the
    author to declare it (for example `swipe = "brand/knowledge/swipe.md"`) or use `--out`.
  - `voice`: the voice rules for our hooks.
- `python3 {{root}}/packages/mcp/scripts/viral-multiplier.py <collected.tsv>`, from the project,
  reads a TSV of collected reels and writes the report to the `swipe` file in `page.language`
  (`--print`, `--out`, `--language`, `--metric` override; its docstring lists the columns). It
  ranks, lists reels above 3x, compares formulas in the top third against the bottom third, splits
  by type and by motion, and lists hooks no formula matched (read those yourself: noise or a new
  formula). It knows formulas for `en` and `it` and stops on another language. It reads the project
  with this checkout's engine. The engine itself has no equivalent command.
- The columns per reel: `account`, `median` (by eye, last 12 reels), `views`, `metric` (`views` or
  `likes`: views show only on some grids; within an account the multiplier still holds), `hook`
  (word for word: the caption's first line or the cover text; say which), `type`, `motion` (does
  something move in the first second), `url`. When the main metric is not views and is visible,
  add it with its median (`saves` and `saves_median`); otherwise the ranking is by views, and you
  say so. Keep very recent reels apart: their counts are still growing.

## Constraints

- **The account list is approved first**: direct niche pages, adjacent ones (same audience,
  another topic) and a few much bigger ones for format only. Companies, media and communities;
  skip personal creator profiles. The author's own saved reels are the best corpus: ask for them.
- **Never log into Instagram for the author or ask for a password.** Drive their already
  logged-in browser while they are there, or they paste.
- **Reading, not scraping**: a dozen reels per account at human speed, no crawlers, scraping
  services or background loops. Those get the author's account blocked.
- **Copy the formula, never the work**: hook shape, structure, length, cut rhythm; never the
  script, the voice or the edit. Attribute every line to its account.
- **No data about people**: not the names of who appears, not comments or profiles of who
  interacts. A cover with a person's name is written as "[cover with only the guest's name]".
- **Read only**: never publish, follow, like or write to anyone. YouTube Shorts is a fallback
  source (`yt-dlp` only if installed, one channel at a time).

## What to say

The formulas on top with their numbers, what the top reels share that the bottom ones lack, the
unmatched hooks. State sample and confidence: under 30 reels and 6 accounts it is a hypothesis.
Say where it confirms or contradicts `lessons`, and, when the page has readings, what its own
numbers say (`analytics`).

Then, for the top three formulas, one hook each for a real upcoming post (a draft or a planned
one), in `page.language`, following the voice, claiming nothing not in a sourced fact of that
post's `facts.json`. Append them to the swipe file as proposals; `copywriter` grades them.

Reviewed: 2026-12-24, claude-opus-5-5.
