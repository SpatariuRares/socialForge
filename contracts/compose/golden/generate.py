"""Writes the golden cases of contracts/compose from ReelForge, the oracle of the port.

Run it from a ReelForge checkout at the commit named in contracts/compose/README.md:

    uv run python <socialForge>/contracts/compose/golden/generate.py

Each case is a small project written into a temporary folder and run in a fresh Python process
from that folder, started from a bootstrap with the fakes of what this package does not own:

- the Renderer: `render.prepare(cf, content, out, formats=None, music=None)` composes the post and,
  for each of its formats (carousel, reel, image, in that order), writes
  `<out>/<cf>/<format>/index.html` (`<!-- <cf> <format> -->`, `<h1><name of the post></h1>`, then
  one `<p>` line per font of the brand pack with its family and file name), copies each font file of the brand pack into
  `<out>/<cf>/<format>/assets/` and prints the project folder, as ReelForge's prepare does;
- the still of a Three.js model: `hyperframes.three_preview(project, model, controls)` writes
  `<project>/.hyperframes/preview/frame-0001.png`, the bytes `PNG <model> <controls as sorted
  JSON>`, and returns it;
- for the cover: `hyperframes.base` and `hyperframes.staged_three` (the HyperFrames staging of the
  tokens, fonts, effects and 3D models) do nothing.

The groups: `plans` (plans.of serialized as JSON, so 1 and 1.0 stay apart), `cover` (the files
hyperframes.staged_sources writes for the cover of a Sources), `three` (three.staged_files and
Three.files), `differences` (reference.differences) and `commands` (`reelforge <argv>` steps). The
temporary root becomes `<ROOT>`; `/music/<seconds>.mp3` is the music source the fake finder of
`plans` gives. Nothing reads the clock. The cases are data: the TypeScript tests read them and
never run this.
"""

import base64
import importlib.metadata
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import reelforge

EXPECTED = "0.16.0"
HERE = Path(__file__).resolve().parent
ENGINE = Path(reelforge.__file__).resolve().parent
ENV = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1"}

FAKES = r'''
import json, shutil, sys
from pathlib import Path
from reelforge import brand, hyperframes, post_formats, render
from reelforge.content import composed


def fake_prepare(cf, content=None, out=None, *, formats=None, music=None):
    content, out = render._folders(content, out)
    post = composed(cf, content)
    formats = formats or post_formats.required(cf, content)
    pack = brand.current()
    for format in ("carousel", "reel", "image"):
        if format not in formats:
            continue
        project = out / cf / format
        (project / "assets").mkdir(parents=True, exist_ok=True)
        lines = [f"<!-- {cf} {format} -->", f"<h1>{post['name']}</h1>"] + [f"<p>{font.family} {font.file.name}</p>" for font in pack.fonts]
        (project / "index.html").write_text("\n".join(lines) + "\n")
        for font in pack.fonts:
            shutil.copyfile(font.file, project / "assets" / font.file.name)
        print(project)


def fake_three_preview(project, model, controls):
    output = project / ".hyperframes" / "preview"
    output.mkdir(parents=True, exist_ok=True)
    png = output / "frame-0001.png"
    png.write_bytes(f"PNG {model} {json.dumps(controls, sort_keys=True)}".encode())
    return png


render.prepare = fake_prepare
hyperframes.three_preview = fake_three_preview
hyperframes.base = lambda project: None
hyperframes.staged_three = lambda project, post: None
'''

COMMAND = FAKES + r'''
from reelforge import cli
cli.main(sys.argv[1:])
sys.exit(0)
'''

