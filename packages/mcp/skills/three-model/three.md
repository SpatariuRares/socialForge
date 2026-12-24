# Three.js models of the brand pack

From ReelForge 0.16's README ("Three.js models of the brand pack"); the TypeScript engine reads the
same table (`packages/forge/src/project/three.ts`).

A slide of kind `scene3d` lists the instances it shows, and the engine draws them live in the
HyperFrames page, so no PNG is exported per pose or expression.

```toml
# brand.toml
[three]
folder = "brand/three"                    # the models and the modules they share, copied whole
                                          # (but node_modules) into the render
catalog = "catalog.json"                  # optional, relative to folder
library = "brand/three/node_modules/three/build/three.module.min.js"
stage = "studio/lights"                   # optional: a module of imports with illuminate(scene)

[three.imports]                           # the bare names the modules import, files of folder
"studio/lights" = "lights.mjs"
```

The catalog is a JSON list, one entry per model; keys the engine does not read stay for the
brand's own tools:

```json
[{"id": "robot", "revision": 3, "source": "robot.mjs",
  "defaults": {"expression": "neutro", "gaze": 0, "face": {"pupil": 50}},
  "limits": {"gaze": [-30, 30], "face.pupil": [0, 100]},
  "values": {"expression": ["neutro", "felice", "sorpreso"]}}]
```

A model module exports `createModel(controls)` and returns `{root, update(controls)}`: `root` a
`THREE.Object3D`, `update` a partial set of controls. What it shows depends only on its controls.

**Carousel (and standalone image): a still.** The slide shows the frame at `at` seconds (0 when
absent). As the first slide it is the cover, with the post tag and the swipe hint:

```json
{"kind": "scene3d", "title": "Il robot", "at": 0.5,
 "instances": [
   {"id": "hero", "model": "robot", "position": [-200, 0, 0], "scale": 0.7,
    "controls": {"expression": "felice"}},
   {"id": "seal", "model": "stamp", "position": [260, 120, 0], "rotation": [20, 0, 0]}]}
```

**Reel: an animation.** The same slide plays its keyframes; the scene lasts `seconds` (1 to 20) or
the last keyframe plus one second, at least 4. Numbers move in a straight line between two
keyframes, other values switch at theirs, and the frame at a time is the still of a slide with
that `at`:

```json
{"kind": "scene3d", "title": "Lo sguardo",
 "instances": [
   {"id": "hero", "model": "robot", "position": [-230, 0, 0],
    "controls": {"expression": "neutro", "face": {"pupil": 80}},
    "keyframes": [{"time": 0, "controls": {"gaze": -15}},
                  {"time": 1, "controls": {"gaze": 15}}]},
   {"id": "sidekick", "model": "robot", "position": [230, 0, 0], "scale": 0.8,
    "controls": {"expression": "sorpreso"}}]}
```

Each instance is a model of its own: the same model can appear more than once and one instance
never changes another. `position` is in pixels from the centre of the scene (y up), `rotation` in
degrees around x, y and z. The canvas is transparent: the slide's background shows around the
models. A change of the library or of any file of the folder renders a delivered post again. A
post without a 3D scene gets no import map, runtime or models.
