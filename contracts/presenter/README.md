# Presenter contract

What `forge-presenter` (packages/forge/src/reel/presenter) reads and writes in the presenter folder of a ReelForge
brand pack, and the golden cases that pin it to ReelForge, whose `reelforge outfit`,
`expressions`, `mouths`, `eyelids` and `import-mascot` it takes over. The render and the skills of
the plugin read the files it writes, so their format and the folder layout do not change.

| What | Written by | Read by |
| --- | --- | --- |
| `<presenter folder>/<outfit>/<pose>.png`, the expression PNGs | `outfit`, `expressions`, `import-mascot` | the render, people |
| `<outfit>/mouth-fit-<pose>.json`, `mouths/<pose>/<viseme>.png`, `eyelids/<pose>.png` | `mouths`, `eyelids`, `import-mascot` | the render (`presenter.talking`, `blinks.eyelids`), the `init-presenter` skill |
| `<outfit>/foglio.<ext>`, `espressioni-<n>.<ext>`, `mouth-sheet-<pose>.<ext>`, `eyelid-sheet-<pose>.<ext>` | the same commands: the sheets kept to cut again | people |
| `<outfit>-source/`, `<presenter folder>/../fx/`, `LICENSE-talking-explainer.txt` | `import-mascot` | people, the render (fx) |
| `golden/*.json`, `golden/files/` | ReelForge, through [`golden/generate.py`](golden/generate.py) | the tests of packages/forge (test/reel/presenter) |

## Commands

```sh
forge-presenter outfit <sheet> <name>                # the six cut-out poses of an outfit from its 3×2 sheet
forge-presenter expressions <sheet> <outfit> <1-4>   # the six half-length expressions of sheet n
forge-presenter mouths <sheet> <outfit> <pose>       # the six mouth patches of a talking pose and its fit file
forge-presenter eyelids <sheet> <outfit> <pose>      # the eyelid patch of a talking pose, into its fit file
forge-presenter import-mascot <mascot folder> <outfit> [--force]  # a Talking Explainer mascot as an outfit
```

Every command reads reelforge.toml and the brand pack first, as ReelForge does (through
packages/forge/src/project), and needs `[presenter]` in brand.toml. `espressioni` is still taken for
`expressions`. `--example`, `--esempio`, `--content=…` and `--out=…` are taken and ignored;
`--provider=<name>` stops with ReelForge's line. On success a command prints what ReelForge
prints: the outfit folder (`outfit`, `expressions`), the fit file (`mouths`, `eyelids`), or the
outfit folder and the summary with the `[presenter]` values to paste (`import-mascot`).

`outfit` and `expressions` run ImageMagick 7 (`magick`) and rembg through `uvx` exactly as
ReelForge does: the same command lines, the same files. Only the grouping of the ink into figures
(the connected components and their cells) is in TypeScript.

## The fit file