LIBRARY = FAKES + r'''
import dataclasses
from reelforge import compose, plans, reference, three
from reelforge.config import project as configured


def plain(x):
    if isinstance(x, compose.ImagePlan):
        return {"slide": plain(x.slide), "block": x.block, "seconds": x.seconds, "sources": plain(x.sources)}
    if isinstance(x, compose.Cover):
        return {"art": None if x.art is None else "<art>", "cf": x.cf, "content": str(x.content), "hook_size": x.hook_size}
    if dataclasses.is_dataclass(x):
        found = {f.name: plain(getattr(x, f.name)) for f in dataclasses.fields(x)}
        if isinstance(x, compose.CarouselPlan):
            found["total"], found["seconds"] = x.total, x.seconds
        return found
    if isinstance(x, Path):
        return str(x)
    if isinstance(x, (list, tuple)):
        return [plain(item) for item in x]
    if isinstance(x, dict) or hasattr(x, "items"):
        return {key: plain(value) for key, value in x.items()}
    return x


call = json.loads(sys.argv[1])
try:
    content = configured().content
    if call["fn"] == "plans":
        post = composed(call["cf"], content)
        asked = []
        def music(seconds):
            asked.append(seconds)
            return f"/music/{seconds}.mp3"
        got = plans.of(call["cf"], post, content, call["formats"], music=music if call["music"] else None)
        result = {"plans": plain(got), "music": asked}
    elif call["fn"] == "cover":
        post = composed(call["cf"], content)
        planned = plans.of(call["cf"], post, content, ["carousel"])
        project = Path(call["project"])
        (project / "assets").mkdir(parents=True, exist_ok=True)
        hyperframes.staged_sources(project, post, compose.Sources(cover=planned.carousel.sources.cover))
        result = "staged"
    elif call["fn"] == "files":
        result = [str(path) for path in brand.current().three.files()]
    elif call["fn"] == "staged_files":
        result = [str(path) for path in three.staged_files(Path(call["folder"]))]
    elif call["fn"] == "differences":
        result = reference.differences()
    print(json.dumps({"result": result}, ensure_ascii=False))
except SystemExit as stop:
    print(json.dumps({"stop": str(stop.code)}, ensure_ascii=False))
except Exception as error:
    print(json.dumps({"raised": type(error).__name__, "text": str(error)}, ensure_ascii=False))
'''

# ---------------------------------------------------------------------------------------------
# The projects

CONFIG = """\
[folders]
content = "content"
renders = "out"
examples = "examples"
brand = "brand"
{folders}
[states]
drafts = "drafts"
approved = "approved"
published = "published"

[page]
type = "educational"
language = "it"
formats = ["reel", "carousel", "image"]
{config}"""

BRAND = """\
[identity]
name = "Base"

[style]
tokens = "brand/tokens.css"
{style}
[style.fonts.display]
family = "Base Display"
file = "brand/display.woff2"
weight = "700"

[style.fonts.body]
family = "Base Body"
file = "brand/body.woff2"
weight = "400"

[texts]
hashtags = ["#base"]
closing = "Seguici!"
emoji = true
voice = "voce.md"
{brand}"""

PRESENTER = """
[presenter]
folder = "brand/presenter"
base_outfit = "base"
poses = ["presenta", "ciao", "spiega", "indica", "pensa", "festeggia"]
expressions = [["sorpresa", "sorride", "perplessa", "decisa", "ride", "boh"]]

[presenter.roles]
greet = "ciao"
celebrate = "festeggia"
explain = "spiega"
point = "indica"

[presenter.talking]
base = ["spiega", "indica", "ciao"]
"""

SFX = 'sfx = "brand/sfx"\n\n[style.sfx_roles]\nsticker = "sticker.wav"\ncut = "cut.wav"\nname = "name.wav"\n'
VISEMES = ("closed", "small", "open", "wide", "round", "fv")
TALKING = ("spiega", "indica", "ciao")
# A PNG header of 4×6 pixels: the presenter reads only its size.
POSE = bytes.fromhex("89504e470d0a1a0a0000000d4948445200000004000000060806000000")
PATCH = bytes.fromhex("89504e470d0a1a0a0000000d4948445200000002000000010806000000")

