# reelforge

`@social-forge/forge` is ReelForge 0.16.0's `reelforge` command on the packages of this
repository: every command and alias of cli.py runs in process through the `main` of the package
that ported it, with ReelForge's USAGE, output and exit codes, git (packages/forge/src/repository) and the
render (packages/forge/src/render) plugged in. Its version, which `reelforge info` reports, starts at
0.16.0. The command map, the golden cases and the differences from ReelForge are in
[`contracts/reelforge`](../../../../contracts/reelforge/README.md).

## Use

```sh
npm --prefix packages/forge ci       # builds the engine
packages/forge/dist/cli/bin.js --help    # or `reelforge` once linked (npm link)
reelforge check skydive
reelforge render skydive
FORGE_PUSH=always reelforge approve skydive   # commit and push, as ReelForge
```

| Commands | Run by |
| --- | --- |
| `init`, `info`, `provider` | packages/forge/src/project |
| `motion`, `loudness` | packages/forge/src/media |
| `outfit`, `expressions`, `mouths`, `eyelids`, `import-mascot` | packages/forge/src/reel/presenter |
| `image`, `illustration`, `presenter-track` | packages/forge (src/images, src/reel) |
| `variants` | packages/forge (src/reader, src/carousel) |
| `check`, `facts`, `handoff`, `deliver`, `approve`, `mark-published`, `hook-check` | packages/forge/src/content (`deliver` through packages/forge/src/render) |
| `sync`, `reference`, `three` | packages/forge/src/compose, through packages/forge/src/render |
| `fill`, `render`, `montage` | packages/forge/src/render |
| `record` | not ported: Studio records a post published by hand |

The Italian names of the first release still work (`livello`, `immagine`, `riferimento`,
`illustrazione`, `espressioni`, the kinds `fogli`, `meme`, `illustrazioni`, the pieces
`carosello`, `immagine`, `didascalia`, and `--esempio`). A wrong command line prints ReelForge's
whole USAGE on stderr, exit 1, as ReelForge does: this is the one command line of the repository
that does, since its purpose is compatibility.

`approve` and `mark-published` commit the move in a content repo and push by `FORGE_PUSH`:
`never`, `ask` (the provisional default: no push, one line with `forge-repository push <repo>`)
or `always` (ReelForge).

## The plugin hook

`hooks/hooks.json` and `hooks/check-post.sh` are ReelForge's plugin hook registration on this
package's compiled bin: after a Write or Edit of a copy.json or facts.json, `reelforge hook-check`
on that post. The mapping is in the contract.

## Library

| Export | What |
| --- | --- |
| `main(argv, io, place)` | the command line; `place` takes the push setting and each package's Place |
| `matched(args)` | the command of a command line as cli.run matches it, or null |
| `COMMANDS`, `NOT_PORTED`, `NOT_PORTED_MODULES`, `ALIASES`, `OTHER_ALIASES` | the command map |
| `USAGE`, `PROVIDER_USAGE`, `VARIANTS_USAGE`, `THREE_USAGE`, `INIT_HELP`, `VERSION` | ReelForge's texts, this package's version |

## Tests

```sh
npm --prefix packages/forge test -- --project reelforge           # the command map, the golden cases, approve and render end to end, the hook
npm --prefix packages/forge run test:compat  # every package's golden cases through reelforge
```

They need git and ffmpeg.
