# Render contract

What `@social-forge/forge` (packages/forge/src/render) takes over from ReelForge: the HyperFrames Renderer
(`hyperframes.py`: the staging of the projects, the pages, the check, the reel, the stills, the
still of a Three.js model), the render around it (`render.py`: `prepare`, `render`, the slide
cache, the reel checks, the checks after the render; `renderer.py`; the music finder of
`assets.py`), the engine runtime of the Three.js models (`three/runtime.mjs`) and the commands
`reelforge fill`, `render`, `render <piece>` and, through packages/forge/src/content and packages/forge/src/compose
with this Renderer, `deliver`, `sync`, `reference` and `three preview`; plus `forge-render browser
ensure`. packages/forge/src/compose builds the Scene Plans and stages the cover, packages/forge/src/content gives
the Renderer seam, the delivery, handoff.json, the reel checks and the checks after the render,
packages/forge/src/models the pages of the blocks (`part`, `written`, `fill`), packages/forge/src/media ffmpeg and
ffprobe: all reused.

| What | Written by | Read by |
| --- | --- | --- |
| `<renders>/<post>/<format>/index.html`, `hyperframes.json`, `meta.json`, `package.json` | `prepare` (fill) | HyperFrames |
| `<renders>/<post>/<format>/assets/` (tokens.css, base.css, fonts/, sfx/ with `.reelforge-sfx.json`, art.svg, cover.css, presenter/, illustrations/, three/, music.mp3, voice.wav, gsap.min.js) | `prepare` | HyperFrames |
| `<renders>/<post>/carousel/animated/<n>/` | `prepare`, for an animated illustration | HyperFrames (`render` of the slide) |
| `<renders>/<post>/reel.mp4`, `post-<n>.jpg` / `post-<n>.mp4`, `image.jpg`, `caption.txt`, `handoff.json` | `render` | people, packages/forge/src/content (`deliver`, `handoff`) |
| `<renders>/<post>/carousel/.slides/<key>.jpg` | `render` (the slide cache) | `render` |
| `<project>/.hyperframes/slides/`, `.hyperframes/image/`, `.hyperframes/preview/` | HyperFrames `snapshot`, then the JPEGs of ffmpeg | `render`, `three preview` |
| `<app data>/browser/.cache/hyperframes/chrome/chrome-headless-shell/<platform>-<version>/` | `forge-render browser ensure` | every HyperFrames run |
| `golden/cases.json` | ReelForge, through [`golden/generate.py`](golden/generate.py) | the tests of packages/forge (test/render) |

Every file keeps ReelForge's bytes: the pages (the fragments, the CSS of each block inside
`:where([data-block="…"])`, the scripts, the @font-face rules, the logo, the composition
variables, the clips of the reel on their tracks, the talking presenter with her visemes, bob, pose
changes and blinks, the import map of the models), the staged assets, `.reelforge-sfx.json`,
`formats/`, `assets/base.css` and `three/runtime.mjs` (copied from ReelForge, byte for byte). The
TypeScript API is camelCase; the keys and names on disk do not change.

## The oracle

The port starts from **ReelForge v0.16.0**, commit `f401edd7ec683fe5dccbf6293189e9b74d51866e`
(Python 3.14). To write the golden cases again, from a ReelForge checkout at that commit:

```sh
uv run python <socialForge>/contracts/render/golden/generate.py
```

It stops unless the ReelForge it imports is 0.16.0. Each case is a project in a temporary folder
(ReelForge's test project with its brand pack `tests/fixture/brand`, with or without talking
poses, effects, music, a `[three]` folder; the example project of the README with
`examples/brand`) and a list of `reelforge <argv>` steps, each in a fresh Python process started
from a bootstrap; it keeps stdout, stderr, the exit code, the files written and removed and every
command the step ran. It is deterministic. The bootstrap replaces what needs a browser or a media
binary with fakes the tests copy (`packages/forge/test/render/helpers.ts`; [`golden.ts`](golden.ts)
describes them):

- **`subprocess.run`** records every `npx`, `ffprobe` and `ffmpeg` command with its folder, and
  fakes them: `hyperframes check --json` answers a passing report (or the step's `FAKE_CHECK`,
  exit `FAKE_CHECK_EXIT`), `render --output <target>` writes `MP4 <folder name>`, `snapshot --at
  <times> --no-end --output <dir>` writes `frame-0001.png`… (`PNG <time>`); ffprobe answers the
  seconds a file holds (`seconds=<n>`, else 7.5); ffmpeg writes its output (a `.jpg` is a JPEG
  header of 1080×1350 with the text as comment);
