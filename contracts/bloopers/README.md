# Bloopers contract

What happened while the takes of a post were recorded: where the author
probably stumbled, what was said again, what the author said about the take,
and the director's notes. Text and times only.

| File | Written by | Read by | Schema |
| --- | --- | --- | --- |
| `bloopers.json`, beside the post | the prompter (packages/prompter) | the agent that does the montage, people | [`schema/bloopers.schema.json`](schema/bloopers.schema.json) |

[`bloopers.ts`](bloopers.ts) has its types and `parseBloopers`, which gives
the file or, in one line, why it cannot be read.

It keeps its name and its place beside the post:
`<content>/<state>/<post>/bloopers.json`, or
`<content>/<post>/bloopers.json` in a stateless folder. The forge leaves it
out of a render's source fingerprint by name, so writing it never causes a new
render. The clips and the audio of the sessions are never in the post folder.

## For the agent that does the montage

Read it before writing `cuts.json`. **Nothing was cut**: every moment is still
in the clip, and the file only says where to look. In this order:

1. **The author's notes** (`kind: "note"`). They win over everything else.
   Read the words in `said`: `verdict` and `about` are the prompter's guess.
   `drop` is an instruction to weigh, not a cut already made: watch the part
   first, and tell the author when you keep it or when something in it
   deserves to stay.
2. **The director's notes** (`director.notes`), the most important first. They
   are proposals about what is said. Where one contradicts a note of the
   author, the author is right.
3. **The suspicions** (`kind: "stumble"`). Two speech models disagreed about
   those words, and either can be wrong: listen before believing it. With
   `repeated_by`, the author said the phrase again and it came out well:
   usually that version goes in the video.

A stumble left out of the video may be worth keeping as a blooper: list the
good ones for the author instead of losing them.

Use the seconds in `clip`, of the file the session names. While they are null,
run `prompter align <post> <clip>` first: the seconds of `session` count from
the start of the listening on the computer and are not those of the video.

## The times

- `session`: seconds from the start of the recording session.
- `clip`: seconds of the phone's clip, whose file name is the `clip` of the
  session. Null until `prompter align` has run, and after it for what is not in
  the clip. A moment that is partly in the clip has only that part.
- `about`: seconds of the clip, or of the session while the `clip` of the note
  is null. Null when no phrase came before, or when it is not in the clip.
- `about_session` (optional): the phrase of `about` in seconds of the session.
  `prompter align` writes it, so that running it again starts from the same
  times.

## Writing it

Only the prompter writes the file; the author may edit it by hand. A writer
reads it again before each write and keeps the sessions it did not make and
every field it does not know. A file it cannot read is never overwritten.
A new optional field needs no new version; a change that a reader would
misread raises `schema_version`.

## Examples

- [`examples/valid`](examples/valid): before and after `prompter align`, with
  fields of a later version, and with no session.
- [`examples/invalid`](examples/invalid): what `parseBloopers` refuses.

The prompter's tests read these files by relative path.