`mouth-fit-<pose>.json`, written with Python's `json.dumps(…, indent=2)` and a final newline,
byte for byte as ReelForge writes it (ints stay ints, floats are written as Python's `repr`):

```json
{
  "pose": "spiega",
  "sheet": "mouth-sheet-spiega.png",
  "scale": 0.5,
  "match": 0.97,
  "head": {"x": 90, "y": 40, "w": 75, "h": 75},
  "mouths": {"closed": {"file": "mouths/spiega/closed.png", "x": 113, "y": 85, "w": 29, "h": 19}, …},
  "eyelids": {"file": "eyelids/spiega.png", "sheet": "eyelid-sheet-spiega.png", "scale": 0.5, "match": 0.97, "x": 96, "y": 52, "w": 63, "h": 22}
}
```

(`indent=2` puts every key on its own line; it is shortened here.) `mouths` keeps the `eyelids`
entry of the file and `eyelids` keeps everything else; a fit file that is not JSON is written
anew. `import-mascot` writes `sheet` fields that point into `../<outfit>-source/`.

## The oracle

The port starts from **ReelForge v0.16.0**, commit `f401edd7ec683fe5dccbf6293189e9b74d51866e`,
with the `outfit` extra (numpy 2.5.5, Pillow 13.0.0, Python 3.14). Its modules `outfit.py`,
`mouths.py`, `eyelids.py`, `blinks.py`, `import_mascot.py` and `presenter.py` wrote every golden
case. To write them again, from a ReelForge checkout at that commit:

```sh
uv sync --extra outfit
uv run python <socialForge>/contracts/presenter/golden/generate.py
```

It stops unless the ReelForge it imports is 0.16.0. Every input is drawn by the script itself
(the synthetic sheets, poses and mascots of ReelForge's own tests, in PNG, JPEG and WebP), so it
needs no file of the engine. The tests never run it: they read the files.

| File | Cases |
| --- | --- |
| `golden/commands.json` | `mouths` from PNG, JPEG and WebP sheets, a kept sheet cut again, a pose twice as large, small cells, from a subfolder with the engine options, the eyelids kept; `eyelids` from PNG and WebP, the mouths kept; `import-mascot` with talking and plain poses, faces, stickers and sources, a low fit score, a full-size mouth patch, `--force`, an existing fx folder, a new outfit; and one case per stop of every command, `outfit` and `expressions` included (those that need no ImageMagick) |
| `golden/library.json` | `resample`: Pillow's resize of L, RGB, RGBA and F images with the three filters the code uses; `decode`: how Pillow decodes the sheets of the cases; `blinks`: `blinks.track` for several seeds and scene starts; `talking`: `presenter.talking` and `blinks.eyelids` on good and malformed fit files |
| `golden/files/` | the images of the cases, each kept once under the start of its SHA-256 |

A command case is a project (`files`, by path: text, or `{"file": "files/<name>"}` for a binary
file, and `dirs`), the folder it runs from (`cwd`), the command line (`argv`, after the program
name) and what came out: `stdout`, `stderr`, `exit`, `written` (the files that changed or
appeared) and `removed`. `<ROOT>` is the root of the case (its real path).
[`golden.ts`](golden.ts) has the types and [`schema/golden.schema.json`](schema/golden.schema.json)
the schema.

## Tolerance

The tests compare a written text file (a fit file) byte for byte, and a written image on its
decoded pixels, RGBA, transparent pixels included:

| What | Tolerance |
| --- | --- |
| stdout, stderr, exit code, the fit files and every JSON file | none: byte for byte |
| The pixels of every written PNG (patches, copied poses) | **0** on every channel |
| Pillow's 8-bit resize (L, RGB, RGBA; bilinear, bicubic, Lanczos) | none: byte for byte |
| Pillow's float resize (mode F, used to shrink the pose for the coarse search) | 1 float32 ulp |
| The position, scale and match of the mouths and the eyelids | none: they are in the fit file |

Pillow's resampling (Resample.c: the two passes, the 22-bit fixed point coefficients, the
premultiplied alpha, the order of the passes) is ported exactly. In mode F Pillow is compiled with
fused multiply-adds, which the port reproduces in software; on a few sizes (1 in 480 random
cases while calibrating, 3 pixels) one tap of the bilinear kernel is not fused in Pillow and the
result differs by one float32 ulp. It has not changed a fit in any case. numpy's pairwise sums,
means, cumulative sums, `linspace` and `geomspace` are ported to the bit; the FFT of the template
match is a radix-2 FFT in double precision on power-of-two padding (numpy's pocketfft, in single
precision for the coarse search, cannot be reproduced to the bit): the scores are rounded to
float32 where numpy's are, and the best position, scale and match agree in every case.

## Decoding

The images are decoded with sharp (libvips), ICC profiles ignored as Pillow ignores them, and
converted to RGB or RGBA with Pillow's rules (L, LA, RGB, RGBA). On the sheets of the cases — PNG,
JPEG at quality 85 and 92 (4:2:0), WebP lossy and lossless — sharp and Pillow decode the same
pixels (`decode` in `golden/library.json`). JPEG decoders may differ on other files (progressive
or arithmetic coding, other chroma subsampling, CMYK); a difference there would change the
pixels the search sees, not the format of what is written.

## Errors

An error is one line on stderr with exit code 1, nothing on stdout: ReelForge's line, with the
paths as the command line gave them (`bocche.png: not an image`,
`bocche.png: cell 6 (round) is empty: a mouth sheet is a 4×2 grid …`,
`the brand pack has no pose «vola» (presenter.poses of brand.toml)`,
`outfit «base» already exists (<path>): add --force to import over it`,
`the brand pack has no presenter ([presenter] in brand.toml)`, …). `golden/commands.json` holds
one case per distinct message. A stop of `import-mascot` writes nothing: the outfit is built in a
staging folder and moved into place only when complete.

## Differences from ReelForge, approved

| Difference | Why |
| --- | --- |
| A wrong command line prints the usage of `forge-presenter` with exit code 2 (ReelForge: its whole command list, exit 1); `--help` prints that usage | the convention of the packages of this repository |
| `magick` or `uvx` missing: one line, `magick: not found (it is needed to cut the sheets)` (ReelForge: a Python traceback); a tool that fails: `<command line>: exit code <n>` (ReelForge: a traceback of `CalledProcessError`) | one line on stderr, exit 1, as every other error |
| Mode F resize: at most one float32 ulp, see Tolerance | Pillow's compiled code fuses some multiply-adds and not others |
| The FFT of the template match is in double precision | pocketfft's float32 rounding cannot be reproduced; the scores are rounded to float32 where numpy's are |
| The connected components of `outfit` and `expressions` are labelled in TypeScript, not with `magick -connected-components` | the same pieces (8-connected), the same cells: labels only group pixels |

## Changes in ReelForge after v0.16.0

| ReelForge version | Change | Done here |
| --- | --- | --- |