- **the media probe** of the reel checks: no audio stream, a motion that passes;
- **the slide key**: its engine part (`delivery.slide_fingerprint`, a digest of the engine code)
  is `golden-base <post folder name>`, and its text is hashed with `<ROOT>` in place of the root.

So two levels are checked without a browser: (1) the staged projects, page by page and asset by
asset, byte for byte; (2) the arguments given to HyperFrames, ffmpeg and ffprobe. The port's
HyperFrames calls are compared as `["npx", "--yes", "hyperframes@0.8.204", ...args]`.

| Cases | |
| --- | --- |
| `sync` of the test project | every model with an example (explainer, the brand pack's `scheda`) in every format: the blocks cover, point, list, number, image, who, fact, photo, question and the brand pack's closing |
| `fill`, `render` twice | the explainer; the second render takes every slide from the cache |
| `render <piece>` | carousel, carosello, image, immagine, reel, caption, didascalia, an unknown piece |
| a talking presenter | music (three tracks, the one for the post), effects with a subfolder, the Voiceover, visemes, bob, pose changes, blinks with eyelids |
| int starts | timings.json with int starts (`0, 2, 5, 7`) |
| music shorter than the reel | the warning, a silent reel |
| an animated illustration | the GIF's loop and poster, `animated/<n>/`, its slide as MP4 |
| a 3D scene | the import map and the runtime, `three preview` |
| the card, a promo, a meme, the README examples, a news recap with `--out=`, a trial post (`--example`), a carousel-only post | the other models, the example brand pack (a mark, variable fonts, no presenter) |
| `deliver` | three times: rendered, reused (`--json`), `--force`; the zip and the fingerprints of delivery.json masked |
| stops | a check with findings, a failing check, `REELFORGE_GSAP_PATH` (staged, missing), a news recap with two items |

## HyperFrames

One version: **hyperframes 0.8.204**, a fixed dependency of the package, run as `node <its bin>`
(`node_modules/hyperframes/bin/hyperframes.mjs`) with the running Node, never `npx`.
`hyperframes/api` exports only `transcribe` and `removeBackground`, so every operation goes
through the CLI:

| Operation | How | Arguments (ReelForge's) |
| --- | --- | --- |
| the check | CLI | `check --json`, from the project |
| the reel, an animated slide | CLI | `render --output <target>` |
| the slides, the image, a still of a model | CLI | `snapshot --at <times> --no-end --output <dir>`, then `ffmpeg -loglevel error -y -i <png> -q:v 2 <jpg>` |
| the browser | CLI | `browser ensure` (only `forge-render browser ensure`) |

Every run (`browser ensure` too) gets `HYPERFRAMES_BROWSER_PATH` (the browser found, below; not
`browser ensure`), `HYPERFRAMES_NO_UPDATE_CHECK=1`, `HYPERFRAMES_NO_AUTO_INSTALL=1`,
`HYPERFRAMES_NO_TELEMETRY=1` and `DO_NOT_TRACK=1`: HyperFrames sends no telemetry. The golden
cases record the argv and the cwd of each run, not its environment, so they did not change. ReelForge runs `npx --yes hyperframes@<pin>` with the version
the scripts of the project's package.json pin (copied from the format: 0.8.204); it stops when
they pin none or several, and so does the port, with the same line. **A pin other than 0.8.204**
does not change the version: the bundled one runs, after one line on stderr:

```
<project>/package.json: pins hyperframes@<pinned>, the render runs the bundled hyperframes@0.8.204
```

## The browser

`forge-render browser ensure` runs `node <bin> browser ensure` with `HOME` (and `USERPROFILE`) set
to `<app data>/browser` and without `HYPERFRAMES_BROWSER_PATH` and `PRODUCER_HEADLESS_SHELL_PATH`,
its output on the terminal (HyperFrames shows the download progress). HyperFrames installs its
chrome-headless-shell (152.0.7977.30 on macOS 13 and later) into its cache under that home:
`<app data>/browser/.cache/hyperframes/chrome/chrome-headless-shell/<platform>-<version>/`. The
app data folder is Studio's: `STUDIO_APP_DATA`, else `~/Library/Application Support/Social Forge
Studio` (macOS), `%APPDATA%\Social Forge Studio` (Windows), `$XDG_CONFIG_HOME/social-forge-studio`
(others). It runs only when asked.

A render looks for its browser in this order:

1. `HYPERFRAMES_BROWSER_PATH`, when set (it must exist); one line on stderr:
   `forge-render: the browser is HYPERFRAMES_BROWSER_PATH, <path>`;
2. the newest chrome-headless-shell in the app data folder, where `browser ensure` installs
   (`<app data>/browser/.cache/hyperframes/chrome/`), with nothing on stderr;
3. the newest chrome-headless-shell of the host's platform and arch in HyperFrames' own cache,
   `~/.cache/hyperframes/chrome/chrome-headless-shell/` (`~` is `HOME`, or `USERPROFILE`); one
   line on stderr: `forge-render: the browser is HyperFrames' own, <path>`. That cache is only
   read: nothing is written, copied or deleted there.

Without one it stops before any HyperFrames run, exit 1:

```
no browser for HyperFrames: run forge-render browser ensure (it downloads chrome-headless-shell into <app data>/browser), or set HYPERFRAMES_BROWSER_PATH to a Chrome or Chromium
```

HyperFrames alone would look in `~/.cache/hyperframes`, `~/.cache/puppeteer` and the system
Chrome, and download when it finds nothing: giving it the browser keeps all that out. HyperFrames
still writes its own history and warm sockets in `~/.cache/hyperframes/history` and `warm/`.

## The JPEGs

ReelForge 0.16.0 does not encode the slides with Pillow: `capture_stills` converts each PNG of
HyperFrames with `media_probe.jpeg`, `ffmpeg -loglevel error -y -i <png> -q:v 2 <jpg>`. The port
runs the same command through packages/forge/src/media's `jpeg`, so the bytes are ffmpeg's in both (the
mjpeg encoder at quality scale 2, baseline, 4:4:4 (yuvj444p) for the RGB PNGs of HyperFrames, as measured on a real slide). Neither sharp nor Pillow is
involved: there are no Pillow settings to match.

## Manual steps (a browser)

The golden cases stop at the commands. With a browser (`forge-render browser ensure`, or
`HYPERFRAMES_BROWSER_PATH`), on the same project prepared by both engines:

```sh
# 1. the pages are the same: compare the projects
reelforge fill <post> && cp -R <renders>/<post> /tmp/oracle
forge-render fill <post> && diff -r /tmp/oracle <renders>/<post>      # nothing: level 1
# 2. the check
(cd <renders>/<post>/carousel && node <render>/node_modules/hyperframes/bin/hyperframes.mjs check --json)
# 3. the media
forge-render render <post>        # reel.mp4, post-N.jpg, image.jpg
```

The comparison of the frames, at three levels, against ReelForge's render of the same project
(`reelforge render <post>` with the same hyperframes and browser):

1. **The pages**: `diff -r` of the projects, empty. When it is, both engines give HyperFrames
   the same input, so what follows can differ only through HyperFrames or the browser.
2. **The stills**: each `post-N.jpg` and `image.jpg` against ReelForge's, decoded: the same size
   (1080×1350) and a mean absolute difference per channel of at most 1/255 (`ffmpeg -i a.jpg -i
   b.jpg -lavfi psnr -f null -`: PSNR ≥ 45 dB). Identical bytes are expected with the same browser.
3. **The reel**: the same duration (±1 frame at 30 fps), the frames at each scene start and
   halfway compared as the stills (PSNR ≥ 40 dB, the encoder's tolerance), and the audio
   checks of `render` passing on both.

### Done by hand (2026-12-22)

On ReelForge's test project (`tests/fixture/brand`, the post `faro`), one copy per engine, both
with **the same browser**: the chrome-headless-shell **154.0.8037.57** already on the machine in
`~/.cache/puppeteer/chrome-headless-shell/mac_arm-154.0.8037.57/` (not the 152.0.7977.30 that
hyperframes 0.8.204 manages: so the comparison is about the two engines, not about a browser
HyperFrames supports), given as `HYPERFRAMES_BROWSER_PATH`; nothing was downloaded and
`~/.cache/puppeteer` was the same before and after. ReelForge's `npx --yes hyperframes@0.8.204`
went through a shim that runs the same bundled `node <bin>`, so both ran one hyperframes.

```sh
export HYPERFRAMES_BROWSER_PATH=~/.cache/puppeteer/chrome-headless-shell/mac_arm-154.0.8037.57/chrome-headless-shell-mac-arm64/chrome-headless-shell
(cd oracle && reelforge fill faro) ; (cd port && forge-render fill faro) ; diff -r oracle/out port/out
(cd <side>/out/faro/<format> && node <bin> check --json)       # carousel, reel, image, both sides
(cd oracle && PATH=shim:$PATH reelforge render faro [carousel|image]) ; (cd port && forge-render render faro [carousel|image])
python frames.py oracle/out/faro port/out/faro                  # decoded with ffmpeg, compared with numpy
```

| Case | Result |
| --- | --- |
| `fill faro`: the three projects | `diff -r` empty |
| `check --json` of carousel, reel, image | `ok: true` on both, the same findings (lint 9/17/1, runtime 8 each); only HyperFrames' run id and the paths differ |
| `render faro` | both stop at the same reel check, the same lines (`faro/reel: too slow`, `3.4 s without a beat, at most 3`): the test project's reel is slow by design; reel.mp4 written by both, **byte for byte the same**, 26.0 s |
| `render faro carousel`, `render faro image` | post-1…7.jpg and image.jpg byte for byte the same; handoff.json the same; the same stdout |
| 12 frames of the reel, at (i + ½)/12 of its length | all the same (difference 0) |

The declared tolerance (for another browser or machine): per pixel and channel |a − b| ≤ 8 is
equal; a pair passes with at most 0.5 % of its pixels beyond that and no channel more than 64
apart; the reel within one frame (1/30 s) of the same length. Observed: maximum 0, share 0.

The system Chrome (`/Applications/Google Chrome.app`) does the check and the stills, but not the
reel: HyperFrames' fast capture stops with `DrawElementImage requires the canvas to have the
content=drawable attribute`; a reel needs chrome-headless-shell.

## Differences from ReelForge

| ReelForge | Here | Why |
| --- | --- | --- |
| `npx --yes hyperframes@<pin>`, the pin of the project | `node <bin>` of the bundled 0.8.204; another pin warns in one line | one version, no download at render time |
| HyperFrames finds (or downloads) its browser | the browser is found before the run (HYPERFRAMES_BROWSER_PATH, the app data folder, HyperFrames' cache, the first and the last said on stderr) and given to it; none stops with one line | no download outside `browser ensure` |
| HyperFrames runs with its telemetry on | `HYPERFRAMES_NO_TELEMETRY=1` and `DO_NOT_TRACK=1` on every run | nothing leaves the machine; the outputs do not change |
| `render <post> <unknown>` prints the whole help, exit 1 | the usage of forge-render, exit 2 | usage errors exit 2 in this repository |
| the key of a cached slide hashes ReelForge's engine digest | it hashes this engine's (`delivery.slideFingerprint` with this package's formats, assets, three and code) | the digest is of the engine code; a cache of one engine is not the other's |
| a photo by URL: `urllib.request.urlopen(url, timeout=60)`, a traceback when it fails | a fetch with 60 s in a child Node, a stop in one line `<url>: the photo cannot be downloaded (…)` | the download of a fill is synchronous in packages/forge/src/models |
| `deliver` prints the render on stderr by redirecting stdout | the Renderer of `deliver` writes to stderr | the same bytes |
| checks after the render that cannot run: the message on stderr, then `sys.exit(3)` | one stop with the message, exit 3 | the same bytes |
| `HyperFrames.block_problem` | packages/forge/src/models' `olderLayout` (already ported), which the catalog runs | |
| the first viseme of a talking scene is at the scene start as the plan has it (an int 0 for the first scene) | the same: the page takes it from the plan, where packages/forge/src/assets keeps a float | the bytes of `data-visemes` |

**int and float in timings.json.** ReelForge reads every `start` of timings.json as a float
(`voiceover.starts_of` and `word_starts` append `float(start)`), so an int start gives the same
times as a float one: the case with int starts writes the same files as ReelForge, and
packages/forge/src/assets reading starts as floats is ReelForge's behaviour, nothing to change.

## Changes in ReelForge after v0.16.0

From `git log v0.16.0..develop` on the files of this slice (render.py, renderer.py,
hyperframes.py, three/runtime.mjs, formats/, assets/base.css, assets.py, blocks/, cli.py,
media_probe.py).

| ReelForge commit | Change | Done here |
| --- | --- | --- |
| 914af21 (develop) | hyperframes.py: the montage reel (footage track, overlays, captions, its cover and loudness) and the blocks montage-captions, montage-card, montage-footage, montage-opener, montage-panel | done at d3bcfa5: `writeMontage` and `overlaid` in `pages.ts`, `stagedFootage` in `staging.ts`, the montage branch of `HyperFrames.reel` |
| 94ab7a8 (develop) | cli.py: `reelforge montage assemble` and `silences`; media_probe.py: what they probe | done at d3bcfa5: `forge-render montage assemble` and `silences` in `cli.ts` (`Place.clips` and `runner` for the tests) |
