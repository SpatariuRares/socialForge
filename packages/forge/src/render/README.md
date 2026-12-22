# render

`@social-forge/forge` renders a ReelForge post with HyperFrames as ReelForge 0.16.0 does
(`render.py`, `renderer.py`, `hyperframes.py`): the HyperFrames project of each format from its
Scene Plan (the page with the fragments of its blocks, the theme, the fonts and the logo, the
sounds, the talking presenter, the animated slides, the Three.js models), the HyperFrames check,
the reel as MP4 with its level and motion checks, the slides and the image as JPEG (each slide
cached under its key), the caption, handoff.json and the project's checks after the render; and the montage reel of
ReelForge d3bcfa5 (`writeMontage`: the assembled footage, the overlays and the captions, and
`forge-render montage assemble` and `silences`). It is
the command `forge-render` and the `HyperFrames` Renderer that packages/forge/src/content (`deliver`) and
packages/forge/src/compose (`sync`, `reference`, `three preview`) plug in. The contract, the golden cases,
the manual browser steps and the differences from ReelForge are in
[`contracts/render`](../../../../contracts/render/README.md).

## Use

From a ReelForge project (a folder with reelforge.toml, or one below it):

```sh
forge-render browser ensure            # once: chrome-headless-shell into the app data folder
forge-render fill <name>               # the projects in <renders>/<name>/
forge-render render <name>             # fill, check, render; caption.txt, handoff.json
forge-render render <name> carousel    # one piece: reel, carousel, image, caption (and the aliases)
forge-render deliver <name> [--force] [--json]
forge-render sync | reference | three preview <model> [<control>=<value>…]
forge-render montage assemble <name>   # footage.mp4 and voices/voice.wav from cuts.json
forge-render montage silences <name> [--json]
```

`--example`, `--content=<dir>` and `--out=<dir>` work as in ReelForge. A stop is one line on
stderr with exit 1 (the lines of a failing check; exit 3 for checks after the render that could
not run); a wrong command line prints the usage, exit 2.

## The browser

HyperFrames renders in a Chrome. `forge-render browser ensure` is the only step that downloads
one: it runs the bundled `hyperframes browser ensure` (its progress on the terminal) with the
app data folder of Social Forge as its home, so chrome-headless-shell goes to
`<app data>/browser/.cache/hyperframes/chrome/` (on macOS `~/Library/Application Support/Social
Forge Studio/browser/…`; `STUDIO_APP_DATA` moves it). A render takes, in this order,
`HYPERFRAMES_BROWSER_PATH` when it is set, the one in the app data folder, then the newest
chrome-headless-shell of this platform in HyperFrames' own cache `~/.cache/hyperframes/chrome`
(only read, never written to); the first and the last are said in one line on stderr. It gives
the browser to every HyperFrames run, which then never looks for one of its own nor downloads
one. Every run also gets `HYPERFRAMES_NO_TELEMETRY=1` and `DO_NOT_TRACK=1` (and no update check
nor auto install). Without a browser, a render stops before it starts:

```
no browser for HyperFrames: run forge-render browser ensure (it downloads chrome-headless-shell into <app data>/browser), or set HYPERFRAMES_BROWSER_PATH to a Chrome or Chromium
```

## Library

```ts
import { HyperFrames, main } from '@social-forge/forge'

const renderer = new HyperFrames({ cwd: process.cwd() })   // the Renderer of content and compose
await renderer.prepare(cf, content, out, ['carousel', 'reel'])
await renderer.render(cf, content, out, ['carousel', 'reel', 'caption'])
```

`RenderPlace` takes, besides `cwd`, what a program or a test fixes: the scope, stdout and stderr,
the HyperFrames runner (`hyperframes`), the ffmpeg/ffprobe runner (`runner`), the media probe of
the reel checks, the download of a photo, the runner of the checks after the render, the
environment, and for the tests the engine part of a slide key.

| Export | What |
| --- | --- |
| `HyperFrames`, `RenderPlace`, `clearSlides`, `download` | the Renderer |
| `main`, `USAGE`, `Io`, `Place`, `RenderError` | the command line |
| `hyperframes.*` | the CLI runs, the pin, the check, the browser (`browserPath`, `ensureBrowser`, `appDataDir`) |
| `pages.*`, `staging.*`, `timeFrame` | the pages and the staging, ReelForge's names in camelCase |

## Packaging

The runtime dependencies are the sibling packages (assets-read, compose, content, media, models,
project, pyformat, reader-test) and **hyperframes 0.8.204**, fixed. hyperframes brings native
modules: **esbuild** (its binary in `@esbuild/<platform>`) and **sharp** (`@img/sharp-<platform>`
and libvips), with puppeteer-core (which downloads nothing). In an Electron app they must stay
outside the asar archive (`asarUnpack` of `node_modules/esbuild`, `node_modules/@esbuild`,
`node_modules/sharp`, `node_modules/@img`), and hyperframes itself runs as `node <its bin>`, so
its folder must be a real folder too. `@napi-rs/keyring` is not in the tree. `formats/`,
`assets/` and `three/` are ReelForge's files byte for byte, read at run time: keep them next to
`dist/`. Installing needs no browser: `PUPPETEER_SKIP_DOWNLOAD=1` is harmless and nothing in the
tree downloads one at install time.

## Tests

```sh
npm --prefix packages/forge ci
npm --prefix packages/forge test -- --project render
```

`test/golden.test.ts` replays every case of `contracts/render/golden/` with the fakes of its
bootstrap (`test/helpers.ts`): the staged projects, stdout, stderr, the exit code, the files and
the commands given to HyperFrames, ffmpeg and ffprobe, all to the byte. `RENDER_GOLDEN=<file>`
replays another file of the same shape (the direct comparison); the zip of a delivery and the
fingerprints of its delivery.json are compared masked. `test/hyperframes.test.ts` covers the pin, the browser and
`browser ensure` with a fake installer; `test/frame.test.ts` the root of a block's fragment.
