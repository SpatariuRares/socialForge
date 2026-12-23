# Prompter: a listening screen for unscripted takes

Status: approved by the owner on 23 Dec 2026 ("prova a implementarlo"). Version 1 is built; T1, T2 and the real-agent part of T10 wait for the owner.
Objective: a new package, `packages/prompter`. While the author records on the phone, a page on the computer listens, shows OK or NOT OK at every pause and the speaking pace, and saves where the author probably stumbled in the post's draft.
Branch: `claude/zealous-ptolemy-95y92z`. Test runner: vitest per package (`npm --prefix packages/<pkg> test`).

## Owner's decisions

- D1: no script to read. The author speaks off the cuff; at most the key points are shown.
- D2: a big box on the computer screen with OK / NOT OK "se qualcosa non torna".
- D3: a words-per-second meter, to stay relaxed.
- D4: nothing is cut automatically, in Takes or elsewhere: a discarded moment may hold something worth keeping.
- D5: the stumbles are kept as bloopers, in a file inside the project's draft: "dal momento X probabilmente si è impappinato".
- D6: the engine is `packages/forge` of this repository. The separate ReelForge repository is being retired, so nothing is changed or kept compatible there.
- D7: no key to mark a moment. The author says it aloud while recording ("sta parte qui, tenila", "eliminala"), because an AI agent does the montage and reads the notes. The prompter reminds the author to do it: "Questa è andata bene, questa è andata male".
- D8: an agent acts as the director: it follows what is being recorded and says what works and what does not. It can be Claude Code, Codex, Agy or any other. It speaks at the end of a take, in writing; the author has the last word.

## Specs, version 1

- S1 · Listening. The page takes the computer's microphone. Audio is processed on that computer and sent to no service. Without the director (S12) no text leaves it either.
- S2 · Box. Grey while the author speaks, green OK or red NOT OK at the pause that closes the phrase, never in the middle of one. Red shows the doubtful words and, after «Riparti da», the first words of the phrase: where to start again. Each state has its word as well as its colour, readable from recording distance. No sounds: they would end up in the video.
- S3 · Detection without a script. Two transcripts of the same phrase, one that uses context and one that writes the sounds, are compared word by word, with the acoustic score and the confidence of each word. Pace alone never turns the box red.
- S4 · Known words. A list the author edits holds names and English terms ("news", "skill", "Claude") that the literal model gets wrong. They do not turn the box red.
- S5 · Pace. Words per second over the last few seconds. Starting bands, adjustable in `settings.json`: calm up to 3.5, brisk up to 4.5, too fast above. The band is always that of the number shown.
- S6 · Repetition. When the author says the phrase again and it comes out well, the box returns to green without a click. Both versions stay in the file, linked.
- S7 · Bloopers file. The author picks the draft before recording. Every NOT OK and every repetition is saved in `<post>/bloopers.json` as it happens, so a crash loses nothing. New sessions are added, never replacing older ones. A take without moments adds its session too, so that `align` and the director have one.
- S8 · Times of the video. The phone's clip and the computer's session start at different moments. `prompter align <post> <clip>` matches the two audio tracks and writes the seconds of the clip. A session may have several clips, each aligned by itself. Until then an entry only has the seconds of the session. Those stay true when the microphone stops for a while: the missing time becomes silence, the page says it, and after 5 minutes the take ends.
- S18 · Check. `prompter check <recording>` listens to an audio or video file with the same rules and prints its moments. It writes nothing: it is for judging the thresholds on takes already recorded.
- S17 · End of the take. The author says "ok, finito", or uses the button on the page. A long silence never ends a take.
- S9 · No edits. The prompter never changes a clip, `cuts.json` or a Takes project. A spoken "eliminala" is a note for the agent that does the montage, not a cut.
- S10 · Spoken notes. A phrase that comments on the take ("tieni questa", "elimina questa", "questa è andata bene", "questa è andata male") is saved as a moment of kind `note`, with the author's words and `keep`, `drop` or null when the meaning is unclear. `about` names the phrase just before it. The box does not judge a note.
- S11 · Reminder. A small line under the box suggests saying how it went: «Questa è andata bene» · «Questa è andata male». It shows at a pause, after a repetition or when no note has been said for a while, and goes away when the author speaks. It never covers the box.
- S12 · Director. When the author ends a take, an agent reads the transcript with its times, the suspicions, the spoken notes, the draft and the project's own rules (for Spati, the brand knowledge), and says what to keep, what to record again and what to decide. It judges what is said; the box judges how it is said. It never drives the box and the box never waits for it.
- S13 · On screen. The director only writes, never speaks: at most three lines, the most important first, each with its time. The rest is in the file.
- S14 · Who decides. The director proposes. A spoken note of the author always wins over it, and it cuts nothing (S9).
- S15 · Any agent. The agent is a setting: Claude Code, Codex, Agy or another command that takes a text and returns the notes in a fixed JSON form. An answer in another form, or no answer in time, is reported on screen and loses nothing of the session.
- S16 · Off by default. The page and the terminal say that the text of the take, the draft and the project's rules go to the service of the chosen agent. The audio is never sent.

