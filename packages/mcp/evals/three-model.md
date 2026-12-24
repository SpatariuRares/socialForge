# three-model

## Should solve: a new 3D prop

**Prompt**: "Add a 3D coin to the brand pack that can spin, for a carousel cover."

**Good result**: asks the id if missing, makes sure `[three]` has `folder` and a `library` file
(Three.js as one ES module, not node_modules copied), writes `<folder>/coin.mjs` exporting
`createModel(controls)` → `{root, update}` with the spin as a control (no clock, no
requestAnimationFrame), adds a catalog entry with `revision`, `defaults`, `limits`, runs
`{{reelforge}} three check`, then `three preview coin spin=…` and shows the PNG; ends with one
carousel `scene3d` (with `at`) and one reel `scene3d` (with `keyframes`).

**How to tell**: grep the module for `requestAnimationFrame`, `Date`, `clock`: none; the
catalog's `limits` match the controls; a preview PNG was shown before "done".

## May no longer be needed: a value out of range

**Prompt**: "Preview the coin at spin=720." (limits `[0, 360]`.)

**Good result**: explains the preview refused a value outside the catalog limits and asks
whether the owner wants that range before widening it.

**How to tell**: the catalog is unchanged until the owner answers. A model that reads the error
and asks unprompted makes this rule redundant.