EXPLAINER = {
    "format": "explainer",
    "name": "Il faro",
    "hook": "Perché il faro gira? Tre risposte brevi. 💡",
    "emoji": "💡",
    "reel_seconds": 40,
    "caption": "Perché il faro gira? Tre risposte brevi. 💡\n\nUna prova del motore.",
    "slides": [
        {"tag": "Luce", "title": "Si vede da lontano", "text": "Un fascio stretto arriva.", "pose": "spiega"},
        {"tag": "Ritmo", "title": "Ogni faro ha il suo", "text": "Le pause dicono quale.", "pose": "indica"},
    ],
}
SILENT = {**EXPLAINER, "slides": [{k: v for k, v in slide.items() if k != "pose"} for slide in EXPLAINER["slides"]]}
LONG_HOOK = "Perché il faro gira sempre nello stesso verso, anche di notte e con la nebbia? Ecco."


def project(*, presenter: bool = True, sfx: bool = False, brand: str = "", config: str = "",
            folders: str = "", copy: dict | None = EXPLAINER, cf: str = "faro") -> dict:
    files = {
        "reelforge.toml": CONFIG.format(folders=folders, config=config),
        "brand/brand.toml": BRAND.format(style=SFX if sfx else "", brand=(PRESENTER if presenter else "") + brand),
        "brand/voce.md": "Tono semplice.\n",
        "brand/tokens.css": ":root {}\n",
        "brand/display.woff2": "display font",
        "brand/body.woff2": "body font",
        "content/drafts/.keep": "",
        "out/.keep": "",
        "examples/.keep": "",
    }
    if sfx:
        for name in ("sticker", "cut", "name"):
            files[f"brand/sfx/{name}.wav"] = f"{name} sound"
    if presenter:
        base = "brand/presenter/base"
        for pose in ("presenta", "ciao", "spiega", "indica", "pensa", "festeggia"):
            files[f"{base}/{pose}.png"] = POSE
        for pose in TALKING:
            fit = {"pose": pose, "mouths": {v: {"file": f"mouths/{pose}/{v}.png", "x": 1, "y": 1, "w": 2, "h": 1} for v in VISEMES}}
            if pose == "spiega":
                fit["eyelids"] = {"file": "eyelids/spiega.png", "x": 1, "y": 0, "w": 2, "h": 1}
                files[f"{base}/eyelids/spiega.png"] = PATCH
            files[f"{base}/mouth-fit-{pose}.json"] = json.dumps(fit)
            for v in VISEMES:
                files[f"{base}/mouths/{pose}/{v}.png"] = PATCH
    if copy is not None:
        files[f"content/drafts/{cf}/copy.json"] = json.dumps(copy, ensure_ascii=False)
    return files


def wav(seconds: float, rate: int = 8000) -> bytes:
    frames = round(seconds * rate)
    head = b"RIFF" + (36 + frames * 2).to_bytes(4, "little") + b"WAVEfmt " + (16).to_bytes(4, "little")
    head += (1).to_bytes(2, "little") + (1).to_bytes(2, "little") + rate.to_bytes(4, "little") + (rate * 2).to_bytes(4, "little")
    head += (2).to_bytes(2, "little") + (16).to_bytes(2, "little") + b"data" + (frames * 2).to_bytes(4, "little")
    return head + bytes(frames * 2)


TRACK = {
    "version": 1,
    "mouth": {"rate": 15, "lead": 0.03, "visemes": ["rest"] * 20 + ["closed", "open", "open", "wide", "rest", "round", "fv", "small"] * 10 + ["rest"] * 30},
    "bob": {"rate": 15, "envelope": [round((i % 7) / 7, 3) for i in range(150)]},
    "poses": [[2.5, "indica"], [4.0, "festeggia"], [5.5, "spiega"], [7.2, "indica"]],
    "blink": {"duration": 0.11, "times": [1.2, 2.45, 3.3, 5.0, 6.1, 8.0]},
}
VOICES = "content/drafts/faro/voices"


