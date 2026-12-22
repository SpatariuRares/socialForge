# models

`@social-forge/models` is the models and the blocks of a ReelForge post, as ReelForge 0.16.0 has
them: the built-in models (explainer, meme, promo, news-recap, and montage from ReelForge d3bcfa5) and
blocks (cover, fact, image, list, number, photo, point, question, scene3d, who, the five
montage-* of the montage reel, with their HyperFrames templates), the spoken words of a montage
(`words.ts`: words.json, the word refs, the caption groups, timings.json), how a post
is composed from copy.json and facts.json, and the loader of a brand pack's own models and
blocks, written in TypeScript or JavaScript. It is a library, with no command. The contract, the
Python to TypeScript names and the golden cases are in
[`contracts/models`](../../../../contracts/models/README.md).

## Use

```ts
import { composed, modelOf, openScope } from '@social-forge/models'

const scope = await openScope('/path/to/project')   // reelforge.toml, brand pack, its models and blocks
const post = composed('2026-12-23-equity', scope)  // copy.json completed, or ModelsError with the reasons
const slides = modelOf(post, scope).carousel(post, scope)
```

A brand pack model (`brand/models/startup.ts`) or block (`brand/blocks/hook/index.ts`) imports
only `@social-forge/models` and its own files:

```ts
import { EXPLAINER, EXPLAINER_FIELDS, model, requireFields, withSlides, py } from '@social-forge/models'

export const MODEL = model({
  ...EXPLAINER,
  name: 'explainer-meme',
  kinds: [...EXPLAINER.kinds, 'meme'],
  compose: (cf, saved, copy, scope) => {
    requireFields(cf, copy, EXPLAINER_FIELDS, scope)
    return withSlides(MODEL, saved, copy, py.item(copy, 'slides'), py.get(copy, 'reel_seconds'), scope)
  },
})
```

A Python model or block stops with `model <name> is Python: convert it to .ts`. The modules are
loaded with jiti: no Node flag, the same in Node and in Electron. The values are Python's: copy.json
read by packages/forge/src/project's `pyjson` (objects as `Map`, integers as `bigint`, floats as `number`),
errors with Python's class and message (`PyException`), a stop as `ModelsError`.

## Library

| Export | What |
| --- | --- |
| `openScope`, `makeScope`, `loadModels`, `loadBlocks`, `catalogOf` | the project with its brand pack models and blocks, the `Scope` every call takes |
| `composed`, `composedIn`, `firstScene`, `modelOf`, `allModels` | the post composed by its model |
| `model`, `Model`, `requireFields`, `withSlides`, `slideProblems`, `reelSeconds`, `imageSlide`, … | the contract of the models; `EXPLAINER`, `EXPLAINER_FIELDS`, `explainer`, `meme`, `promo`, `newsRecap` |
| `block`, `Block`, `check`, `fill`, `sound`, `variable`, `standardFill`, `part`, `written`, `Catalog`, … | the contract of the blocks; `image`, `cover`, `point`, `scene3d`, `who` |
| `hookText`, `hookSize`, `readingScene`, `tooLong`, `bySource`, `captionProblems`, `slideThemes`, `coverMs`, `MAX_SLIDES`, `WIPE` | the text and caption rules (`WIPE`: how long the wipe of a cut lasts) |
| `project`, `postFolder`, `postFolders`, `slug`, `readJson`, `jsonLoads`, `joinPath`, `hostname` | the project and files as ReelForge reads them |
| `py`, `PyException`, `ModelsError` | Python's values and errors |

## Packaging

The one runtime dependency besides the sibling packages is jiti (MIT, pure JavaScript, no
native binaries). It writes no cache. The built-in block templates (`blocks/`) are files of the
package, read at run time: keep them next to `dist/` (in an Electron app, inside or outside the
asar archive alike).

## Tests

```sh
npm --prefix packages/forge ci
npm --prefix packages/forge test -- --project models
```

`test/golden.test.ts` replays every case of `contracts/models/golden/`; `test/loader.test.ts`
loads the TypeScript and JavaScript brand pack of `test/fixtures/pack`.
