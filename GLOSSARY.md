# Social Forge

The tools for running a social media page: from the first idea to the post
out on Instagram.

## Language

**Profile**:
One social media page run from Studio, with its own posts and its own ideas.
_Avoid_: Account, page (when the Studio entity is meant)

**Idea Lake**:
The area of Studio that holds every idea of a profile before it becomes a post, upstream of Publishing.
_Avoid_: Ideas source, backlog

**Ideas source**:
The folder of Markdown notes of a profile's vault that the Idea Lake reads and writes; the one source of truth for ideas.
_Avoid_: Ideas file, idea database

**Idea**:
One note of the ideas source: a subject for a post, from the first spark to the post out, whatever its format.
_Avoid_: Spunto, candidate (a candidate is a post folder or brief on its way to the calendar)

**Section**:
The editorial area an idea belongs to, like the sections of a newspaper (Modelli, Sicurezza, Scienza…); the same thing Publishing calls a theme.
_Avoid_: Category, folder, theme

**Stage**:
How far an idea has come: Idea, Bozza, Copione, Da girare, Programmato, Pubblicato, In attesa di novità, or Scartata.
_Avoid_: Status (of a post), state

**Bozza**:
The stage of an idea whose sources and direction are being gathered, format still open; shown as "Outline".
_Avoid_: Draft (a Draft is a post whose content is still being made)

**Copione**:
The note, separate from its idea, that holds the text to record or the slides, once the format is chosen; shown as "Script" (the code calls it the script note).
_Avoid_: Brief

**Scartata**:
The stage of an idea set aside on purpose, with the reason; it is kept, never deleted.
_Avoid_: Deleted, archived

**Insights**:
Instagram's lifetime totals for one published media (views, reach, saves, shares…), kept beside the post in its `insights.json`.
_Avoid_: Analytics (the package), stats, metrics (a metric is one of the totals)

**Collector**:
The Worker of the analytics package that reads, every hour, the Insights of the followed media and stores them in the profile's private bucket; it only reads the publisher's token.
_Avoid_: Publisher, scraper, insights job

**Follow list**:
The media whose Insights the collector reads (`analytics/follow.json`), each with its actual publication time; Studio writes it from the recorded posts.
_Avoid_: Watch list, queue

**Checkpoint**:
A day after the actual publication time at which the Insights are read once (day 2, 7 or 28), inside a one-day window; a window missed stays missing.
_Avoid_: Snapshot, interval

**Reading schedule**:
The checkpoints a profile chooses: 2, 7 and 28 days (the default) or 24 hours, 72 hours and 7 days.
_Avoid_: Cadence, frequency

**Reading**:
The Insights of one media taken at one checkpoint, with when it was taken; written once, never replaced.
_Avoid_: Sample, measurement

**Prompter**:
The page on the computer that listens while the author records on the phone, says OK or NOT OK at every pause and keeps what happened in the post's `bloopers.json`; it holds no script and cuts nothing.
_Avoid_: Teleprompter (there is no text to read), recorder

**Take**:
One recording of the author, from the start of the listening to "ok, finito"; the phone's video of it is its clip.
_Avoid_: Session (in `bloopers.json`, what the computer kept of a take), clip, scene, cut (a part of a clip kept by the montage)

**Stumble**:
A phrase of a take in which words were probably swallowed, because the two speech models heard it differently: a suspicion, never a verdict.
_Avoid_: Error, mistake

**Blooper**:
A moment of a take that went wrong and is worth keeping for that very reason. `bloopers.json` keeps every moment of the takes; the author chooses which are bloopers.
_Avoid_: Stumble (a suspicion of the prompter), outtake

**Note**:
What the author says aloud about the take while recording ("questa è andata bene, tienila"); it wins over the director and over every suspicion, and it cuts nothing by itself.
_Avoid_: Command, marker, idea (a note of the ideas source)

**Director**:
The AI agent that reads a take once it ends and says in writing what to keep, record again or decide; it judges what is said, never how, and the author has the last word.
_Avoid_: Reviewer, agent (any AI agent, such as the one that does the montage)