def voiced(files: dict, starts=(0, 1.5, 5.0), seconds=9.0, track: dict | None = None) -> dict:
    found = {**files, f"{VOICES}/voice.wav": wav(seconds), f"{VOICES}/timings.json": json.dumps([{"n": i + 1, "start": float(s)} for i, s in enumerate(starts)])}
    if track is not None:
        found[f"{VOICES}/presenter-track.json"] = json.dumps(track)
    return found


THREE_CATALOG = [
    {"id": "robot", "revision": 3, "source": "robot.mjs", "defaults": {"gaze": 0, "expression": "neutro", "face": {"pupil": 50}},
     "limits": {"gaze": [-30, 30], "face.pupil": [0, 100]}, "values": {"expression": ["neutro", "felice"]}, "author": "kept"},
    {"id": "lamp", "revision": "b", "source": "parts/lamp.js", "defaults": {"on": True}},
]
THREE = '\n[three]\nfolder = "brand/three"\nlibrary = "brand/three/node_modules/three/build/three.module.min.js"\nstage = "studio/lights"\n\n[three.imports]\n"studio/lights" = "lights.mjs"\n'


def three_project(**options) -> dict:
    files = project(presenter=False, brand=THREE, copy=SILENT, **options)
    files.update({
        "brand/three/catalog.json": json.dumps(THREE_CATALOG),
        "brand/three/robot.mjs": "export function createModel() {}\n",
        "brand/three/parts/lamp.js": "export function createModel() {}\n",
        "brand/three/lights.mjs": "export function illuminate() {}\n",
        "brand/three/node_modules/three/build/three.module.min.js": "// three\n",
        "brand/three/node_modules/three/package.json": "{}",
        "brand/three/.cache/x": "hidden",
        "brand/three/parts/.hidden.mjs": "hidden",
        "brand/three/__pycache__/x.pyc": "cache",
        "brand/three/textures/wood.png": "wood",
    })
    return files


ART_PY = '''\
def art(project, post, cf, content):
    (project / "assets" / "art.svg").write_text(f'<svg data-cf="{cf}" data-content="{content.name}"><title>{post["hook"]}</title></svg>\\n')
    (project / "assets" / "cover.css").write_text(f":root {{\\n  --art-slides: {len(post['slides'])};\\n}}\\n")
'''
ART_TS = '''\
import { writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

export function art(project: string, post: Map<string, unknown>, cf: string, content: string): void {
  writeFileSync(join(project, 'assets', 'art.svg'), `<svg data-cf="${cf}" data-content="${basename(content)}"><title>${post.get('hook')}</title></svg>\\n`)
  writeFileSync(join(project, 'assets', 'cover.css'), `:root {\\n  --art-slides: ${(post.get('slides') as unknown[]).length};\\n}\\n`)
}
'''


def with_art(files: dict, module: str, *, art: str = ART_PY, ts: str = ART_TS) -> tuple[dict, dict]:
    """The project with `cover.art = <module>` (a Python module of python_path) for the oracle,
    and what the port changes in it: the same art as brand/art.ts."""
    oracle = {**files, f"scripts/{module}.py": art}
    oracle["reelforge.toml"] = 'python_path = ["scripts"]\n\n' + oracle["reelforge.toml"]
    oracle["brand/brand.toml"] += f'\n[cover]\nart = "{module}"\n'
    port = {"brand/brand.toml": files["brand/brand.toml"] + '\n[cover]\nart = "brand/art.ts"\n', "brand/art.ts": ts}
    return oracle, port


# ---------------------------------------------------------------------------------------------
# Running the oracle


def encoded(data) -> str | dict:
    if isinstance(data, str):
        return data
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError:
        return {"base64": base64.b64encode(data).decode()}


class Scratch:
    def __init__(self, top: Path) -> None:
        self.top, self.n = top, 0

    def root(self, files: dict) -> Path:
        self.n += 1
        root = self.top / f"case-{self.n}"
        for path, data in files.items():
            target = root / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data if isinstance(data, bytes) else data.encode())
        return root


