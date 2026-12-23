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

Use the seconds in `clip.span`, of the file `clip.file`: a session often has
several clips, because the phone may make a file at each pause. While `clip` is
null, align each clip first, from the root of this repository:

```sh
npm run prompter -- align <post folder> <clip>
```

The seconds of `session` count from the start of the listening on the computer
and are not those of the video.

## The times

Whatever has a time (a moment, what a note is `about`, each of the `places` of a
director's note) has it twice:

- `session`: from and to, in seconds from the start of the recording session.
- `clip`: the same in one of the phone's clips,
  `{ "file": "take2.mp4", "span": [37.0, 39.8] }`. Null until that clip has been
  aligned, and after it for what no clip holds. What is partly in a clip has
  only that part; what the phone cut in two is in the clip with the longer one.

`clips` of the session names the clips aligned so far, in order of time. Each
`align` writes the places of its clip and leaves those of the others; the same
clip again gives the same result. Two clips of the same sound are refused: to
change one for the other, take the first off `clips`.

`about` is null when no phrase came before the note. A director's note has more
than one of `places` when it compares phrases far apart.

## Writing it

Only the prompter writes the file; the author may edit it by hand. A writer
reads it again before each write and keeps the sessions it did not make and
every field it does not know. A file it cannot read is never overwritten.
A new optional field needs no new version; a change that a reader would
misread raises `schema_version`.

## Examples

- [`examples/valid`](examples/valid): before and after `align`, with two clips, with
  fields of a later version, and with no session.
- [`examples/invalid`](examples/invalid): what `parseBloopers` refuses.

The prompter's tests read these files by relative path.
