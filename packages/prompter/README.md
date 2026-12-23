# Prompter

A screen that listens while you record a video without a script. The phone
films; the computer beside it shows OK or NOT OK at every pause and how fast
you speak, and writes down where you probably stumbled in the draft of the
post. It never cuts anything: `bloopers.json` tells the agent that does the
montage where to look.

It understands Italian. The page is in Italian too.

## What it needs

- A Mac with Apple silicon and macOS 14 or later, or Linux (x64 or arm64).
  Windows (x64 or arm64) has builds of both speech runtimes, but the prompter
  has not been tried there with its models. **Macs with an Intel processor are
  not supported**: `onnxruntime-node` has no build for them.
- Node.js 22.12 or later (not 23), and a microphone on the computer.
- About 1.03 GB for the speech models, downloaded once at the first start.
- FFmpeg on the PATH (or its path in `FORGE_FFMPEG`), only for `check` and
  `align`.

## Start it

From the root of the repository:

```sh
npm --prefix packages/prompter ci                 # once
npm run prompter -- --content=<content folder>
```

It opens the page in your browser and downloads the models in the background.
You can already choose the draft: a take started before they are ready waits
for them.

| Option | Meaning |
| --- | --- |
| `--content=<folder>` | The content folder: the page lists its drafts. Remembered. Without one you can only try the screen, and nothing is saved. |
| `--project=<folder>` | The project whose rules the director reads. By default the folder that holds the content folder, when it has a `reelforge.toml`. |
| `--agent=claude`, `codex`, `agy` or `off` | The [director](#the-director). Remembered; `off` at first. |
| `--port=<n>` | Another port. Default 4330. |
| `--no-open` | Do not open the browser. |

The page and the terminal say where they looked for the drafts. State folders
with other names are read from `[states]` in the project's `reelforge.toml`.

Relative paths start from the folder you run `npm` in. The page answers only
on this computer. Ctrl+C closes it; a take in progress is closed and kept.

On Linux x64, `npm ci` also downloads the CUDA libraries of ONNX Runtime, which
the prompter does not use: `ONNXRUNTIME_NODE_INSTALL=skip` leaves them out.

## While you record

1. Choose the draft (or «Prova, senza salvare»), allow the microphone and check
   that its level moves when you speak.
2. Press «Comincia», start the phone, and speak.

| The box | Meaning |
| --- | --- |
| Grey, «Ti ascolto» | You are speaking, or nothing has been judged yet. It is never judged in the middle of a phrase. |
| Green, «OK» | At the pause: the phrase came out. |
| Red, «NON OK» | At the pause: some words may have been swallowed. It shows them, and where to start again. Say the phrase again: when it comes out well the box turns green by itself, and both versions stay in the file. |
| «NON TI ASCOLTO» | The prompter stopped: start it again from the terminal. What was already marked is in the draft. |

Below the box are the words per second: calm up to 3.5, brisk up to 4.5, too
fast above ([you can change them](#settings)). The pace alone never turns the
box red.

**If the microphone goes quiet.** When the computer sleeps or the browser stops
sending the sound, the page says for how long it did not hear you. The times
after it stay right, but nothing was checked there. After 5 minutes the take
ends by itself, and what was marked is in the draft.

**Spoken notes.** Say what you think of a phrase right after it: «questa è
andata bene», «tieni questa», «elimina questa parte». It is saved with your
words, as a note about the phrase before, and the box does not judge it. A line
under the box reminds you now and then.

**The end.** Say «ok, finito», alone and after a pause, or press «Ho finito». A
long silence never ends a take.

### Known words

Names and foreign terms often look like a stumble. The prompter knows many
terms of AI, coding and social media; add yours to `known-words.txt`, one per
line. Its path is printed at every start, and a change counts from the next
take.

### Settings

`settings.json`, in the same folder as `known-words.txt`, keeps what you gave
the last time. You can add to it by hand:

```json
{
  "agent": ["/path/to/command", "argument"],
  "calmUpTo": 3.2,
  "briskUpTo": 4.2
}
```

- `calmUpTo` and `briskUpTo`: the bands of the pace, in words per second.
- `agent`: another command as the [director](#another-command). `--agent=`
  puts one of the known ones in its place.

It is read at the start. A mistake is told in one line, and the file is never
overwritten.

## `bloopers.json`

Each take adds a session to `bloopers.json` in the folder of the post, written
as it happens: stumbles, repetitions, your spoken notes and the director's
notes, with their times. The [contract](../../contracts/bloopers/README.md)
describes it and says how the montage should read it. A moment is a suspicion:
listen before believing it.

### The times of the phone's clip

The phone and the computer do not start together. Once the clip is on the
computer:

```sh
npm run prompter -- align <post folder> <clip> [--session=<id>]
```

It compares the sound of the clip with the audio of the sessions of the post,
and writes the seconds of the clip beside those of the session. When no session
clearly matches it writes nothing.

A phone may make one file at each pause: align each clip by itself, in any
order. Each one adds its times and leaves those of the others. A second clip of
the same sound, for example a trimmed copy, is refused: to use it instead, take
the first off `clips` in `bloopers.json` and align again.

## Check a recording

```sh
npm run prompter -- check <recording> [--json]
```

Listens to an audio or video file as if it were a take, faster than real time,
prints its moments and writes nothing. To send the JSON to another program use
`npm --silent run prompter -- check …`.

The commands end with 0 when they did what you asked, 1 when they could not
(the reason is on stderr, in one line), 2 when the command line is wrong.

## The director

With `--agent`, the page has a switch, «Regista a fine ripresa». Turn it on
before a take and, when the take ends, that agent reads it and says what to
keep, what to record again and what to decide. It writes at most three lines on
the page; the rest is in `bloopers.json`. It proposes and you decide: your
spoken notes always win. Its command must be installed and logged in.

### Another command

A list in [`settings.json`](#settings) makes any program the director. It gets
the request on its standard input, as text, and prints one JSON object:

```json
{ "notes": [{ "kind": "redo", "phrases": [4, 5], "text": "Non si capisce quale dei due è il primo." }] }
```

`kind` is `keep`, `redo`, `decide` or `blooper`; `phrases` are the numbers the
request gives them. It runs in an empty folder, without a shell, and what it
sends elsewhere is up to it.

### What leaves the computer

The audio never does. Without the director, no
text does either: the only connection is the download of the models. With the
director on, the service of that agent receives the text of the take with its
moments, `copy.json`, `facts.json` and `voices/*.md` of the draft, and
`AGENTS.md` (or `CLAUDE.md`), `brand/voice.md` and `brand/knowledge/` of the
project.

## Where the files are

| What | macOS | Linux | Another folder |
| --- | --- | --- | --- |
| Models | `~/Library/Caches/social-forge/prompter` | `~/.cache/social-forge/prompter` | `PROMPTER_MODELS` |
| Settings, known words, and the audio of the sessions in `sessions/` | `~/Library/Application Support/social-forge/prompter` | `~/.local/share/social-forge/prompter` | `PROMPTER_DATA` |

On Windows they are in `%LOCALAPPDATA%` and `%APPDATA%`, under
`social-forge\prompter`.

The audio of a take (about 2 MB a minute) stays there until you delete it:
`align` needs it, nothing else does. Delete the files in `sessions/` once their
clips are aligned. Deleting the models' folder only means downloading them
again. A trial leaves no audio.

## Known limits

- The thresholds are not calibrated. They come from one take: expect phrases
  marked red that were fine, and stumbles that pass as OK.
- Any voice the microphone hears is judged as yours: keep assistants and other
  people silent while you record.
- The colour comes after the pause: 0.35 s of silence, then the time of the
  two models. On a 4-core computer without a GPU it took about 0.9 s from the
  end of the speech, up to 1.8 s after long phrases. If you start again before
  it, the box stays grey and the verdict shows at the next pause.
- A phrase longer than 12 s is judged in pieces, all shown at its pause.
- A number is compared with its usual reading: another one ("10:30" said «dieci
  e mezza») may look like a stumble.

## The models

Downloaded from Hugging Face, each pinned by revision and checksum
(`src/engine/models.ts`).

| Model | For | Licence |
| --- | --- | --- |
| [Parakeet TDT 0.6b v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) by NVIDIA, int8 | the words that make sense | CC-BY-4.0 |
| [wav2vec2-large-xlsr-53-italian](https://huggingface.co/jonatasgrosman/wav2vec2-large-xlsr-53-italian) by Jonatas Grosman, int8 | the sounds as they are | Apache-2.0 |
| [Silero VAD](https://github.com/snakers4/silero-vad) | where the voice starts and stops | MIT |

They run through `sherpa-onnx-node` and `onnxruntime-node`, each model in a
process of its own.

## Develop

```sh
npm --prefix packages/prompter test
npm --prefix packages/prompter run typecheck
cd packages/prompter && npx tsx test/server/demo.ts   # the page with an invented take, without models
```

The tests use invented phrases: no model, microphone, network or real agent.
[The spec](../../odd/tasks/prompter.md) has the decisions behind it.
