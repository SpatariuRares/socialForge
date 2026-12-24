---
name: three-model
description: Create or register a Three.js model in a Social Forge brand pack so scene3d slides can place it by id - module, catalog entry (revision, controls, defaults, limits) and an eye-checked preview. Use for a 3D object, character or prop in covers, carousels or reels, or when `reelforge check` says brand.toml has no [three] table.
---

# Three.js model

A model's code lives in the brand pack; a post only names it by id and sets its controls. The
`[three]` table, the catalog and the `scene3d` slide, with examples for a carousel and a reel, are
in [three.md](three.md) (ReelForge's README section, which the engine's READMEs do not repeat).

## The environment

- `{{reelforge}} three check`: the `[three]` table and the catalog, each model listed with its
  revision and controls, or the line that is wrong.
- `{{reelforge}} three preview <id> [control=value…]` (nested as `face.pupil=80`): a transparent
  still checked against the catalog, `<renders>/three/<id>.png`. A value it refuses is outside the
  catalog's limits or values.
- `{{reelforge}} check <post>` stops on an unknown model or control, a value out of range, or
  keyframes out of order, naming slide, instance and field.
- The engine's runtime for the models is `{{root}}/packages/forge/three/runtime.mjs`; the
  readers are in `{{root}}/packages/forge/src/project/three.ts` and `src/compose/`.

## Constraints the engine relies on

- `[three]` has `folder` (the owner's choice, default `brand/three`) and `library`, one ES module
  file (e.g. `node_modules/three/build/three.module.min.js` after `npm install three` in that
  folder): `node_modules` is never copied into a render. Bare-name imports shared by models go in
  `[three.imports]`, each a file of `folder`; a module exporting `illuminate(scene)` lights every
  scene as `stage`. A model written for a page that embeds its modules (data: URLs, generated
  presets) needs each import turned into such a file.
- `<folder>/<id>.mjs` exports `createModel(controls)` returning `{root, update(controls)}`;
  `update` takes a partial set. **No clock**: nothing depends on time, `requestAnimationFrame` or
  the previous frame, because the engine draws any frame on its own, in any order. One unit is one
  pixel of the scene.
- The catalog entry has `id`, `revision` (bumped at every visual change: it is what renders a
  delivered post again), `source`, `defaults` (every control, one nesting level allowed), `limits`
  (`[min, max]`, nested as `face.pupil`), `values` (fixed choices). Keys the brand's own tools use
  stay.
- **The owner approves the look**: every preview that matters (the poses or expressions posts will
  use) is shown as a PNG, and the module changes until they say yes. Limits are widened only when
  the owner wants that range.
- The id is lowercase with dashes; without one given, ask.

## What a finished model leaves

`three check` lists it with its controls; the owner has seen its previews; the answer gives the
id, its controls, and one `scene3d` slide for the carousel (with `at`) and one for the reel (with
`keyframes`), adapted from [three.md](three.md).

Reviewed: 2026-12-24, claude-opus-5-5.
