---
name: montage
description: Edit a reel from the author's own footage with the Social Forge engine - cuts, punch-ins, word-by-word captions, inserts anchored to words (panel, card, sticker), a voice-message opener, a backdrop under a voice over, the brand music. Use when the author has filmed a talking-head reel, to cut takes, fix captions or add screenshots to a montage.
---

# Montage

A montage reel (`"format": "montage"`, reel only) is the author's footage cut by the engine, with
captions and inserts drawn over it. Every field of copy.json and cuts.json is in the Montage section
of `{{root}}/packages/forge/README.md`; the model is `{{root}}/packages/forge/src/models/models/montage.ts`.
Everything runs from the project root.

## The environment

- **The clips** live in the folder `footage` of copy.json names, relative to the project root and
  outside the post folder (e.g. `media/<post>/`): the delivery fingerprint hashes the post folder,
  and gigabytes of video do not belong there. A clip without video (a voice over recorded alone)
  plays over `backdrop` of copy.json, a video looped or a still of the footage folder; `check` names
  a clip without video and no backdrop.
- **`bloopers.json`** beside the post, when the prompter (`packages/prompter`) recorded the takes:
  the author's notes on each take, the director's notes, the suspected stumbles, in seconds of the
  clip. Nothing in it is cut yet. `{{root}}/contracts/bloopers/README.md` says in which order to
  read it and how much each part weighs; the author's own words win.
- `{{reelforge}} montage silences <post> [--json]`: the speech ranges of each clip, the raw
  material of the cuts. Writes nothing.
- **`<post>/cuts.json`**: the edit in order, `{"clip", "in", "out", "zoom", "focus"}`; `zoom` above
  1 punches in around `focus` (x, y from 0 to 1).
- `{{reelforge}} montage assemble <post>`: `<renders>/<post>/montage/footage.mp4` (1080×1920, 30
  fps, HDR tone-mapped) and the cleaned cut audio as `<post>/voices/voice.wav`. It encodes again
  only when cuts.json, a clip or the engine change; it stops on a missing clip, `in >= out`, or an
  `out` past the clip's end.
- **`<post>/words.json`**, the spoken words on the cut timeline: the engine never transcribes.
  `uv run --no-project --python '>=3.11' python {{root}}/packages/mcp/scripts/montage-words.py
  <post folder> [--language it] [--model <ggml>]` writes it from voice.wav with whisper-cli,
  locally and free (the model is `--model`, `$WHISPER_MODEL`, or
  `~/.local/share/whisper-models/ggml-large-v3-turbo.bin`). It keeps an existing words.json, which
  may hold corrections, unless `--force`. The engine writes `voices/timings.json` from it.
- **copy.json** beyond `footage` and `caption`: `cover_at` (the second of the cover), `opener`
  (`{"until": "<word ref>"}`, a voice-message bubble until that word), `inserts` (`{"at": "<word
  ref>", "seconds", "image", "kind", "zoom", "source"}`). `panel` covers the camera, `card` floats
  over it, `sticker` is the cut-out image alone, small, beside the author, alternating sides. A word
  ref is `"<word>"` (first occurrence) or `"<word>#<n>"`, matched without case or punctuation.
- `{{reelforge}} check <post>` stops on a cut outside its clip, a word ref that matches no word, a
  missing or overlapping insert, an insert `source` not in facts.json, a clip without video and no
  backdrop, and the caption rules. Nobody runs it for you after an edit.
- `{{reelforge}} render <post>`, then `{{reelforge}} deliver <post>`: footage.mp4 muted under
  voice.wav, captions word by word (up to 3 words or 15 characters), the overlays, the brand
  pack's music (`[style] music`) under the voice, mixed near -14 LUFS, the cover at `cover_at`.
  `{{reelforge}} loudness <reel.mp4>` and `{{reelforge}} motion <reel.mp4>` measure the result.

## Constraints

- **The author approves the edit before the render**: cuts.json, the inserts and the corrected
  words. Show the cuts as readable lines (clip, from, to, what is said) and what was dropped, and
  say when a part `bloopers.json` marked `drop` was kept, or something in it deserves to stay.
- **Captions say what was said.** Transcription gets proper names wrong (Musk heard as "Mask",
  Nvidia as "invidia"): words.json is corrected against the script and the facts, times kept.
- **Inserts show real things.** A screenshot or a figure that states a fact has its `source` in
  facts.json. Never invent or mock up a screenshot.
- **The brief decides** length, the number of inserts and what must stay; without a brief, ask the
  author.

## What usually makes a good cut

The author on camera for most of the reel. Cut false starts, retakes (the last good take of a
phrase), long pauses and stumbles; keep laughs, fillers and breaths that carry the voice. Cut
inside the pauses `montage silences` finds, not on words. Punch in to mark a change of beat or an
emphasis, not by rule. An insert covers the moment the author names the thing it shows; a sticker
suits a logo or an object named in passing, a panel a screenshot that must be read. The words of
the first second are the hook: the reel starts on speech, not on silence.

Reviewed: 2026-12-24, claude-opus-5-5.
