# assets-read

`@social-forge/forge` reads what the media tools wrote in a post: the Voiceover
(`voices/voice.wav` and `timings.json`, written by the voice commands of packages/forge (src/images, src/reel)), the
presenter track (`voices/presenter-track.json`, written by `presenter-track`) with the talking
data of a reel scene the render reads from it, and the poses of the presenter's outfits (the PNGs
packages/forge/src/reel/presenter cuts) with the mouth and eyelid patches of their fit files, as ReelForge v0.16.0
reads them in `voiceover.py`, `presenter_track.read` and `talking_scene`, `presenter.pose`,
`wardrobe` and `talking`, and `blinks.eyelids` and `in_scene`. It has no native module
and no command: it is a library.

**The name.** These files are the post's assets that the media tools make; this package only
reads them, it never generates nor cuts. The writers keep the native modules they need
(`@napi-rs/keyring` in packages/forge (src/images, src/reel), `sharp` in packages/forge/src/reel/presenter); a package that only
reads their files (packages/forge/src/content, packages/forge/src/compose) imports this area and none of
them. (Since the engine is one package, packages/forge, its dependency tree holds them all; the
areas that only read import neither.)

| Export | ReelForge |
| --- | --- |
| `voiceover`: `found`, `fileNames`, `voicesFolder`, `sceneEnds`, `startsOf`, `wordStarts`, `length` | `voiceover.py` |
| `presenterTrack`: `read`, `decoded`, `blinksOf`, `posesOf`, `track`, `FILE`, `VERSION`, `talkingScene`, `poseChanges`, `sceneBlinks` | `presenter_track.read`, its decoding and `talking_scene` |
| `presenter`: `pose`, `fixedPoses`, `wardrobe`, `talking`, `outfitOf`, `patch`, `item`, `toFloat`, `pngSize`, `pngSizeOrStop`, `FIXED_ROLES`, `VISEMES`, `REST`, `typeName` | the reading part of `presenter.py` |
| `blinks` (subpath): `eyelids`, `inScene`, `onChange`, `AWAY` | the reading part of `blinks.py` |
| `pyio` (subpath): `readJson`, `readText`, `utf8Error`, `PyError` | Python's errors on reading a file |
| `wav` | Python's `wave` reader |
| `AssetsReadError`, `rethrownAs` | the stops (`sys.exit`) |

Each module is also a subpath (`@social-forge/forge/voiceover`, `/presenter-track`,
`/presenter`, `/blinks`, `/pyio`, `/wav`, `/errors`).

## The errors

A reader stops with `AssetsReadError`, whose message is the one line ReelForge prints. The writers
give these readers again under their old names (`voiceover`, `presenterTrack.read`,
`talkingScene`, `poseChanges`, `sceneBlinks`, `presenter.pose`, `wardrobe`, `talking`,
`pngSizeOrStop`, `blinks.eyelids`, `wav`) through `rethrownAs`, which throws each
`AssetsReadError` again as `MediaGenError` (packages/forge (src/images, src/reel)) or `PresenterError`
(packages/forge/src/reel/presenter) with the same message: their public exports, their messages and their exit
codes do not change, and the code that catches their error class still catches it. packages/forge/src/content
and packages/forge/src/compose catch `AssetsReadError`.

## Tests

```sh
npm --prefix packages/forge ci
npm --prefix packages/forge test -- --project assets-read
```

`test/golden.test.ts` replays [`contracts/assets-read/golden/cases.json`](../../../../contracts/assets-read/golden/cases.json),
written by ReelForge v0.16.0 with [`golden/generate.py`](../../../../contracts/assets-read/golden/generate.py):
each reader on a small project, what it returned or the line it stopped with.