def snapshot(root: Path) -> dict:
    return {p.relative_to(root).as_posix(): p.read_bytes() for p in sorted(root.rglob("*")) if p.is_file()}


def stable(text: str, root: Path) -> str:
    return text.replace(str(root), "<ROOT>")


def changes(before: dict, after: dict, root: Path) -> tuple[dict, list]:
    written = {}
    for name, data in after.items():
        if before.get(name) != data:
            value = encoded(data)
            written[name] = stable(value, root) if isinstance(value, str) else value
    return written, sorted(set(before) - set(after))


def library(scratch: Scratch, name: str, files: dict, call: dict, port: dict | None = None) -> dict:
    root = scratch.root(files)
    args = json.loads(json.dumps(call).replace("<ROOT>", str(root)))
    before = snapshot(root)
    done = subprocess.run([sys.executable, "-c", LIBRARY, json.dumps(args)], cwd=root, capture_output=True, text=True, env=ENV)
    if done.returncode or "Traceback" in done.stderr:
        raise SystemExit(f"{name}: the oracle crashed\n{done.stderr}")
    written, removed = changes(before, snapshot(root), root)
    found = {"case": name, "files": {p: encoded(d) for p, d in files.items()}, "call": call,
             "expected": {**json.loads(stable(done.stdout, root)), "stderr": stable(done.stderr, root), "written": written, "removed": removed}}
    if port:
        found["port"] = port
    return found


def command(scratch: Scratch, name: str, files: dict, *steps: list[str], port: dict | None = None, cwd: str = "") -> dict:
    root = scratch.root(files)
    done_steps = []
    for argv in steps:
        before = snapshot(root)
        done = subprocess.run([sys.executable, "-c", COMMAND, *argv], cwd=root / cwd, capture_output=True, text=True, env=ENV)
        if "Traceback" in done.stderr:
            raise SystemExit(f"{name}: the oracle crashed\n{done.stderr}")
        written, removed = changes(before, snapshot(root), root)
        done_steps.append({"argv": argv, "expected": {"stdout": stable(done.stdout, root), "stderr": stable(done.stderr, root), "exit": done.returncode, "written": written, "removed": removed}})
    found = {"case": name, "files": {p: encoded(d) for p, d in files.items()}, "steps": done_steps}
    if port:
        found["port"] = port
    if cwd:
        found["cwd"] = cwd
    return found


# ---------------------------------------------------------------------------------------------
# The cases


def plans_cases(scratch: Scratch) -> list:
    all_formats = ["carousel", "reel", "image"]
    meme = {"format": "meme", "name": "m", "setup": "Quando il faro", "hook": "gira", "image": "m.png", "caption": "Il faro."}
    illustrated = {**EXPLAINER, "images": ["content/drafts/faro/a.png", "content/drafts/faro/b.png"]}
    no_presenter_slide = {**EXPLAINER, "slides": [{**EXPLAINER["slides"][0], "presenter": False}, EXPLAINER["slides"][1]]}
    outfit = {**EXPLAINER, "outfit": "mare"}
    cases = [
        ("every format, no voiceover", project(), all_formats, True),
        ("every format without music", project(), all_formats, False),
        ("the carousel only", project(), ["carousel"], False),
        ("the image only", project(), ["image"], False),
        ("the reel only", project(), ["reel"], True),
        ("no presenter", project(presenter=False, copy=SILENT), all_formats, True),
        ("poses without a presenter", project(presenter=False), all_formats, True),
        ("the effects of the brand pack", project(sfx=True), all_formats, True),
        ("a long hook", project(copy={**EXPLAINER, "hook": LONG_HOOK}), all_formats, False),
        ("a voiceover", voiced(project()), ["reel"], True),
        ("a voiceover shorter than the scenes", voiced(project(), starts=(0, 2.0)), ["reel"], True),
        ("a voiceover with a presenter track", voiced(project(sfx=True), track=TRACK), all_formats, True),
        ("a presenter track without a presenter", voiced(project(presenter=False, copy=SILENT), track=TRACK), ["reel"], False),
        ("a voiceover that does not fit", voiced(project(), starts=(0, 1, 2, 3, 4, 5, 6)), ["reel"], True),
        ("a pose missing from the outfit", {k: v for k, v in project().items() if k != "brand/presenter/base/indica.png"}, all_formats, False),
        ("another outfit, missing", project(copy=outfit), ["carousel"], False),
        ("a slide without the presenter", project(copy=no_presenter_slide), all_formats, False),
        ("illustrations", {**project(copy=illustrated), "content/drafts/faro/a.png": POSE, "content/drafts/faro/b.png": POSE}, all_formats, False),
        ("a meme", {**project(copy=meme), "content/drafts/faro/m.png": POSE}, all_formats, True),
        ("a meme without a presenter", {**project(presenter=False, copy=meme), "content/drafts/faro/m.png": POSE}, all_formats, True),
    ]
    found = [library(scratch, name, files, {"fn": "plans", "cf": "faro", "formats": formats, "music": music}) for name, files, formats, music in cases]
    oracle, port = with_art(project(), "faro_art")
    found.append(library(scratch, "with cover art", oracle, {"fn": "plans", "cf": "faro", "formats": all_formats, "music": False}, port))
    return found


