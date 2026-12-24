---
name: prompter
description: "Work with the prompter, the screen that listens while the author films an unscripted take - OK or NOT OK at every pause, the speaking pace, and the stumbles, spoken notes and director's notes it writes to the draft's bloopers.json. Use to set up or explain a recording session, to align a phone clip's times into bloopers.json, to check a recording for stumbles, or when a montage needs the bloopers read. Not the cut itself (montage)."
---

# Prompter

The prompter (`{{root}}/packages/prompter`) is a local page that listens through the computer's
microphone while the phone films. At each pause it says whether the phrase came out, shows the
words per second, and writes what it suspects into `bloopers.json` beside the draft. It never
cuts anything: the montage reads that file later. It understands Italian, and its page is in
Italian. Its README is the reference for every option and file.

## The environment

- **`{{prompter}} --help`** lists the three commands. Relative paths start from the folder the
  command is run in.
  - `{{prompter}} [--content=<folder>] [--project=<folder>] [--agent=claude|codex|agy|off]
    [--port=<n>] [--no-open]`: the listening screen, at `http://127.0.0.1:4330` by default, opened
    in the browser. It lists the drafts of the content folder (the `drafts` state of `[states]` in
    `reelforge.toml`, last worked on first). `--content` and `--agent` are remembered. Without
    `--content` the screen is only a trial and saves nothing. It runs until Ctrl+C.
  - `{{prompter}} check <recording> [--json]`: listens to an audio or video file as if it were a
    take, faster than real time, prints its moments. Writes nothing. Needs FFmpeg. For clean JSON
    on stdout: `npm --silent --prefix {{root}}/packages/prompter start -- check <file> --json`.
  - `{{prompter}} align <post folder> <clip> [--session=<id>]`: matches the sound of one phone
    clip with the audio of the post's sessions and writes the clip's seconds beside the session's
    in `bloopers.json`. One clip per run, any order; it writes nothing when no session clearly
    matches, and refuses a second clip of the same sound. Needs FFmpeg and the session audio.
  - Exit codes: 0 done, 1 could not (the reason on stderr in one line), 2 wrong command line.
- **`bloopers.json`**, `<content>/<state>/<post>/bloopers.json`: one session per take, written as
  it happens: stumbles (`kind: "stumble"`, two speech models disagreed), repetitions
  (`repeated_by`), the author's spoken notes (`kind: "note"`, «tieni questa», «elimina questa
  parte»), and `director.notes` (`keep`, `redo`, `decide`, `blooper`). Every time is given twice:
  `session` (seconds from the start of listening, not the video's) and `clip`
  (`{file, span}`, null until that clip is aligned). The contract, with the order to read it in,
  is `{{root}}/contracts/bloopers/README.md`; the engine leaves the file out of a render's
  fingerprint, so writing it never forces a render.
- **The director** (`--agent`): when the switch «Regista a fine ripresa» is on, at the end of a
  take that agent (Claude Code, Codex or Agy, without tools, on the account it is logged in to;
  the matching API key variables are removed from its environment) reads the take and writes at
  most three lines on the page, the rest in `bloopers.json`. With it on, the take's text,
  `copy.json`, `facts.json`, `voices/*.md` of the draft and the project's `AGENTS.md`,
  `brand/voice.md` and `brand/knowledge/` go to that agent's service. The audio never leaves the
  computer. A custom command can be set in `settings.json` (README, "Another command").
- **Its files outside the repo**: models in `~/Library/Caches/social-forge/prompter` (macOS) or
  `~/.cache/social-forge/prompter` (`PROMPTER_MODELS`); `settings.json`, `known-words.txt` and the
  session audio in `sessions/` in `~/Library/Application Support/social-forge/prompter` or
  `~/.local/share/social-forge/prompter` (`PROMPTER_DATA`). `known-words.txt` takes names and
  foreign terms that would look like stumbles, one per line, from the next take. `calmUpTo`
  (3.5) and `briskUpTo` (4.5) in `settings.json` are the pace bands.
- **Needs**: Apple silicon on macOS 14+, or Linux x64/arm64 (Intel Macs are not supported);
  Node 22.12+ (not 23); `npm --prefix {{root}}/packages/prompter ci` once; about 1.03 GB of speech
  models (Parakeet, wav2vec2 Italian, Silero VAD) downloaded on the first start.

## Constraints

- **The author records; do not start the screen or the microphone for them.** The screen opens a
  browser page that listens to the room and keeps running. Give the author the command with the
  right `--content` and let them run it. `check` and `align` work on files and are fine to run.
- **The first start downloads about 1 GB**, from Hugging Face. Say so before a first `check`
  on a machine without the models.
- **The director sends the draft to an outside service.** Turn it on only when the author wants
  it; say what leaves the computer (above).
- **A stumble is a suspicion, not a fact.** The thresholds come from one take: expect red phrases
  that were fine and stumbles that passed. Any voice the microphone hears counts as the author's.
  Never cut, or tell the author a phrase is bad, on a `stumble` alone: listen first.
- **The author's words win.** Their spoken notes (`said`, not the prompter's guess in `verdict`
  and `about`) come before the director's notes, which come before the suspicions.
- **Do not rewrite `bloopers.json` by hand**: the prompter re-reads it before each write and keeps
  what it does not know; the author may edit it. To swap one aligned clip for another, the
  contract says to remove the first from `clips` and align again; ask before doing that.
- **Session audio is the author's voice**, kept until deleted (about 2 MB a minute). `align` needs
  it; once the clips are aligned the author may delete `sessions/`. Do not delete it for them.

## What usually works

Before a session: the content folder of the page, the draft already created with its
`copy.json` and facts, the names of the post in `known-words.txt`, assistants and other people
silent. After it: copy the phone's clips to the computer, `align` each one, then hand over to the
`montage` skill, which reads the file in the contract's order and uses `clip.span`, never the
session seconds. When the author asks "did I get it", answer from their notes and the director's
first, and list the stumbles as places to listen to, with their clip times. A good stumble can be
a blooper worth keeping: list those for the author rather than losing them.

Reviewed: 2026-12-24, claude-opus-5-5.
