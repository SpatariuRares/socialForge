"""Writes the golden cases of contracts/models from ReelForge, the oracle of the port.

Run it from a ReelForge checkout at the commit named in contracts/models/README.md:

    uv run python <socialForge>/contracts/models/golden/generate.py

Each case is a small project written into a temporary folder, read in process by the engine
(its caches cleared between cases): `compose.json` composes a post with `content.composed` and
asks its model for the carousel, the reel and their lengths; `blocks.json` asks each built-in
block for its description, its templates, its checks, its fill and its lengths; `library.json`
calls the shared text and caption rules; `loader.json` loads brand pack models and blocks and
keeps what loaded or the error. The temporary root becomes `<ROOT>`. A brand pack module of a
case comes in both languages: `python` for this script, `typescript` for the tests of
packages/forge/src/models, which never run this.
"""

import base64
import dataclasses
import importlib.metadata
import json
import os
import sys
import tempfile
from pathlib import Path

from reelforge import assets, blocks, brand, brand_texts, config, content, rules, texts
from reelforge import models as models_module
from reelforge.blocks import CATALOG, Check, Fill

EXPECTED = "0.16.0"
HERE = Path(__file__).resolve().parent
ENGINE = Path(config.__file__).resolve().parents[2]
FIXTURE = ENGINE / "tests" / "fixture" / "brand"
EXAMPLES = ENGINE / "examples"

# ---------------------------------------------------------------------------------------------
# Projects


def tree(folder: Path, prefix: str) -> dict:
    """The files of `folder` (no caches), by path under `prefix`, text or base64."""
    found = {}
    for path in sorted(folder.rglob("*")):
        if path.is_dir() or "__pycache__" in path.parts:
            continue
        data = path.read_bytes()
        name = f"{prefix}/{path.relative_to(folder).as_posix()}"
        try:
            found[name] = data.decode()
        except UnicodeDecodeError:
            found[name] = {"base64": base64.b64encode(data).decode()}
    return found


CONFIG = """\
[folders]
content = "content"
renders = "out"
examples = "examples"
brand = "brand"

[states]
drafts = "drafts"
approved = "approved"
published = "published"

[page]
type = "{page_type}"
language = "{language}"
{formats}
"""


def config_text(language: str = "it", formats: str = "", page_type: str = "educational") -> str:
    line = f"formats = {formats}" if formats else ""
    return CONFIG.format(language=language, formats=line, page_type=page_type)


def fixture(language: str = "it", extra: str = "", formats: str = "", replace: dict | None = None,
            page_type: str = "educational") -> dict:
    """The test brand pack of the engine (tests/fixture/brand) under brand/, with its presenter,
    its closing block and its model «scheda» (the default one), plus `extra` TOML."""
    files = tree(FIXTURE, "brand")
    text = files["brand/brand.toml"].replace("tests/fixture/brand", "brand") + extra
    for old, new in (replace or {}).items():
        text = text.replace(old, new)
    files["brand/brand.toml"] = text
    files["reelforge.toml"] = config_text(language, formats, page_type)
    return files


PLAIN = """\
[identity]
name = "Plain"

[style]
tokens = "brand/tokens.css"

[style.fonts.display]
family = "Plain Display"
file = "brand/display.woff2"
weight = "700"

[style.fonts.body]
family = "Plain Body"
file = "brand/body.woff2"
weight = "400"

[texts]
hashtags = ["#plain"]
closing = "See you."
emoji = {emoji}
avoid = ["financial freedom"]
voice = "voice.md"
"""


def plain(language: str = "en", extra: str = "", emoji: str = "true", formats: str = "",
          files: dict | None = None) -> dict:
    """A brand pack with no presenter, no mark, no closing, no blocks or models of its own."""
    found = {
        "reelforge.toml": config_text(language, formats),
        "brand/brand.toml": PLAIN.format(emoji=emoji) + extra,
        "brand/voice.md": "# Voice\n",
        "brand/tokens.css": ":root {}\n",
        "brand/display.woff2": "font",
        "brand/body.woff2": "font",
    }
    return found | (files or {})


def example() -> dict:
    """The example brand pack of the engine (examples/brand), in English."""
    files = tree(EXAMPLES / "brand", "brand")
    files["reelforge.toml"] = config_text("en")
    return files


THREE = """
[three]
folder = "brand/three"
library = "brand/three/lib/three.module.min.js"
stage = "studio/lights"

[three.imports]
"studio/lights" = "lights.mjs"
"""
ROBOT = {
    "id": "robot",
    "revision": 3,
    "label": "Robot",
    "source": "robot.mjs",
    "defaults": {"expression": "neutro", "gaze": 0, "antenna": True, "face": {"pupil": 50}},
    "limits": {"gaze": [-30, 30], "face.pupil": [0, 100]},
    "values": {"expression": ["neutro", "felice", "sorpreso"]},
}
STAMP = {"id": "stamp", "revision": "r1", "source": "stamp.mjs", "defaults": {"inked": False}}
THREE_FILES = {
    "brand/three/lib/three.module.min.js": "export const REVISION = '170'\n",
    "brand/three/node_modules/three/package.json": "{}",
    "brand/three/robot.mjs": "// robot.mjs\n",
    "brand/three/stamp.mjs": "// stamp.mjs\n",
    "brand/three/lights.mjs": "// lights.mjs\n",
    "brand/three/catalog.json": json.dumps([ROBOT, STAMP]),
}
LAYOUTS = """
[layouts.point]
split = { needs = ["image"] }
duo = { needs = ["text", "caption"] }

[layouts.list]
grid = {}
"""
VARIETY = """
[variety]
compositions = 3
"""


def three_fixture(extra: str = "") -> dict:
    return fixture(extra=THREE + LAYOUTS + extra) | THREE_FILES


# ---------------------------------------------------------------------------------------------
# Running the oracle


def clear() -> None:
    config.project.cache_clear()
    brand.current.cache_clear()
    brand_texts.project.cache_clear()
    blocks._pack_blocks.cache_clear()
    blocks._checked_pack_blocks.cache_clear()
    models_module._pack_models.cache_clear()


class Scratch:
    def __init__(self, top: Path) -> None:
        self.top = top
        self.count = 0

    def root(self, files: dict) -> Path:
        self.count += 1
        root = (self.top / f"case-{self.count}").resolve()
        for name, data in files.items():
            path = root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            if isinstance(data, dict):
                path.write_bytes(base64.b64decode(data["base64"]))
            else:
                path.write_bytes(data.encode())
        os.chdir(root)
        clear()
        return root


