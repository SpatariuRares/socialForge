# Media-gen contract

What `forge-media-gen` (packages/forge (src/images, src/reel)) reads and writes when it makes the media of a ReelForge
post with the project's Providers, and the golden cases that pin it to ReelForge, whose
`reelforge illustration`, `image` and `presenter-track` and whose voice skill script
(`skills/voice/scripts/voice.py`) it takes over. The render and the skills of the plugin read the
files it writes, so their format and the folder layout do not change.

| What | Written by | Read by |
| --- | --- | --- |
| `<presenter folder or brand pack>/bozze/{fogli,meme,illustrazioni}/<name>.png` | `illustration`, `image` | people, who approve the drafts |
| `<post>/voices/presenter-track.json` | `presenter-track` | the render (lip sync, bob, pose changes, blinks) |
| `<post>/voices/voice.wav`, `voice.mp3`, `timings.json`, `line-N.wav`, `takes/*.mp3` (names from `[files]` of the voice settings) | `voice lines`, `voice pick`, `voice take` | the render, `presenter-track`, people |
| `golden/*.json`, `golden/files/` | ReelForge, through [`golden/generate.py`](golden/generate.py) | the tests of packages/forge (test/images, test/reel) |

## Commands

```sh
forge-media-gen illustration <name> "<subject>"              # illustrazione
forge-media-gen image <kind> <name> <prompt.txt> [references…]  # immagine; kinds sheets, memes, illustrations (fogli, meme, illustrazioni)
forge-media-gen presenter-track <name>
forge-media-gen voice lines <script.json> <folder>
forge-media-gen voice take <folder> "<text>" [seeds…]
forge-media-gen voice pick <folder> <n> <take.mp3>
forge-media-gen voice phrases <folder> [offset]
forge-media-gen voice disclosure <caption.txt>
forge-media-gen voice show
forge-media-gen voice guide
```

`illustration` and `image` take `--provider=<name>`, another Image Provider of `providers.images`
for this run only; any other command stops with ReelForge's line. `--example`, `--esempio`,
`--content=…` and `--out=…` are taken as ReelForge takes them (`presenter-track` reads the post in
the chosen content folder). Every command reads reelforge.toml and the brand pack first; the voice
commands then read the voice settings (`[knowledge].speech_voice` of brand.toml) from the project
in process, as `forge-project info --json` describes it.

Out of scope: the render (`reelforge render`/`fill`, the HyperFrames staging and the talking
scenes it draws from the track: `talkingScene` is ported for it but nothing here calls it), the
rest of the ReelForge commands, and the montage (packages/forge/src/models, media and render).

## Keys

A key is looked up, in order: in the operating system's credential store through
`@napi-rs/keyring` (service `social-forge-media-gen`, account `<VARIABLE>:<kind>`, for example
`ELEVENLABS_API_KEY:speech`, `IMAGES_API_KEY:images`, `WHISPER_KEY:transcription`; the value is
the JSON string `{"key": "…"}`; on Linux pinned to Secret Service), then in the environment
variable of that name, then in `.env.local` and `.env` of the project root and of the main
checkout of its git repository, as ReelForge reads them. The variable names are ReelForge's: the
`key_env` of `[images.openai-compatible]`, of the speech section and of `[check.<provider>]`
(`ELEVENLABS_API_KEY` by default for ElevenLabs). A key is never written to a project file and
never printed.

`forge-media-gen key set <VARIABLE> <kind>` saves the key read from standard input (one line; a
trailing line break is dropped; a terminal is refused, so the key is never shown as typed) in
place of the one there; `forge-media-gen key delete <VARIABLE> <kind>` removes it. The kind is
`images`, `speech` or `transcription`. They need no project, never take the key as an argument
and never print it; a store that refuses the change is named with the binding's error code only.
The same work is `setKey` and `deleteKey` of the library, for Studio. ReelForge has no such
command: its keys live only in the environment and the .env files, which are still read.

## Codex and agy

