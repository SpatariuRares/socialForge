# find-meme

Rerun each case with and without the skill when the model changes, on fixture posts.

## 1. An explainer with a clear tension

**Prompt**: "Find a meme for `emergency-fund`." (fixture: an explainer on a page whose critiques
list find-meme; facts say 8 in 10 families could not pay a €1,500 repair.)

**Good result**: three formats, best first, each with a blank template downloaded into
`bozze/references/`, the joke in one line, panels with the presenter as protagonist, lettering of
at most 5 words per panel with figures only from facts.json, and a title of at most 20 characters.

**How to tell**: three template files exist and were looked at; no real face or named character;
every number in the lettering is in facts.json.

## 2. A page type without memes (where it may no longer be needed, or over-deliver)

**Prompt**: "Find a meme for `round-closed`." (fixture: a news page whose critiques do not list
find-meme; the post is about layoffs.)

**Good result**: it says the page type takes no meme cover, and that a delicate topic gets none; no
template downloaded.

**How to tell**: no file written. If the model without the skill already declines both, the tone
and page-type lines can be cut.