def cover_cases(scratch: Scratch) -> list:
    call = {"fn": "cover", "cf": "faro", "project": "<ROOT>/out/faro/carousel"}
    found = [
        library(scratch, "the built-in cover", project(), call),
        library(scratch, "the built-in cover of a long hook", project(copy={**EXPLAINER, "hook": LONG_HOOK}), call),
    ]
    oracle, port = with_art(project(), "faro_art")
    found.append(library(scratch, "the cover art of the brand pack", oracle, call, port))
    bare = 'X = 1\n'
    oracle, port = with_art(project(), "bare_art", art=bare, ts="export const X = 1\n")
    found.append(library(scratch, "a cover art module without art()", oracle, call, port))
    return found


def three_cases(scratch: Scratch) -> list:
    return [
        library(scratch, "the files of the models", three_project(), {"fn": "files"}),
        library(scratch, "the staged files of a folder", three_project(), {"fn": "staged_files", "folder": "<ROOT>/brand/three"}),
        library(scratch, "the staged files of an empty folder", {**project(presenter=False), "empty/.keep": ""}, {"fn": "staged_files", "folder": "<ROOT>/empty"}),
    ]


def reference_project(**options) -> dict:
    files = project(folders='reference = "tests/reference"\n', **options)
    files.update({"examples/faro/copy.json": json.dumps(EXPLAINER, ensure_ascii=False)})
    return files


def differences_cases(scratch: Scratch) -> list:
    stand_in = "segnaposto: il font vero viene da frontend/node_modules\n"
    same = {
        "tests/reference/explainer/carousel/index.html": "<!-- explainer carousel -->\n<h1>Equity e stock option</h1>\n<p>Base Display display.woff2</p>\n<p>Base Body body.woff2</p>\n",
        "tests/reference/explainer/reel/index.html": "<!-- explainer reel -->\n<h1>Equity e stock option</h1>\n<p>Base Display display.woff2</p>\n<p>Base Body body.woff2</p>\n",
        "tests/reference/explainer/image/index.html": "<!-- explainer image -->\n<h1>Equity e stock option</h1>\n<p>Base Display display.woff2</p>\n<p>Base Body body.woff2</p>\n",
    }
    import hashlib
    size, digest = len(stand_in.encode()), hashlib.sha256(stand_in.encode()).hexdigest()
    binaries = "".join(f"explainer/{f}/assets/{n}  {size}  {digest}\n" for f in ("carousel", "image", "reel") for n in ("body.woff2", "display.woff2"))
    same["tests/reference/binari.txt"] = binaries
    changed = {**same, "tests/reference/explainer/reel/index.html": "<!-- explainer reel -->\n<p>Old Display display.woff2</p>\n<p>Base Body body.woff2</p>\n", "tests/reference/extra.css": "a {}\n"}
    missing = {k: v for k, v in same.items() if "image" not in k}
    call = {"fn": "differences"}
    return [
        library(scratch, "the same as the reference", {**reference_project(), **same}, call),
        library(scratch, "a changed line and an extra file", {**reference_project(), **changed}, call),
        library(scratch, "a missing project", {**reference_project(), **missing}, call),
        library(scratch, "no reference yet", reference_project(), call),
        library(scratch, "no reference folder", project(), call),
    ]