The CLI of an Image Provider is looked up, in order: the configured path (`FORGE_CODEX`,
`FORGE_AGY`, or the `codex` / `agy` option of `systemTools`), which must be an executable file;
the PATH of the login shell (`$SHELL -lc 'command -v <name>'`); the usual install folders
(`/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin`, and for codex `$NPM_CONFIG_PREFIX/bin`,
`~/.npm-global/bin`, `$BUN_INSTALL/bin`, `~/.bun/bin`). Not found: ReelForge's line («Codex is
not installed: …», «agy is not installed: …»). Neither is bundled. The lookup is
packages/forge/src/util/tool-lookup.ts's, shared with packages/forge/src/repository, which finds git the same way. ImageMagick (`magick`) and
FFmpeg come from the PATH (FFmpeg also from `FORGE_FFMPEG` / `FORGE_FFPROBE`).

## The oracle

The port starts from **ReelForge v0.16.0**, commit `f401edd7ec683fe5dccbf6293189e9b74d51866e`,
with the `outfit` extra (numpy 2.5.5, Pillow, Python 3.14), FFmpeg 9.1. Its modules `images.py`,
`voiceover.py`, `visemes.py`, `pose_track.py`, `presenter_track.py` and the voice skill scripts
(`voice.py`, `speech_providers.py`, `speech_settings.py`) wrote every golden case. To write them
again, from a ReelForge checkout at that commit:

```sh
uv sync --extra outfit
uv run python <socialForge>/contracts/media-gen/golden/generate.py
```

It stops unless the ReelForge it imports is 0.16.0, and runs with `PYTHONHASHSEED=0`. No Provider
is called: `codex`, `agy` and `magick` are shell-script fakes in the project's `bin/` (in
`library.json` `fakes`), on a PATH without the user's folders; the HTTP Providers are two servers
of the script on 127.0.0.1, one standing in for ElevenLabs (the voice script runs through a
wrapper that points `ELEVENLABS` at it), one for the openai-compatible servers, each answering the
replies the case scripts and keeping the requests. The script is deterministic: run twice, it
writes the same files.

| File | Cases |
| --- | --- |
| `golden/commands.json` | `presenter-track` on speech-like voices with and without word timings, 22.05 kHz stereo and 8 kHz voices (resampled), a silent voice, a voice shorter than a frame, no presenter, a meme post, `--content=`, and every stop (no voice.wav, 8-bit, not a WAV, not RIFF, timings not JSON or out of order, `--provider`); `illustration` and `image` with codex, agy and openai-compatible (generation, edit with references, an answer with a link, HTTP 500, no image, the key from `.env.local`, no key, unreachable), quota, logins, names, `--provider` once, twice and undeclared, the older names; `voice show`, `guide`, `disclosure`, every settings stop, `take`, `lines` (the check, a retry, the word timings, without the check), `pick`, `phrases` |
| `golden/library.json` | `hash`: `hash(str)` with PYTHONHASHSEED=0; `ratio`: difflib's ratio, autojunk included; `spoken`, `words`; `scenes`, `across`: the pose changes of a scene; `waves`: Python's wave on good and broken files; `signals`: `envelope` and `visemes` of three signals; `ffmpeg`: the FFmpeg of the run; `fakes` |
| `golden/files/` | images, audio and request bodies, each kept once under the start of its SHA-256 |

A command case is a project (`files`), the folder it runs from (`cwd`), `argv`, its environment
(`env`) and the replies of the servers (`replies`), and what came out: `stdout`, `stderr`,
`exit`, `written`, `removed` and `requests` (which server, method, path, the headers the adapters
set, the body with its multipart boundary as `<BOUNDARY>`). `<ROOT>` is the root of the case,
`<SERVER>` the address of the local server, `<ELEVENLABS>` the stand-in of ElevenLabs, `<VOICE>`
the folder of the voice skill (here: the package root, with `speech-voice.toml` and `guides/`).
[`golden.ts`](golden.ts) has the types and [`schema/golden.schema.json`](schema/golden.schema.json)
the schema. The tests replay every case through `main()` with a fetch that answers the same
replies: no network.

## Tolerance