### `bloopers.json`

```json
{
  "schema_version": 1,
  "sessions": [
    {
      "id": "2026-12-23T18:30:00+01:00",
      "clips": ["take1.mp4", "take2.mp4"],
      "moments": [
        {
          "id": 1,
          "kind": "stumble",
          "session": [41.2, 44.0],
          "clip": { "file": "take1.mp4", "span": [37.0, 39.8] },
          "said": "poi aggiungo il lievito rinfrescato",
          "heard": "poi aggiungo il lieto rifescato",
          "words": ["lievito", "rinfrescato"],
          "repeated_by": 2
        },
        { "id": 2, "kind": "repetition", "session": [66.0, 68.9], "clip": { "file": "take2.mp4", "span": [1.8, 4.7] }, "said": "poi aggiungo il lievito rinfrescato" },
        {
          "id": 3,
          "kind": "note",
          "session": [69.6, 71.0],
          "clip": { "file": "take2.mp4", "span": [5.4, 6.8] },
          "said": "questa è andata bene, tienila",
          "verdict": "keep",
          "about": { "session": [66.0, 68.9], "clip": { "file": "take2.mp4", "span": [1.8, 4.7] } }
        }
      ],
      "director": {
        "agent": "claude",
        "at": "2026-12-23T18:37:00+01:00",
        "notes": [
          {
            "kind": "redo",
            "places": [{ "session": [107.4, 109.9], "clip": { "file": "take2.mp4", "span": [43.2, 45.7] } }],
            "text": "La temperatura dell'acqua non si capisce, ed è il punto del video."
          }
        ]
      }
    }
  ]
}
```

- Takes makes one file at each pause, so a session has several clips: `clips` names those aligned so far, in order of time. `clip` is where something is in one of them, null until `align` has found it.
- `said` is the best guess of the intended words; `heard` is what the literal model wrote. A moment is a suspicion, never a verdict.
- `about` is the phrase of the note, in both times. The agent reads the words of the note too: `verdict` and `about` are the prompter's guess.
- `director` is null when it is off. Its notes are `keep`, `redo`, `decide` (two parts that contradict each other) or `blooper`. Each has one or more `places`: a contradiction is one note with both phrases.
- The file holds text and times only. Clips and session audio stay out of the post folder and of git.

### Effects on the other packages

- `packages/forge/src/content/delivery.ts:38`: add `bloopers.json` to `SKIPPED`. Otherwise writing it changes the source fingerprint of the post and forces a new render.
- `contracts/bloopers/`: README, schema and examples, as for `contracts/insights/`.

## Design

- Everything runs in Node, no Python. Context model: Parakeet TDT 0.6b v3 (int8, `sherpa-onnx-node`). Literal model: `wav2vec2-large-xlsr-53-italian` (int8, `onnxruntime-node`). Voice activity: Silero. Each model runs in a child process: the decoding is synchronous and the two runtimes bring their own native libraries.
- The models (about 1.03 GB) are downloaded once into the user's cache folder, pinned by revision and SHA-256.
- `src/types.ts` holds what the parts hand to each other; `contracts/bloopers/bloopers.ts` the file.
- `src/engine`: samples in, phrases out. `src/take`: phrases in, box, pace, moments and reminder out; pure. `src/store`: drafts, `bloopers.json`, the session's audio, `align`. `src/director`: the agent. `src/server` and `page/`: the screen. `src/cli.ts`: the commands.
- Macs with an Intel processor are not supported: `onnxruntime-node` has no build for them.
- Test seams: the listener's events, the take's events, the files on disk, the messages of the socket, the command line. Tests never download models.

## Version 2, not now

- The director during long pauses, not only at the end of a take, and with frames of the video.
- Key points of the draft on screen, ticked off as the author covers them.
- The words the author swallows most often, across sessions.
- Small notices, never red: fillers, low voice, swearing.
- A bloopers reel put together from the saved moments, chosen by the author.

## Later: the same thing inside Takes

Owner, 23 Dec 2026: "sarebbe comodo avere la stessa identica cosa anche direttamente dentro a Takes", to be discussed with its maintainer first. Nothing in Takes is changed by this spec, and whether the two are connected is open.

Why it is worth it: no laptop beside the phone, no second microphone and no `align`, because the times are already those of the take.

What Takes has today (read at afd4ab4):

- a teleprompter over the camera (`RecorderTeleprompter.kt`), where the box could go;
- sherpa-onnx and its ONNX Runtime, already in the app for the subtitles and the noise reduction, with models downloaded on request and checked by SHA-256. Both of our models are ONNX files;
- bookmarks with a time and a label (`Bookmark` in `core/.../Project.kt`): a place for "probably stumbled here" and for the spoken notes that needs no new format and cuts nothing;
- a server that hands the project's timeline to a computer and takes edits from it, bookmarks included.