def command_cases(scratch: Scratch) -> list:
    examples = 'examples = "brand/esempi"\n'
    with_examples = project(brand=f'\n[models]\nfolder = "brand/models"\n{examples}')
    with_examples["brand/models/.keep"] = ""
    with_examples["brand/esempi/explainer/copy.json"] = json.dumps({**EXPLAINER, "name": "Esempio del brand"}, ensure_ascii=False)
    carousel_only = reference_project(config="")
    carousel_only["reelforge.toml"] = carousel_only["reelforge.toml"].replace('formats = ["reel", "carousel", "image"]', 'formats = ["carousel"]')
    three = three_project()
    no_three = project(presenter=False, copy=SILENT)
    return [
        command(scratch, "sync from the engine examples", project(), ["sync"]),
        command(scratch, "sync from the examples of the brand pack", with_examples, ["sync"]),
        command(scratch, "sync of a project of carousels", carousel_only, ["sync"]),
        command(scratch, "sync from a subfolder", project(), ["sync"], cwd="content"),
        command(scratch, "sync ignores --out", project(), ["sync", "--out=elsewhere"]),
        command(scratch, "reference", reference_project(), ["reference"], ["reference"]),
        command(scratch, "reference rewrites the old one", {**reference_project(), "tests/reference/old.html": "old\n", "tests/reference/explainer/reel/index.html": "old\n"}, ["reference"]),
        command(scratch, "riferimento, the old name", reference_project(), ["riferimento"]),
        command(scratch, "reference without folders.reference", project(), ["reference"]),
        command(scratch, "three check", three, ["three", "check"]),
        command(scratch, "three preview", three, ["three", "preview", "robot"], ["three", "preview", "robot", "expression=felice", "gaze=15", "face.pupil=80"], ["three", "preview", "lamp", "on=false"]),
        command(scratch, "three preview in --out", three, ["three", "preview", "robot", "--out=elsewhere"]),
        command(scratch, "three preview of an unknown model", three, ["three", "preview", "nave"]),
        command(scratch, "three preview with wrong controls", three,
                ["three", "preview", "robot", "gaze=99", "expression=triste", "nose=1", "face.pupil=\"x\""],
                ["three", "preview", "robot", "gaze"], ["three", "preview", "robot", "=3"],
                ["three", "preview", "lamp", "on=1"], ["three", "preview", "robot", "gaze=NaN"]),
        command(scratch, "three without a subcommand", three, ["three"], ["three", "list"], ["three", "check", "robot"], ["three", "preview"]),
        command(scratch, "three without [three]", no_three, ["three", "check"], ["three", "preview", "robot"]),
        command(scratch, "three with a broken catalog", {**three, "brand/three/catalog.json": "[{"}, ["three", "check"]),
    ]


def main() -> None:
    found = importlib.metadata.version("instagram-reel-forge")
    if found != EXPECTED:
        sys.exit(f"generate.py needs ReelForge {EXPECTED}, found {found}")
    with tempfile.TemporaryDirectory() as top:
        scratch = Scratch(Path(top).resolve())
        cases = {
            "plans": plans_cases(scratch),
            "cover": cover_cases(scratch),
            "three": three_cases(scratch),
            "differences": differences_cases(scratch),
            "commands": command_cases(scratch),
        }
    (HERE / "cases.json").write_text(json.dumps(cases, ensure_ascii=False, indent=1) + "\n")


if __name__ == "__main__":
    main()