| What | Tolerance |
| --- | --- |
| stdout, stderr, exit code, presenter-track.json, timings.json, every text file and log | none: byte for byte |
| The images written (what the provider drew) and the takes (what the Speech Provider answered) | none: byte for byte |
| The requests: method, path, headers, JSON and multipart bodies | none, the boundary aside |
| What ffmpeg writes (`line-N.wav`, `voice.wav`, `voice.mp3`) and the padded takes sent to the Transcription Provider | byte for byte with the FFmpeg of the golden run (`library.json` `ffmpeg`); with another FFmpeg, the WAV format (channels, sample width, rate) and the multipart body without its file |
| The visemes and the bob envelope | none on the cases; see below |

The analysis of the presenter track follows numpy to the operation: the pairwise sums of the
means and of the spectra, `percentile` with numpy's `_lerp`, `hanning`, `rfftfreq`, `interp` with
its slopes, Python's `round`. The spectrum is a radix-2 FFT in double precision (packages/forge/src/reel/presenter
`fft.transform`), not numpy's pocketfft: its last bits may differ, which could only move a frame
whose centroid or hiss falls exactly on a percentile. It did not in any case.

## Differences from ReelForge, approved

| Difference | Why |
| --- | --- |
| Keys are looked up in the credential store first; when the store is there and the key is missing, the line says so: «X is missing from the Keychain (social-forge-media-gen, X:kind), from the environment and from the .env files of <root>» | decision 1 of the port: keys in the OS store, the environment as fallback |
| `key set` and `key delete` are new commands | decision 1 of the port: the keys need a way into the store |
| codex and agy are found as above, not on the PATH of the process only | decision 2: a desktop app has no login-shell PATH |
| A wrong command line prints the usage of `forge-media-gen` with exit code 2 (ReelForge: the command list, exit 1; the voice script: its docstring, exit 0); `--help` prints it | the convention of the packages of this repository |
| A failure ReelForge leaves as a traceback (a missing prompt file, a script without `tags`/`pauses`, an ffmpeg that fails, a seed that is not an integer, an answer of the Transcription Provider that is not JSON) is one line on stderr, exit 1 | one line, as every other error |
| The voice settings are read in process (`forge-project info --json`'s description), not by running `reelforge info --json`: a broken project stops with its own line, without the `reelforge info:` prefix; `speech-voice.toml` and `guides/` are those of this package | no Python, no `reelforge` on the PATH |
| `voice take` names its files with `hash(text)` as Python computes it with PYTHONHASHSEED=0 (ReelForge: a random seed per process, a new name each run) | the same take gets the same name |
| `presenter-track` reads copy.json as it is: it does not compose the post (ReelForge's `composed()` stops on a post that breaks the rules of its model); the reel scenes are those of the engine models (explainer, meme, promo, news-recap). A post whose model is a brand pack model, or whose first slide is a block of the brand pack, stops with one line: those are Python modules | the scenes are all the track needs; the brand pack's Python is not run |
| ReelForge's `ready()` also loads the block catalog and the models before every command; here only reelforge.toml and the brand pack | the same as packages/forge/src/reel/presenter |
| A relative `--content=` prints the track's path as given; the stops name the absolute path | the paths are resolved against the folder of the command |
| The HTTP requests carry Node's default headers (User-Agent and the others), not urllib's; the reason of an unreachable server is mapped from Node's error code to Python's text (`[Errno 61] Connection refused`) | best effort: the adapters' own headers and bodies are the same |

## Changes in ReelForge after v0.16.0

| ReelForge commit | Change | Done here |
| --- | --- | --- |
| 914af21 (develop, not yet on origin) | a new engine model, `montage` (`format = "montage"`), whose reel scenes are the author's footage | brought in packages/forge/src/models (the montage in ENGINE); `presenter-track` has no change of its own for it |
| 94ab7a8 (develop, not yet on origin) | `reelforge montage assemble` and `silences`; `normalize` takes a loudness target | brought in packages/forge/src/media and render (their tables list them) |
| 577842a (develop, not yet on origin) | the `montage` skill and its `words.json` script | skipped: socialForge has no place for plugin skills, and its words.json script transcribes, which the engine never does (words.json is an input of the post) |