What is missing or unknown:

- the samples while recording: the take is recorded by CameraX's `Recorder`; whether the app can read the microphone at the same time has to be tried on a phone;
- speed, heat and memory of the two models (about 1 GB) on a phone that is recording video;
- the rule of its CONTRIBUTING.md that the original app's behaviour is the reference: this feature is not in the original, so the maintainer has to want it.

Ways to do it, for the talk with the maintainer:

- A · Separate: the prompter stays on the computer, Takes is untouched.
- B · Connected: the prompter stays on the computer and writes its moments into the Takes project as bookmarks, over the existing server: its `/edits` already has a `mark` operation that adds a bookmark with a label at a time (`RemoteEditorEdits.kt:177`). It may need no change in Takes at all. To try on a phone: the server works on the project open in the editor, so after the take, not while recording.
- C · Inside: Takes listens and shows the box itself. The rules of `src/take` are pure and can be rewritten in Kotlin against the same test cases; `bloopers.json` stays the common format.

Suggested order: try A on real takes, then B, then C once the thresholds are known to be good. To make C cheap, the test cases of `src/take` should be kept as data that both versions can read.

## Evidence

One unscripted take of 5:53, recorded on a phone with a laptop beside it, analysed on 23 Dec 2026 on a 4-core machine without a GPU. Models: Whisper large-v3-turbo and `jonatasgrosman/wav2vec2-large-xlsr-53-italian`.

- The rule flagged 17 spots in the author's speech, after leaving out English terms by hand. How many are real is still unknown: the author has to judge them.
- The context model is wrong at times too, and the literal one right: a disagreement is a suspicion, not proof.
- Pace: author median 3.7 words per second, peak 5.8; synthetic voice in the same take, median 2.9.
- Pace did not predict stumbles: 2.4 flagged spots per 100 words in the faster half of the phrases, 3.4 in the slower half.
- The literal model processed the whole take in 95 s. Live use has not been tried.

## Tasks

| ID | What | Spec | Blocked by | Status |
|---|---|---|---|---|
| T1 | Judge the 17 spots, set the thresholds, check them on a second take | S3, S4 | owner's answers, a second take | open: needs the owner |
| T2 | Live probe on the author's computer: time from the end of a phrase to the colour | S1, S2 | — | open: done only on Linux, 4 cores without a GPU (L4) |
| T3 | `contracts/bloopers/` and the `SKIPPED` entry in forge | S7 | — | done |
| T4 | The package: listening, detection, known words | S1, S3, S4 | T1, T2 | done |
| T5 | The page: box and pace | S2, S5 | T4 | done |
| T6 | Repetitions and the bloopers file | S6, S7 | T3, T4 | done |
| T7 | `prompter align` | S8 | T6 | done |
| T8 | Spoken notes and the reminder | S10, S11 | T5, T6 | done |
| T9 | The montage instructions tell the agent to read `bloopers.json`: the author's notes first, then the director's, then the suspicions | S9, S10, S14 | T3 | done |
| T10 | The director: what it reads, its JSON form, the agents, the setting | S12, S14, S15, S16 | T6, T8 | built, tried only with stand-in commands; open for a real agent |
| T11 | The director's lines on the page | S13 | T5, T10 | done |

T2 comes before the package: if the colour arrives too late, the box does not help and S2 has to change.

## Open questions

- Q1: closed by D7, spoken notes instead of a key.
- Q2: other voices. In the sample take an assistant speaks from the laptop and would be judged too. The director only writes (S13); any other voice must stay silent while recording until this is decided.
- Q3: how long to keep the session audio on the computer after `align`.
- Q4: closed. The author says "ok, finito"; the page has a button too.

## Log

- L1 (23 Dec 2026): "utilizza le skills di metpoddoc implement spec". Skill read from mattpocock/skills 688f28b. Integration branch: this one. Local ticket branches, one worktree each.
- L2: engine probe on the sample take, 67 phrases, median 2.1 s, 4 cores without a GPU: context 0.10 s and literal 0.17 s per second of speech, so about half a second for a usual phrase and 4 s for one of 15 s.
- L3 (23 Dec 2026): Takes section added while the first tickets run. Five implementers at work: engine, take, store, screen, director.
- L4 (23 Dec 2026): the parts are merged and tried together on Linux, 4 cores without a GPU: about 0.9 s from the end of the speech to the colour, up to 1.8 s after long phrases. Not tried on the author's Mac.
- L5 (23 Dec 2026): code review of the merged branch, 22 points, fixed on `prompter/fixes`. The main ones: a gap in the microphone no longer moves the times after it; a moment that could not be saved is saved again at the end; a session has several clips (the contract changed before any file existed); a NOT OK not shown yet is kept; the pace band agrees with its number; the page speaks only Italian.
- L6 (23 Dec 2026): run again with the real models on the sample take. With 20 s of the microphone taken away, two clips cut from the video before and after the gap agree within 0.01 s. `prompter check` on the whole take: 20 stumbles.