def shown(value: object, root: Path) -> object:
    """A value of the engine as JSON: paths and texts from <ROOT>, mappings as objects (in their
    order), tuples as lists, dataclasses by field."""
    if isinstance(value, Path):
        return str(value).replace(str(root), "<ROOT>")
    if isinstance(value, str):
        return value.replace(str(root), "<ROOT>")
    if dataclasses.is_dataclass(value) and not isinstance(value, type):
        return {f.name: shown(getattr(value, f.name), root) for f in dataclasses.fields(value)
                if not callable(getattr(value, f.name))}
    if hasattr(value, "items"):
        return {str(key): shown(item, root) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [shown(item, root) for item in value]
    return value


def outcome(work, root: Path) -> dict:
    """{"value": …} or {"error": {"type", "message"}}: a stop is a SystemExit with its line."""
    try:
        return {"value": shown(work(), root)}
    except SystemExit as stop:
        return {"error": {"type": "SystemExit", "message": shown(str(stop.code), root)}}
    except Exception as error:  # noqa: BLE001 - every error of the engine is a case
        return {"error": {"type": type(error).__name__, "message": shown(str(error), root)}}


def dumped(value: object) -> str:
    return json.dumps(value, ensure_ascii=False, indent=2)


# ---------------------------------------------------------------------------------------------
# compose.json


def post_files(cf: str, copy: object, facts: object = None, state: str = "drafts",
               extra: dict | None = None) -> dict:
    """copy.json (text as given, or a value dumped), facts.json and the post's other files."""
    folder = f"content/{state}/{cf}" if state else f"content/{cf}"
    found = {f"{folder}/copy.json": copy if isinstance(copy, str) else dumped(copy)}
    if facts is not None:
        found[f"{folder}/facts.json"] = facts if isinstance(facts, str) else dumped(facts)
    for name, data in (extra or {}).items():
        found[f"{folder}/{name}"] = data
    return found


# The projects of the cases, by name: a case names its project and adds its post files.
TABLE: dict[str, dict] = {}


def project_name(project: dict) -> str:
    for name, files in TABLE.items():
        if files == project:
            return name
    name = f"project-{len(TABLE) + 1}"
    TABLE[name] = project
    return name


def compose_case(scratch: Scratch, case: str, project: dict, cf: str, copy: object,
                 facts: object = None, state: str = "drafts", extra: dict | None = None) -> dict:
    own = post_files(cf, copy, facts, state, extra)
    files = project | own
    root = scratch.root(files)
    try:
        copied = json.loads((root / (f"content/{state}/{cf}" if state else f"content/{cf}")
                             / "copy.json").read_text())
    except json.JSONDecodeError:
        copied = None
    found = {"case": case, "project": project_name(project), "files": own, "cf": cf}
    composed = outcome(lambda: content.composed(cf), root)
    post = None
    if "value" in composed:
        post = content.composed(cf)
    source = post if post is not None else copied
    expected = {"composed": composed}
    if copied is not None:
        expected["model"] = outcome(lambda: models_module.model_of(copied).name, root)
    if "value" in expected.get("model", {}):
        model = models_module.model_of(copied)
        expected["carousel"] = outcome(lambda: model.carousel(source), root)
        expected["reel"] = outcome(lambda: model.reel(source), root)
        expected["reel_seconds"] = outcome(lambda: model.reel_seconds(source), root)
        expected["image_slide"] = outcome(lambda: model.image_slide(source), root)
        expected["first_scene"] = outcome(lambda: model.first_scene(copied), root)
    expected["shortest_first_scene"] = outcome(lambda: content.first_scene(None), root)
    found["expected"] = expected
    return found


PNG = {"base64": base64.b64encode(
    bytes.fromhex("89504e470d0a1a0a0000000d4948445200000001000000010806000000"
                  "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082")
).decode()}
RESEARCH = [{"url": "https://www.dati.example/stock-option",
             "fact": "Le startup con un piano di stock option sono 1.200"}]


def explainer(**changes: object) -> dict:
    copy = json.loads((ENGINE / "src/reelforge/examples/explainer/copy.json").read_text())
    for key, value in changes.items():
        if value is None:
            copy.pop(key, None)
        else:
            copy[key] = value
    return copy


def slides_with(*slides: dict) -> list[dict]:
    return list(slides)


TEXT_SLIDE = {"tag": "Equity", "title": "Un pezzo", "text": "Una quota della società.", "pose": "spiega"}


def compose_cases(scratch: Scratch) -> list[dict]:
    found = []

    def add(case: str, project: dict, copy: object, facts: object = None, **options) -> None:
        cf = options.pop("cf", "post")
        found.append(compose_case(scratch, case, project, cf, copy, facts, **options))

    engine_example = {"figura.png": PNG}
    facts = {"research": RESEARCH}
    # The examples of the engine.
    add("example explainer", fixture(), explainer(), facts, extra=engine_example)
    add("example explainer in English", fixture("en"), explainer(), facts, extra=engine_example)
    add("example explainer, no facts.json", fixture(), explainer(), None, extra=engine_example)
    example_facts = json.loads((EXAMPLES / "facts/facts.json").read_text())
    for name in ("compound-interest", "week-in-review"):
        copy = (EXAMPLES / f"posts/{name}/copy.json").read_text()
        add(f"example {name}", example(), copy, example_facts[name], cf=name)
        add(f"example {name} with the fixture brand pack", fixture("en"), copy,
            example_facts[name], cf=name)
    scheda = (FIXTURE / "esempi/scheda/copy.json").read_text()
    scheda_files = {"foto.png": PNG}
    scheda_facts = (FIXTURE / "esempi/scheda/facts.json").read_text()
    add("example scheda (the default model)", fixture(), scheda, scheda_facts, extra=scheda_files)
    add("example scheda, in examples/", fixture(), scheda, scheda_facts, state="",
        extra=scheda_files)

    # require: the fields of each model.
    for field in ("name", "hook", "emoji", "slides", "caption", "reel_seconds"):
        add(f"explainer without {field}", fixture(), explainer(**{field: None}), facts,
            extra=engine_example)
    add("explainer, several missing", fixture(), explainer(name="", hook=None, caption=""), facts)
    add("explainer carousel only, no reel_seconds", fixture(),
        explainer(reel_seconds=None, formats=["carousel"]), facts, extra=engine_example)
    add("explainer with formats not a list (counts as a reel)", fixture(),
        explainer(reel_seconds=None, formats="reel"), facts, extra=engine_example)
    add("explainer with formats image", fixture(), explainer(formats=["image"]), facts,
        extra=engine_example)
    add("explainer, page formats carousel", fixture(formats='["carousel"]'),
        explainer(reel_seconds=None), facts, extra=engine_example)
    add("explainer, reel too long", fixture(), explainer(reel_seconds=10), facts,
        extra=engine_example)
    add("explainer, reel_seconds a float", fixture(), explainer(reel_seconds=40.0), facts,
        extra=engine_example)
    add("explainer, reel_seconds a float too short", fixture(), explainer(reel_seconds=12.5),
        facts, extra=engine_example)
    add("explainer, reel_seconds a string", fixture(), explainer(reel_seconds="40"), facts,
        extra=engine_example)
    add("explainer, image not beside copy.json", fixture(), explainer(), facts)

    # The slides of an explainer: kinds.
    point = dict(TEXT_SLIDE)
    add("explainer, kind unknown", fixture(), explainer(slides=[point | {"kind": "fact"}]), facts)
    add("explainer, kind renamed", fixture(), explainer(slides=[point | {"kind": "punto"}]),
        facts)
    add("explainer, kind a list", fixture(), explainer(slides=[point | {"kind": ["point"]}]),
        facts)
    add("explainer, kind a number", fixture(), explainer(slides=[point | {"kind": 3}]), facts)
    add("explainer, one text slide", fixture(), explainer(slides=[point]), facts)
    add("explainer, no closing in the pack", fixture(replace={'closing = "closing"\n': ""}),
        explainer(slides=[point]), facts)
    add("explainer, without a presenter", plain(),
        explainer(slides=[{"tag": "A tag", "title": "A title", "text": "Some text."}]), facts)
    add("explainer, pose without a presenter", plain(), explainer(slides=[point]), facts)

    # The point block.
    def p(case: str, slide: dict, project: dict | None = None, extra: dict | None = None,
          previous: dict | None = None) -> None:
        slides = [previous, slide] if previous else [slide]
        add(f"point: {case}", project or fixture(), explainer(slides=slides), facts,
            extra=extra)

    p("no tag, title, pose", {"text": "Solo testo."})
    p("two contents", point | {"items": [["⏳", "Uno"]]})
    p("no content", {"tag": "T", "title": "Titolo", "pose": "spiega"})
    p("value without label and source", {"tag": "T", "title": "Tit", "value": "12",
                                         "pose": "spiega"})
    p("value too long", {"tag": "T", "title": "Tit", "value": "1.200.000",
                         "label": "startup", "source": RESEARCH[0]["url"], "pose": "spiega"})
    p("figure 1.200 with its source", {"tag": "T", "title": "Tit", "value": "1.200",
                                       "label": "startup", "source": RESEARCH[0]["url"],
                                       "pose": "spiega"})
    p("source not in the research", {"tag": "T", "title": "Tit", "value": "1.200",
                                     "label": "x", "source": "https://other.example/",
                                     "pose": "spiega"})
    p("figures not in the research", point | {"text": "Sono 37 e 4,5 su 2.000."})
    p("too many words", point | {"tag": "Uno due tre quattro", "title": "a b c d e f g",
                                 "caption": " ".join(["w"] * 13)})
    p("cannot be read in 9 seconds", point | {"text": " ".join(["parola"] * 25),
                                              "title": "a b c d e f"})
    p("reading time rounds to even", point | {"text": " ".join(["parola"] * 15)})
    p("pose of the cover", point | {"pose": "ciao"})
    p("pose unknown", point | {"pose": "balla"})
    p("pose a number", point | {"pose": 4})
    p("same pose as the slide before", point, previous=point)
    p("an expression (bust)", point | {"pose": "sorride"})
    p("presenter not a bool", point | {"presenter": "no"})
    p("presenter false, no pose needed", {"tag": "T", "title": "Tit", "text": "Testo.",
                                          "presenter": False})
    p("side wrong", point | {"side": "sopra"})
    p("side sinistra", point | {"side": "sinistra"})
    p("image_has_presenter without image", point | {"image_has_presenter": True})
    p("image_has_presenter with the presenter", {"tag": "T", "title": "Tit",
                                                 "image": "figura.png", "pose": "spiega",
                                                 "image_has_presenter": True},
      extra=engine_example)
    p("image not a file name", {"tag": "T", "title": "Tit", "image": "../figura.png",
                                "pose": "spiega"})
    p("image a gif in a point", {"tag": "T", "title": "Tit", "image": "figura.gif",
                                 "pose": "spiega"})
    p("image with caption", {"tag": "T", "title": "Tit", "image": "figura.png",
                             "caption": "Una didascalia", "pose": "spiega"}, extra=engine_example)
    p("items with 9 words", point | {"text": None} if False else
      {"tag": "T", "title": "Tit", "items": [["1", "a b c d e f g h i"]], "pose": "spiega"})
    p("layout without layouts in the brand pack", point | {"layout": "split"})
    p("layout unknown", point | {"layout": "nope"}, project=three_fixture())
    p("layout needs a field", point | {"layout": "split"}, project=three_fixture())
    p("layout duo with caption", point | {"layout": "duo", "caption": "Didascalia"},
      project=three_fixture())
    p("layout a list", point | {"layout": ["duo"]}, project=three_fixture())
    p("theme unknown on a point", point | {"theme": "rosso"})

    # Variety.
    add("variety: too few compositions", fixture(extra=VARIETY),
        explainer(slides=[point, point | {"pose": "indica"}]), facts)
    add("variety: enough with layouts", three_fixture(VARIETY),
        explainer(slides=[point, point | {"pose": "indica", "layout": "duo", "caption": "Cap"},
                          point | {"pose": "pensa", "items": [["1", "Uno"]], "text": None}
                          if False else {"tag": "T", "title": "Tit", "pose": "pensa",
                                         "items": [["1", "Uno"], ["2", "Due"]]}]), facts)
    add("variety: reel only", fixture(extra=VARIETY), explainer(slides=[point], formats=["reel"]),
        facts)

    # The image block, as the cover and in the middle.
    image = {"kind": "image", "image": "figura.png", "title": "Una figura"}
    add("image cover", fixture(), explainer(slides=[image, point]), facts, extra=engine_example)
    add("image cover animated", fixture(),
        explainer(slides=[image | {"image": "figura.gif"}, point]), facts,
        extra={"figura.gif": PNG})
    add("image: title too long", fixture(),
        explainer(slides=[image | {"title": "Un titolo molto lungo"}]), facts,
        extra=engine_example)
    add("image: extra fields", fixture(),
        explainer(slides=[image | {"text": "x", "pose": "spiega"}]), facts, extra=engine_example)
    add("image: missing image and title", fixture(), explainer(slides=[{"kind": "image"}]), facts)
    add("image: wrong suffix", fixture(), explainer(slides=[image | {"image": "figura.svg"}]),
        facts)
    add("image: figure in the title", fixture(),
        explainer(slides=[image | {"title": "Sono 1.200", "tag": "Tre"}]), facts,
        extra=engine_example)
    add("image: title a number", fixture(), explainer(slides=[image | {"title": 12}]), facts)

    # The 3D scene.
    scene = {
        "kind": "scene3d", "title": "Il robot", "at": 0.5,
        "instances": [
            {"id": "hero", "model": "robot", "position": [-200, 0, 0],
             "controls": {"expression": "neutro", "face": {"pupil": 80}},
             "keyframes": [{"time": 0, "controls": {"gaze": -15}},
                           {"time": 1.5, "controls": {"gaze": 15}}]},
            {"id": "sidekick", "model": "robot", "scale": 0.8,
             "controls": {"expression": "felice"}},
            {"id": "seal", "model": "stamp", "rotation": [0, 30, 0]},
        ],
    }
    add("scene3d without [three]", fixture(), explainer(slides=[point, scene]), facts)
    add("scene3d ok", three_fixture(), explainer(slides=[point, scene]), facts)
    add("scene3d as the cover", three_fixture(), explainer(slides=[scene, point]), facts)
    add("scene3d with seconds", three_fixture(), explainer(slides=[point, scene | {"seconds": 6}]),
        facts)
    add("scene3d with float seconds", three_fixture(),
        explainer(slides=[point, scene | {"seconds": 6.5}], reel_seconds=21), facts)
    bad_scene = {
        "kind": "scene3d", "title": "Un titolo davvero troppo lungo", "at": -1, "seconds": 30,
        "colour": "red",
        "instances": [
            "robot",
            {"id": "Hero"},
            {"id": "a", "model": "robot", "position": [1, 2], "rotation": "x", "scale": 0,
             "extra": 1, "controls": {"gaze": 99, "expression": "arrabbiato", "nose": 1,
                                      "antenna": "yes"},
             "keyframes": [{"time": 1, "controls": {}}, {"time": 0.5, "controls": {}},
                           {"time": -1, "controls": {}}, {"time": 2}, "x"]},
            {"id": "a", "model": "robot"},
            {"id": "b", "model": "ufo"},
            {"id": "c", "model": "stamp", "keyframes": "no"},
        ],
    }
    add("scene3d with every problem", three_fixture(), explainer(slides=[point, bad_scene]), facts)
    add("scene3d without instances", three_fixture(),
        explainer(slides=[point, {"kind": "scene3d", "at": "x", "seconds": True}]), facts)
    add("scene3d with too many instances", three_fixture(),
        explainer(slides=[point, {"kind": "scene3d", "instances": [
            {"id": f"i{n}", "model": "stamp"} for n in range(9)]}]), facts)
    add("scene3d with a model list", three_fixture(),
        explainer(slides=[point, {"kind": "scene3d", "instances": [
            {"id": "x", "model": ["robot"]}]}]), facts)

    # The caption.
    add("caption empty", fixture(), explainer(caption="   "), facts, extra=engine_example)
    add("caption with a phrase to avoid", fixture(),
        explainer(caption="Una Frase da non dire qui"), facts, extra=engine_example)
    add("caption with emoji, brand pack without", plain(emoji="false"),
        explainer(slides=[{"tag": "A", "title": "B", "text": "C."}], caption="Hi 📈✨ there ☀️"),
        facts)
    add("caption too long", fixture(), explainer(caption="x" * 2201), facts, extra=engine_example)
    add("caption with too many hashtags", fixture(),
        explainer(caption=" ".join(f"#tag{n}" for n in range(31))), facts, extra=engine_example)
    add("caption a number", fixture(), explainer(caption=5), facts, extra=engine_example)
    inspiration = {"research": RESEARCH, "inspiration": [
        {"url": "https://video.example/reel", "author": "Mario Rossi"},
        {"url": "https://www.dati.example/stock-option"},
        {"author": "Senza url"},
        "a string",
    ]}
    add("caption naming an inspiration", fixture(),
        explainer(caption="Visto da mario rossi su https://VIDEO.example/reel"), inspiration,
        extra=engine_example)
    add("inspiration not a list", fixture(), explainer(),
        {"research": RESEARCH, "inspiration": "x"}, extra=engine_example)
    add("slide citing an inspiration", fixture(),
        explainer(slides=[{"tag": "T", "title": "Tit", "value": "1.200", "label": "x",
                           "source": "https://video.example/reel", "pose": "spiega"}]),
        {"research": RESEARCH + [{"url": "https://video.example/reel", "fact": "1.200"}],
         "inspiration": [{"url": "https://video.example/reel"}]})

    # Wrong types and broken files.
    add("copy.json: slides a string", fixture(), explainer(slides="abc"), facts)
    add("copy.json: slides a number", fixture(), explainer(slides=3), facts)
    add("copy.json: slides an object", fixture(), explainer(slides={"a": 1}), facts)
    add("copy.json: a slide a string", fixture(), explainer(slides=["slide"]), facts)
    add("copy.json: hook a number", fixture(), explainer(hook=7), facts, extra=engine_example)
    add("copy.json: title a number", fixture(), explainer(slides=[point | {"title": 3}]), facts)
    add("copy.json: items not pairs", fixture(),
        explainer(slides=[{"tag": "T", "title": "Tit", "items": [["a", "b", "c"]],
                           "pose": "spiega"}]), facts)
    add("copy.json: items rows numbers", fixture(),
        explainer(slides=[{"tag": "T", "title": "Tit", "items": [["a", 5]], "pose": "spiega"}]),
        facts)
    add("copy.json: value a number", fixture(),
        explainer(slides=[{"tag": "T", "title": "Tit", "value": 1200, "label": "x",
                           "source": RESEARCH[0]["url"], "pose": "spiega"}]), facts)
    add("copy.json: not JSON", fixture(), '{"format": "explainer",', facts)
    add("copy.json: a list", fixture(), "[1, 2]", facts)
    add("copy.json: integers and floats kept", fixture(),
        explainer(slides=[point | {"weight": 1.0, "count": 2, "ratio": 0.1, "big": 1e20,
                                   "nested": {"a": [1.5, 2, None, True]}}]), facts)
    add("facts.json: not JSON", fixture(), explainer(), "{", extra=engine_example)
    add("facts.json: a list", fixture(), explainer(), "[]", extra=engine_example)
    add("facts.json: research without url", fixture(), explainer(), {"research": [{"fact": "x"}]},
        extra=engine_example)
    add("facts.json: research a string", fixture(), explainer(), {"research": "abc"},
        extra=engine_example)
    add("facts.json: two facts of one page", fixture(),
        explainer(slides=[{"tag": "T", "title": "Tit", "value": "37", "label": "x",
                           "source": RESEARCH[0]["url"], "pose": "spiega"}]),
        {"research": RESEARCH + [{"url": RESEARCH[0]["url"], "fact": "e 37 in più"}]})
    add("facts.json: a null url", fixture(),
        explainer(slides=[point | {"text": "Sono 42."}]),
        {"research": [{"url": None, "fact": "42"}]})

    # The meme.
    meme = {"format": "meme", "name": "Il meme", "setup": "Quando il vesting", "hook": "Ops 😅",
            "image": "meme.png", "caption": "Un meme."}
    add("meme ok", fixture(), meme, None, extra={"meme.png": PNG})
    add("meme without the picture", fixture(), meme)
    for field in ("setup", "image", "caption"):
        add(f"meme without {field}", fixture(), meme | {field: ""})
    add("meme with a long setup", fixture(), meme | {"setup": "Quando il vesting dura anni"},
        None, extra={"meme.png": PNG})
    add("meme with a bad picture", fixture(), meme | {"image": "meme.txt"})
    add("meme with a figure in the setup", fixture(), meme | {"setup": "Quando 37"}, None,
        extra={"meme.png": PNG})
    add("meme with an empty caption", fixture(), meme | {"caption": " "}, None,
        extra={"meme.png": PNG})
    add("meme without closing", fixture(replace={'closing = "closing"\n': ""}), meme, None,
        extra={"meme.png": PNG})

    # The news recap.
    week = json.loads((EXAMPLES / "posts/week-in-review/copy.json").read_text())
    week_facts = example_facts["week-in-review"]
    add("news: not a list", example(), week | {"news": {"a": 1}}, week_facts)
    add("news: two items", example(), week | {"news": week["news"][:2]}, week_facts)
    add("news: six items", example(), week | {"news": week["news"] * 2}, week_facts)
    add("news: bad items", example(),
        week | {"news": ["x", {"headline": "H"}, {"headline": "H", "line": "L", "source": 5}]},
        week_facts)
    add("news: an item with its tag and kind", example(),
        week | {"news": [week["news"][0] | {"tag": None, "kind": "image"}] + week["news"][1:]},
        week_facts)
    add("news: source not in the research", example(),
        week | {"news": [week["news"][0] | {"source": "https://elsewhere.example/x"}]
                + week["news"][1:]}, week_facts)
    add("news: without caption", example(), week | {"caption": ""}, week_facts)

    # The promo.
    promo = {"format": "promo", "name": "Offerta", "hook": "Un'offerta? 🎁", "emoji": "🎁",
             "reel_seconds": 30, "caption": "Promo.",
             "offer": {"tag": "Offerta", "title": "Tre mesi gratis", "text": "Prova gratis.",
                       "pose": "spiega"},
             "proof": {"tag": "Prova", "title": "Quante sono", "value": "1.200",
                       "label": "startup", "source": RESEARCH[0]["url"], "pose": "indica"},
             "cta": {"tag": "Ora", "title": "Scrivici", "text": "Scrivici oggi.",
                     "pose": "presenta"}}
    add("promo ok", fixture(), promo, facts)
    add("promo with a part not an object", fixture(), promo | {"cta": "Scrivici"}, facts)
    add("promo without offer", fixture(), promo | {"offer": None}, facts)
    add("promo too long", fixture(), promo | {"reel_seconds": 5}, facts)

    # The model of a post without format, and the card (scheda).
    add("no format: the default model of the brand pack", fixture(),
        {"hook": "Ciao", "emoji": "💡", "what": "Fa lampade.", "slides": [{"kind": "who"}]},
        {"name": "Lumen", "site": "https://www.lumen.example/", "research": []})
    add("no format: a renamed default model", fixture(
        replace={'default = "scheda"': 'default = "spiegazione"'}), {"hook": "x"})
    add("no format: a missing default model", fixture(
        replace={'default = "scheda"': 'default = "nessuno"'}), {"hook": "x"})
    add("no format: the preset model", plain(), {"name": "x"})
    add("no format: the news-recap preset", plain() | {"reelforge.toml": config_text(
        "en", page_type="news-recap")}, {"name": "x"})
    add("unknown format: the default model", fixture(), {"format": "carosello", "hook": "x"})
    add("format a list", fixture(), {"format": ["explainer"], "hook": "x"})
    card = json.loads(scheda)
    lumen = json.loads(scheda_facts)
    add("scheda: every problem", fixture(), card | {"slides": [
        {"kind": "number", "value": "1234567", "label": "x", "source": "https://www.lumen.example/"},
        {"kind": "list", "title": "T", "items": [["1", "a b c d e f g h i"]]},
        {"kind": "photo", "photo": 4},
        {"kind": "fact", "text": "Un fatto."},
        {"kind": "question"},
        {"kind": "who", "theme": "nero"},
        {"kind": "photo", "photo": 1, "theme": "viola"},
        {"kind": "punto"},
        {"kind": "number", "value": "12", "label": "x", "source": "https://www.lumen.example/"},
    ]}, lumen, extra=scheda_files)
    add("scheda: no photos", fixture(), card | {"slides": [{"kind": "photo", "photo": 1}]},
        lumen | {"photos": []})
    add("scheda: themes chosen around fixed ones", fixture(), card | {"slides": [
        {"kind": "question", "question": "Uno?"}, {"kind": "question", "question": "Due?"},
        {"kind": "who"}, {"kind": "fact", "text": "Fatto.", "source": "https://www.lumen.example/"},
        {"kind": "question", "question": "Tre?", "theme": "lime"},
        {"kind": "question", "question": "Quattro?"}]}, lumen)
    add("scheda: photo as a float", fixture(), card | {"slides": [{"kind": "photo", "photo": 1.0}]},
        lumen, extra=scheda_files)
    add("scheda: caption made from the facts", fixture(),
        card | {"slides": [{"kind": "who"}]}, lumen)
    add("scheda: no facts.json", fixture(), card)
    add("scheda: who lasts", fixture(), card | {"what": " ".join(["parola"] * 30)}, lumen,
        extra=scheda_files)
    return found


# ---------------------------------------------------------------------------------------------
# blocks.json


def describe(block, root: Path) -> dict:
    return {
        "name": block.name,
        "theme": block.theme,
        "themes": list(block.themes),
        "once": block.once,
        "opens": block.opens,
        "fields": list(block.fields),
        "words": dict(block.words),
        "variables": list(block.variables),
        "poses": list(block.poses),
        "sounds": [shown(sound, root) for sound in block.sounds],
        "has_check": block.check is not None,
        "has_seconds": block.seconds is not None,
        "formats": list(block.formats("hyperframes")),
        "folder": f"<BLOCKS>/{block.name}",
    }


PROJECTS = {
    "fixture": lambda: fixture(),
    "fixture-en": lambda: fixture("en"),
    "plain": lambda: plain(),
    "three": lambda: three_fixture(),
}


def block_cases(scratch: Scratch) -> dict:
    out = {"projects": {name: make() for name, make in PROJECTS.items()}, "describe": [],
           "parts": [], "check": [], "fill": [], "seconds": [], "offsets": []}
    names = sorted(blocks.ENGINE)
    for project in ("fixture", "plain"):
        root = scratch.root(PROJECTS[project]())
        for name in names:
            block = CATALOG[name]
            if project == "fixture":
                out["describe"].append(describe(block, root))
            for format in ("carousel", "reel"):
                for suffix in ("html", "css", "js", "json"):
                    if not (block.templates("hyperframes") / f"{format}.{suffix}").exists():
                        continue
                    if project == "plain" and suffix != "html":
                        continue
                    out["parts"].append({"project": project, "block": name, "format": format,
                                         "suffix": suffix,
                                         "expected": block.part("hyperframes", format, suffix)})

    research = RESEARCH + [{"url": "https://www.lumen.example/", "fact": "Lampade con 3 sensori"}]

    def check(project: str, name: str, slide: object, *, photos=(), previous=None, names=None,
              case: str = "") -> None:
        root = scratch.root(PROJECTS[project]())
        found = Check("slide 2 (x)", texts.by_source(research), list(photos), previous,
                      names or {})
        out["check"].append({
            "case": case or f"{name}: {json.dumps(slide, ensure_ascii=False)[:60]}",
            "project": project, "block": name, "slide": slide, "research": research,
            "photos": list(photos), "previous": previous, "names": names or {},
            "expected": outcome(lambda: CATALOG[name].problems_of(slide, found), root)})

    lumen = "https://www.lumen.example/"
    for slide in ({}, {"theme": "lime"}, {"theme": "rosso"}, {"layout": "x"}):
        for name in names:
            check("fixture", name, slide)
    check("fixture", "fact", {"text": "Ha 3 sensori", "source": lumen})
    check("fixture", "fact", {"text": "Ha 4 sensori", "source": lumen, "theme": "nero"})
    check("fixture", "fact", {"text": "Ha 3 sensori", "source": "https://x.example/"})
    check("fixture", "fact", {"text": " ".join(["w"] * 26), "source": lumen, "tag": "a b c d"})
    check("fixture", "number", {"value": "3", "label": "sensori", "source": lumen})
    check("fixture", "number", {"value": "1234567", "label": "sensori", "source": lumen})
    check("fixture", "number", {"value": 3, "label": "sensori", "source": lumen})
    check("fixture", "list", {"title": "T", "items": [["1", "a"], ["2", "b"], ["3", "c"]]})
    check("fixture", "list", {"title": "T", "items": [["1", "a"]] * 6})
    check("fixture", "list", {"title": "T", "items": [["1", "a b c d e f g h i"]] * 3})
    check("fixture", "list", {"title": "T", "items": "abc"})
    check("fixture", "list", {"title": "T", "items": 5})
    check("fixture", "photo", {"photo": 1}, photos=["a.jpg", "b.jpg"])
    check("fixture", "photo", {"photo": 3}, photos=["a.jpg", "b.jpg"])
    check("fixture", "photo", {"photo": True}, photos=["a.jpg"])
    check("fixture", "photo", {"photo": "1"}, photos=["a.jpg"])
    check("fixture", "photo", {"photo": 1})
    check("fixture", "photo", {"photo": 1, "theme": "lime"}, photos=["a.jpg"])
    check("fixture", "question", {"question": "Perché 3?"})
    check("fixture", "question", {"question": " ".join(["w"] * 15)})
    check("fixture", "who", {"theme": "chiaro"})
    check("fixture", "who", {"theme": "nero"})
    check("fixture", "cover", {"tag": "uno due tre quattro"})
    image = {"kind": "image", "image": "a.png", "title": "Titolo"}
    check("fixture", "image", image)
    check("fixture", "image", image | {"tag": "Tag"}, names={"title": "setup"},
          case="image with names")
    check("fixture", "image", {"kind": "image"}, names={"title": "setup"})
    check("fixture", "image", image | {"title": "Un titolo che è lungo"}, names={"title": "setup"})
    check("fixture", "image", image | {"image": "a.mp4", "caption": "x", "layout": "x"})
    check("fixture", "image", image | {"image": "dir/a.png"})
    check("fixture", "image", image | {"image": ".a.png"})
    check("fixture", "image", image | {"image": 5})
    point = dict(TEXT_SLIDE)
    check("fixture", "point", point)
    check("fixture", "point", point, previous=point)
    check("fixture", "point", point, previous={"pose": "indica"})
    check("fixture", "point", point | {"pose": "festeggia"})
    check("fixture", "point", point | {"text": "Sono 1.200 su 3"})
    check("plain", "point", point)
    check("plain", "point", {"tag": "T", "title": "Tit", "text": "x", "side": "destra",
                             "image_has_presenter": True})
    check("plain", "point", {"tag": "T", "title": "Tit", "image": "a.webp",
                             "image_has_presenter": True})
    check("three", "point", point | {"layout": "duo", "caption": "c"})
    check("three", "point", point | {"layout": "duo"})
    check("three", "list", {"title": "T", "items": [["1", "a"]] * 3, "layout": "grid"})
    check("three", "number", {"value": "3", "label": "x", "source": lumen, "layout": "grid"})
    check("three", "scene3d", {"kind": "scene3d", "title": "Ok", "instances": [
        {"id": "x", "model": "stamp", "controls": {"inked": True}}]})
    check("three", "scene3d", {"kind": "scene3d", "instances": [
        {"id": "x", "model": "robot", "keyframes": [{"time": 0, "controls": {"gaze": 1.5}},
                                                     {"time": 0, "controls": {"gaze": 2}}]}]})
    check("three", "scene3d", {"kind": "scene3d", "title": "Sono 1.200 e 7", "instances": [
        {"id": "x\n", "model": "stamp"}]})
    check("fixture", "scene3d", {"kind": "scene3d"})

    # fill: every block's templates, with slides that use what they show.
    def fill(project: str, name: str, format: str, slide: dict, post: dict | None = None,
             case: str = "", extra: dict | None = None) -> None:
        files = PROJECTS[project]() | (extra or {})
        root = scratch.root(files)
        stage = root / "stage"
        (stage / "assets").mkdir(parents=True)
        composed = post or {"name": "Officine Lumen", "photos": ["brand/esempi/scheda/foto.png"]}
        block = CATALOG[name]

        def work() -> dict:
            source = block.part("hyperframes", format, "html")
            written = block.written(source, slide, Fill(format, stage, composed))
            return {"html": written,
                    "assets": sorted(p.name for p in (stage / "assets").iterdir())}

        out["fill"].append({
            "case": case or f"{name} {format}", "project": project, "block": name,
            "format": format, "slide": slide, "post": composed, "files": extra or {},
            "expected": outcome(work, root)})

    for format in ("carousel", "reel"):
        fill("fixture", "cover", format, {"kind": "cover"})
        fill("fixture", "who", format, {"kind": "who", "theme": "chiaro"})
        fill("fixture", "point", format, point | {"kind": "point", "side": "destra",
                                                   "theme": "nero"})
        fill("fixture", "point", format, point | {"kind": "point", "side": "sinistra",
                                                   "pose": "sorride", "theme": "tenue"},
             case=f"point {format}, left, an expression")
        fill("plain", "point", format, {"kind": "point", "tag": "A", "title": "B",
                                        "items": [["1", "<one>"], ["2", "two & three"]],
                                        "theme": "chiaro"}, case=f"point {format} without her")
        fill("fixture", "point", format, {"kind": "point", "tag": "A", "title": "B",
                                          "value": "1.200", "label": "startup",
                                          "source": RESEARCH[0]["url"], "pose": "presenta",
                                          "presenter": False}, case=f"point {format}, a figure")
        fill("fixture", "point", format, {"kind": "point", "tag": "A", "title": "B",
                                          "image": "fig \"1\".png", "caption": "Una <b>",
                                          "pose": "spiega", "layout": "split"},
             case=f"point {format}, an illustration with a layout")
        fill("fixture", "image", format, image | {"theme": "nero"})
        fill("fixture", "image", format, image | {"cover": True, "theme": "lime"},
             post={"tag_hook": "Da sapere"}, case=f"image {format} as the cover")
        fill("fixture-en", "image", format, image | {"cover": True, "image": "a.gif"},
             post={}, case=f"image {format} as the cover, the default tag, animated")
        fill("three", "scene3d", format, {"kind": "scene3d", "title": "Il robot", "at": 0.5,
                                          "instances": [
                                              {"id": "hero", "model": "robot",
                                               "keyframes": [{"time": 1, "controls": {}}]},
                                              {"id": "seal", "model": "stamp",
                                               "position": [1.5, 2, 3]}]})
        fill("three", "scene3d", format, {"kind": "scene3d", "cover": True, "tag": "Tag",
                                          "instances": [{"id": "s", "model": "stamp"}]},
             case=f"scene3d {format} as the cover")
    fill("fixture", "fact", "carousel", {"kind": "fact", "text": "Un fatto <vero>.",
                                         "source": "https://WWW.Lumen.example:8080/x",
                                         "tag": "Lo sapevi?", "theme": "lime"})
    fill("fixture", "number", "carousel", {"kind": "number", "value": "3", "label": "sensori",
                                           "source": "https://www.lumen.example/"})
    for value in ("12", "123", "1234", "12345"):
        fill("fixture", "number", "carousel", {"kind": "number", "value": value, "label": "x",
                                               "source": "http://user@lumen.example/"},
             case=f"number of {len(value)} characters")
    fill("fixture", "list", "carousel", {"kind": "list", "title": "Perché", "tag": "In breve",
                                         "items": [["🔧", "Si monta"], ["🔋", "Consuma poco"]],
                                         "theme": "tenue"})
    fill("fixture", "question", "carousel", {"kind": "question", "question": "E se?",
                                             "theme": "nero"})
    fill("fixture", "photo", "carousel", {"kind": "photo", "photo": 1, "caption": "La bottega",
                                          "theme": "nero"})
    fill("fixture", "photo", "carousel", {"kind": "photo", "photo": 1},
         post={"photos": ["foto.webp"]}, extra={"foto.webp": PNG}, case="photo without caption")
    fill("plain", "who", "carousel", {"kind": "who", "layout": "a\"b"}, case="who without a mark")
    fill("fixture", "number", "carousel", {"kind": "number", "value": "3", "label": "x",
                                           "source": "lumen.example"},
         case="number with a source without host")
    fill("fixture", "point", "carousel", {"kind": "point", "tag": "A", "title": "B",
                                          "items": [["1"]], "pose": "spiega"},
         case="point with a row not a pair")

    for project, name, slide, post in (
        ("fixture", "cover", {}, {}),
        ("fixture", "image", {}, {}),
        ("fixture", "who", {}, {"name": "Officine Lumen", "what": "Fa lampade che si accendono."}),
        ("fixture", "who", {}, {"name": "A", "what": " ".join(["w"] * 30)}),
        ("fixture", "who", {}, {"name": "A", "what": " ".join(["w"] * 18)}),
        ("fixture", "who", {}, {"name": "A", "what": 5}),
        ("fixture", "who", {}, {"name": "A"}),
        ("fixture", "point", point, {}),
        ("fixture", "point", point | {"text": " ".join(["w"] * 20)}, {}),
        ("fixture", "point", {"title": "a b", "items": [["1", "c d e"]], "caption": "f"}, {}),
        ("fixture", "point", {"title": "x"}, {}),
        ("fixture", "point", {"title": "x", "text": " ".join(["w"] * 9)}, {}),
        ("fixture", "point", {"title": "x", "text": " ".join(["w"] * 21)}, {}),
        ("fixture", "point", {"title": 5}, {}),
        ("three", "scene3d", {"seconds": 7}, {}),
        ("three", "scene3d", {"seconds": 7.25}, {}),
        ("three", "scene3d", {"seconds": True}, {}),
        ("three", "scene3d", {"instances": [{"keyframes": [{"time": 2}, {"time": 5.5}]},
                                            {"keyframes": [{"time": 1}]}]}, {}),
        ("three", "scene3d", {"instances": [{"keyframes": [{"time": 9}]}]}, {}),
        ("three", "scene3d", {}, {}),
        ("three", "scene3d", {"instances": [{"keyframes": [{"time": "x"}, {"time": 1}]}]}, {}),
    ):
        root = scratch.root(PROJECTS[project]())
        out["seconds"].append({
            "project": project, "block": name, "slide": slide, "post": post,
            "expected": outcome(lambda: CATALOG[name].seconds(slide, post), root)})
    for seconds in (5, 7.5, 6.3, 0):
        out["offsets"].append({"block": "who", "seconds": seconds,
                               "expected": dict(CATALOG["who"].offsets(seconds))})
    return out


# ---------------------------------------------------------------------------------------------
# library.json


def library_cases(scratch: Scratch) -> list[dict]:
    root = scratch.root(fixture())
    found = []

    def call(name: str, work, *args) -> None:
        found.append({"function": name, "args": list(args),
                      "expected": outcome(lambda: work(*args), root)})

    for hook in ("Equity, stock option? 📚", "Solo testo", "  ✨☀️ ", "Ok 👍🏽‍", "", 5):
        call("hook_text", texts.hook_text, hook)
    for hook in ("x" * 58, "x" * 59, "è" * 58, ""):
        call("hook_size", assets.hook_size, hook)
    for said, bounds in (("uno due tre", [3, 4]), (" ".join(["w"] * 12), [3, 4]),
                         (" ".join(["w"] * 9), [5, 7.5]), (" ".join(["w"] * 19), [5, 7.5]),
                         (" ".join(["w"] * 30), [5, 7.5]), ("", [3, 4]), (" ".join(["w"] * 7),
                                                                            [1, 10])):
        call("reading_scene", lambda text, b: texts.reading_scene(text, tuple(b)), said, bounds)
    call("too_long", texts.too_long, {"tag": "a b c d", "title": 12345, "label": None,
                                      "caption": " ".join(["c"] * 13)}, "slide 1",
         {"tag": 3, "title": 6, "label": 8, "caption": 12}, {"tag": "etichetta"})
    call("too_long", texts.too_long, {"text": "a\u2003b\u00a0c\x1cd"}, "w", {"text": 3})
    call("by_source", texts.by_source,
         [{"url": "a", "fact": "uno"}, {"url": "b", "fact": "due"}, {"url": "a", "fact": 3}])
    call("by_source", texts.by_source, [{"url": "a"}])
    call("unknown_numbers", lambda slide, facts: texts.unknown_numbers(slide, texts.by_source(
        facts)), {"text": "Sono 1.200, 4,5 e ٣ su 12", "items": [["x", "7 giorni"]],
                  "source": "a"}, [{"url": "a", "fact": "1.200 e 12"}, {"url": "b", "fact": "7"}])
    call("unknown_numbers", lambda slide, facts: texts.unknown_numbers(slide, texts.by_source(
        facts)), {"text": "Sono 7"}, [{"url": "a", "fact": "1"}, {"url": "b", "fact": "7"}])
    call("cover_ms", rules.cover_ms, 3)
    call("cover_ms", rules.cover_ms, 4.2)
    call("cover_ms", rules.cover_ms, 7.5)
    for caption in ("Ok", "", "#a #b", "frase DA NON DIRE", "x" * 2200 + "é",
                    " ".join(f"#t{n}" for n in range(30)), "#ciao_mondo #città"):
        call("caption_problems", rules.caption_problems, caption, None)
    call("caption_problems", rules.caption_problems, "da Mario-Rossi e marioR", {
        "inspiration": [{"url": "https://a.example", "author": "mario"},
                        {"url": "https://b.example", "author": "Mario-Rossi"}]})
    call("caption_problems", rules.caption_problems, "STRASSE", {
        "inspiration": [{"url": "https://c.example", "author": "straße"}]})
    call("slide_themes", rules.slide_themes, [{"kind": "question"}, {"kind": "fact"},
                                              {"kind": "who"}, {"kind": "number"},
                                              {"kind": "list", "theme": "nero"},
                                              {"kind": "list"}])
    call("slide_themes", rules.slide_themes, [{"kind": "photo"}, {"kind": "question"},
                                              {"kind": "question", "theme": "lime"}])
    from urllib.parse import urlsplit
    for url in ("https://www.Example.ORG:8080/a?b#c", "http://user:pw@Host.example/", "www.x.example",
                "//cdn.example/x", "https://[::1]:80/x", "https://[::1/x", " \thttps://a.example",
                "mailto:a@b.example", "https://exa%41mple.com", "HTTPS://WWW.X.EXAMPLE", "", 0, None,
                5, ["x"], "https://ｅxample.com/", "1http://x.example"):
        call("hostname", lambda value: urlsplit(value).hostname, url)
    for values in ([1, 2, 3], [1, 2.5, 3], [0.1] * 10, [3, 0.1, 0.2, 7], [], [1e100, 1.0, -1e100]):
        call("sum", sum, values)
    for said in ("Straße ΣΑΣ İstanbul ﬁ", "ǅ ᾼ Ꭰ", "ʼn ΐ"):
        call("casefold", str.casefold, said)
        call("lower", str.lower, said)
    call("reference_problems", rules.reference_problems,
         {"research": [{"url": "u"}, "x"], "inspiration": [{"url": "u"}, {"url": " "}, 3]},
         [{"source": "u"}, {"source": "v"}])
    return found


# ---------------------------------------------------------------------------------------------
# loader.json


def loader_cases(scratch: Scratch) -> list[dict]:
    found = []
    base = fixture()

    def case(name: str, python: dict, typescript: dict, renamed: dict,
             files: dict | None = None) -> None:
        project = dict(base) | (files or {})
        for path in [p for p in project if p.startswith(("brand/models/", "brand/blocks/"))]:
            if path.endswith(".py"):
                del project[path]
        root = scratch.root(project | python)
        expected = {
            "blocks": outcome(lambda: list(blocks.catalog_of(brand.current())), root),
            "models": outcome(lambda: [m.name for m in models_module.all_models()], root),
        }
        found.append({"case": name, "project": project_name(project), "python": python,
                      "typescript": typescript, "renamed": renamed, "expected": expected})

    closing_py = (FIXTURE / "blocks/closing/__init__.py").read_text()
    closing_ts = ("import { block, sound } from '@social-forge/models'\n"
                  "export const BLOCK = block({ name: 'closing', once: true, poses: ['celebrate'],"
                  " seconds: () => 3n, sounds: [sound('sfx-end', '', 0.72, 0.7, { at: 0.4, role:"
                  " 'sticker' })] })\n")
    good = {"brand/blocks/closing/__init__.py": closing_py}
    good_ts = {"brand/blocks/closing/index.ts": closing_ts}

    def model_py(name: str, extra: str = "") -> str:
        return ("from reelforge.api import Model\n\n"
                f"MODEL = Model(name={name!r}, carousel=lambda post: [], reel=lambda post: [],"
                f" compose=lambda cf, saved, copy: copy{extra})\n")

    def model_ts(name: str, extra: str = "") -> str:
        return ("import { model } from '@social-forge/models'\n"
                f"export const MODEL = model({{ name: {json.dumps(name)}, carousel: () => [],"
                f" reel: () => [], compose: (cf, saved, copy) => copy{extra} }})\n")

    m = "brand/models"
    b = "brand/blocks"
    case("two models and a block", good | {f"{m}/b-model.py": model_py("b"),
                                            f"{m}/a_model.py": model_py("a"),
                                            f"{m}/a.py": model_py("first")},
         good_ts | {f"{m}/b-model.ts": model_ts("b"), f"{m}/a_model.js": model_ts("a"),
                    f"{m}/a.mjs": model_ts("first")}, {})
    case("a model without MODEL", good | {f"{m}/x.py": "VALUE = 1\n"},
         good_ts | {f"{m}/x.ts": "export const VALUE = 1\n"},
         {f"<ROOT>/{m}/x.py": f"<ROOT>/{m}/x.ts"})
    case("a MODEL not a Model", good | {f"{m}/x.py": "MODEL = {'name': 'x'}\n"},
         good_ts | {f"{m}/x.ts": "export const MODEL = { name: 'x' }\n"},
         {f"<ROOT>/{m}/x.py": f"<ROOT>/{m}/x.ts"})
    case("a model named as an engine model", good | {f"{m}/x.py": model_py("explainer")},
         good_ts | {f"{m}/x.ts": model_ts("explainer")}, {f"<ROOT>/{m}/x.py": f"<ROOT>/{m}/x.ts"})
    case("a model with music_track", good | {f"{m}/x.py": model_py("x", ", music_track=4")},
         good_ts | {f"{m}/x.ts": model_ts("x", ", musicTrack: 4")},
         {f"<ROOT>/{m}/x.py": f"<ROOT>/{m}/x.ts"})
    case("a model with cut_track", good | {f"{m}/x.py": model_py("x", ", cut_track=3")},
         good_ts | {f"{m}/x.ts": model_ts("x", ", cut_track: 3")},
         {f"<ROOT>/{m}/x.py": f"<ROOT>/{m}/x.ts"})

    def block_py(name: str, extra: str = "") -> str:
        return f"from reelforge.api import Block, Sound\n\nBLOCK = Block(name={name!r}{extra})\n"

    def block_ts(name: str, extra: str = "") -> str:
        return ("import { block, sound } from '@social-forge/models'\n"
                f"export const BLOCK = block({{ name: {json.dumps(name)}{extra} }})\n")

    html = "<section data-block=\"x\"></section>\n"
    case("a block named as an engine block", good | {f"{b}/point/__init__.py": block_py("point")},
         good_ts | {f"{b}/point/index.ts": block_ts("point")}, {})
    case("a block whose BLOCK has another name", good | {f"{b}/mine/__init__.py": block_py("x")},
         good_ts | {f"{b}/mine/index.ts": block_ts("x")}, {})
    case("a block with its templates in the old place",
         good | {f"{b}/mine/__init__.py": block_py("mine"), f"{b}/mine/carousel.html": html,
                 f"{b}/mine/reel.css": ""},
         good_ts | {f"{b}/mine/index.ts": block_ts("mine"), f"{b}/mine/carousel.html": html,
                    f"{b}/mine/reel.css": ""}, {})
    case("a block with sounds as a function",
         good | {f"{b}/mine/__init__.py": block_py("mine", ", sounds=lambda s: []")},
         good_ts | {f"{b}/mine/index.ts": block_ts("mine", ", sounds: (s) => []")},
         {f"<ROOT>/{b}/mine/__init__.py": f"<ROOT>/{b}/mine/index.ts"})
    case("a block with an <audio> in its template",
         good | {f"{b}/mine/__init__.py": block_py("mine"),
                 f"{b}/mine/hyperframes/reel.html": "<div><AUDIO src=x></div>\n"},
         good_ts | {f"{b}/mine/index.ts": block_ts("mine"),
                    f"{b}/mine/hyperframes/reel.html": "<div><AUDIO src=x></div>\n"}, {})
    sounds_py = ", sounds=(Sound('pop', 'a.mp3', 0.5, 1),)"
    sounds_ts = ", sounds: [sound('pop', 'a.mp3', 0.5, 1n)]"
    case("a block with sounds and no reel.json",
         good | {f"{b}/mine/__init__.py": block_py("mine", sounds_py),
                 f"{b}/mine/hyperframes/reel.html": html},
         good_ts | {f"{b}/mine/index.ts": block_ts("mine", sounds_ts),
                    f"{b}/mine/hyperframes/reel.html": html}, {})
    case("a block with a sound without its track",
         good | {f"{b}/mine/__init__.py": block_py("mine", sounds_py),
                 f"{b}/mine/hyperframes/reel.json": '{"sounds": {"pop": {"track": "6"}}}'},
         good_ts | {f"{b}/mine/index.ts": block_ts("mine", sounds_ts),
                    f"{b}/mine/hyperframes/reel.json": '{"sounds": {"pop": {"track": "6"}}}'}, {})
    case("a block with its sound tracked",
         good | {f"{b}/mine/__init__.py": block_py("mine", sounds_py),
                 f"{b}/mine/hyperframes/reel.json": '{"sounds": {"pop": {"track": 6}}}'},
         good_ts | {f"{b}/mine/index.ts": block_ts("mine", sounds_ts),
                    f"{b}/mine/hyperframes/reel.json": '{"sounds": {"pop": {"track": 6}}}'}, {})
    case("folders without a block module",
         good | {f"{b}/empty/README.md": "x", f"{b}/note.txt": "x"},
         good_ts | {f"{b}/empty/README.md": "x", f"{b}/note.txt": "x"}, {})
    return found


def main() -> None:
    found = importlib.metadata.version("instagram-reel-forge")
    if found != EXPECTED:
        sys.exit(f"generate.py needs ReelForge {EXPECTED}, found {found}")
    sys.dont_write_bytecode = True
    here = Path.cwd()
    with tempfile.TemporaryDirectory() as top:
        scratch = Scratch(Path(top).resolve())
        try:
            compose = compose_cases(scratch)
            write = {"compose.json": {"cases": compose, "projects": dict(TABLE)}}
            TABLE.clear()
            write["blocks.json"] = block_cases(scratch)
            write["library.json"] = library_cases(scratch)
            loader = loader_cases(scratch)
            write["loader.json"] = {"cases": loader, "projects": dict(TABLE)}
        finally:
            os.chdir(here)
    for name, data in write.items():
        (HERE / name).write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n")


if __name__ == "__main__":
    main()
