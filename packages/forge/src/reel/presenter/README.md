# presenter

`@social-forge/forge` makes the presenter of a ReelForge brand pack as ReelForge 0.16.0 does:
the cut-out poses and expressions of an outfit, the mouth and eyelid patches of a talking pose
with its fit file, and an outfit imported from a Talking Explainer mascot. Its command,
`forge-presenter`, takes over `reelforge outfit`, `expressions`, `mouths`, `eyelids` and
`import-mascot` with the same output and the same files; the contract, its tolerance and its
golden cases are in [`contracts/presenter`](../../../../../contracts/presenter/README.md).

## Commands

```sh
forge-presenter outfit <sheet> <name>                # the six cut-out poses of an outfit from its 3×2 sheet (magick and uvx)
forge-presenter expressions <sheet> <outfit> <1-4>   # the six half-length expressions of sheet n (magick and uvx)
forge-presenter mouths <sheet> <outfit> <pose>       # the six mouth patches of a talking pose and its fit file, from its 4×2 mouth sheet
forge-presenter eyelids <sheet> <outfit> <pose>      # the eyelid patch of a talking pose, into its fit file, from its 2×1 eyelid sheet
forge-presenter import-mascot <mascot folder> <outfit> [--force]  # a Talking Explainer mascot as an outfit
```

Run them in a ReelForge project: they read reelforge.toml and the `[presenter]` table of
brand.toml through `@social-forge/forge`. `outfit` and `expressions` need ImageMagick 7
(`magick`) and `uvx` (for rembg) on the PATH, as in ReelForge; the other commands need nothing
outside Node.js. An error is one line on stderr with exit code 1; a wrong command line prints the
usage with exit code 2.

## Library

| Export | What |
| --- | --- |
| `mouths`, `eyelids`, `outfit`, `importMascot` | the commands as functions (`mouths.mouths`, `eyelids.eyelids`, `outfit.outfit`, `outfit.expressions`, `importMascot.importMascot`) and their steps |
| `presenter` | `pose`, `fixedPoses`, `wardrobe`, `patch`, `talking`, `outfitOf`, `pngSizeOrStop`: the presenter as the render reads her |
| `blinks` | `track`, `onChange`, `eyelids`, `inScene`: the blinks of the talking presenter |
| `pillow`, `numpy`, `fft`, `image` | Pillow's resize (bit for bit), the numpy sums and spaces the fit needs, the FFT correlation, decoding and encoding with sharp |
| `PyRandom` | Python's `random.Random(str)`, `random()` and `uniform()` |
| `main`, `USAGE`, `PresenterError` | the command line, and the one-line error of every command |

Fit files keep ReelForge's snake_case keys and Python's JSON (ints and floats apart).

## Packaging

`pose`, `fixedPoses` and `wardrobe` live in packages/forge/src/assets, which has no native module;
`presenter` gives them again, stopping with `PresenterError` as before.

Images are decoded and encoded with [sharp](https://sharp.pixelplumbing.com/) 0.35, whose
prebuilt binaries (`@img/sharp-<platform>`, with libvips) are optional dependencies installed
for the current platform. In an Electron app, keep them out of the asar archive
(electron-builder: `asarUnpack: ["**/node_modules/sharp/**/*", "**/node_modules/@img/**/*"]`) and install for the
target platform and architecture. All the pixel work is TypeScript.

## Tests

```sh
npm --prefix packages/forge ci
npm --prefix packages/forge test -- --project presenter
```

`test/golden.test.ts` runs every case of `contracts/presenter/golden/`; the other tests are those
of ReelForge for the same modules.
