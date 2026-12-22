"""Writes the golden cases of contracts/render from ReelForge, the oracle of the port.

Run it from a ReelForge checkout at the commit named in contracts/render/README.md:

    uv run python <socialForge>/contracts/render/golden/generate.py

Each case is a small project written into a temporary folder; each step runs `reelforge <argv>`
in a fresh Python process from that folder, started from a bootstrap that replaces what needs a
browser or a media binary:

- `subprocess.run` records every command the step runs (its argv and its folder, made absolute)
  and fakes three of them. `npx --yes hyperframes@<pin> check --json` answers FAKE_CHECK (a
  passing report by default) with exit FAKE_CHECK_EXIT (0); `… render --output <target>` writes
  `MP4 <name of its folder>` in the target; `… snapshot --at <t1,t2…> --no-end --output <dir>`
  writes `frame-0001.png`, `frame-0002.png`, … in the folder, each `PNG <t>`. `ffprobe … <file>`
  answers the seconds in the file when it starts with `seconds=<n>`, else 7.5. `ffmpeg … <output>`
  writes `FFMPEG <input name> <output name>` in its last argument (the poster and the loop of an
  animated illustration); a `.jpg` gets it as the comment of a JPEG of 1080×1350 pixels (the
  slides and the image). Anything else runs.
- The media probe of the reel checks says the reel has no audio stream and moves enough.
- The engine part of the key of a cached slide (delivery.slide_fingerprint, a digest of the engine
  code that differs by nature between the two engines) is `golden-base <name of the post folder>`,
  and the key hashes its text with `<ROOT>` in place of the root (the images of a post are
  absolute paths).

So the staged projects (level 1: every page, style, script and asset as ReelForge writes it) and
the commands the render runs (level 2: the arguments given to HyperFrames, ffmpeg and ffprobe)
are checked without a browser. A delivery's zip (the times of its files) and the digests of its
delivery.json differ by nature: they are kept as `<zip>` (listed whenever the zip is there) and
`<sha256>`. The temporary root becomes `<ROOT>`. The cases are data: the
TypeScript tests read them and never run this.
"""

import base64
import importlib.metadata
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import reelforge

EXPECTED = "0.16.0"
HERE = Path(__file__).resolve().parent
ENGINE = Path(reelforge.__file__).resolve().parent
REPO = ENGINE.parent.parent
CALLS = "RENDER_GOLDEN_CALLS"
ENV = {k: v for k, v in os.environ.items() if not k.startswith(("HYPERFRAMES_", "REELFORGE_"))}
ENV["PYTHONDONTWRITEBYTECODE"] = "1"

COMMAND = r'''
import json, os, subprocess, sys
from pathlib import Path
from reelforge import media_probe, motion

_real = subprocess.run


class _Done:
    def __init__(self, args, returncode, stdout, stderr):
        self.args, self.returncode, self.stdout, self.stderr = args, returncode, stdout, stderr

    def check_returncode(self):
        if self.returncode:
            raise subprocess.CalledProcessError(self.returncode, self.args, self.stdout, self.stderr)


def _seconds(path):
    try:
        data = Path(path).read_bytes()
    except OSError:
        return "7.5"
    return data[len(b"seconds="):].decode().strip() if data.startswith(b"seconds=") else "7.5"


def fake_run(args, *rest, cwd=None, capture_output=False, text=False, check=False, **options):
    argv = [str(arg) for arg in args]
    folder = os.path.abspath(cwd if cwd is not None else os.getcwd())
    if argv[0] not in ("npx", "ffprobe", "ffmpeg"):
        return _real(args, *rest, cwd=cwd, capture_output=capture_output, text=text, check=check, **options)
    with open(os.environ["RENDER_GOLDEN_CALLS"], "a") as log:
        log.write(json.dumps({"argv": argv, "cwd": folder}, ensure_ascii=False) + "\n")
    out, code = "", 0
    if argv[0] == "npx":
        command = argv[3:]
        if command[0] == "check":
            out = os.environ.get("FAKE_CHECK", '{"layout": {"findings": []}}')
            code = int(os.environ.get("FAKE_CHECK_EXIT", "0"))
        elif command[0] == "render":
            target = Path(folder) / command[command.index("--output") + 1]
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(f"MP4 {Path(folder).name}\n")
        elif command[0] == "snapshot":
            times = command[command.index("--at") + 1].split(",")
            output = Path(folder) / command[command.index("--output") + 1]
            output.mkdir(parents=True, exist_ok=True)
            for n, at in enumerate(times, start=1):
                (output / f"frame-{n:04d}.png").write_text(f"PNG {at}\n")
    elif argv[0] == "ffprobe":
        out = _seconds(argv[-1]) + "\n"
    else:
        source = argv[argv.index("-i") + 1]
        target = Path(folder) / argv[-1]
        text = f"FFMPEG {Path(source).name} {target.name}\n".encode()
        if target.suffix == ".jpg":
            # A JPEG of the size of a slide (1080×1350), the text in its comment.
            text = (b"\xff\xd8\xff\xfe" + (len(text) + 2).to_bytes(2, "big") + text
                    + b"\xff\xc0\x00\x11\x08" + (1350).to_bytes(2, "big") + (1080).to_bytes(2, "big")
                    + b"\x03\x01\x11\x00\x02\x11\x01\x03\x11\x01\xff\xd9")
        target.write_bytes(text)
    done = _Done(argv, code, out if text else out.encode(), "" if text else b"")
    if check:
        done.check_returncode()
    return done


class _Probe:
    def has_audio(self, media):
        return False

    def motion(self, reel):
        return motion.Motion(1.0, [], [0.0], 0.0)


subprocess.run = fake_run
media_probe.FFMPEG = _Probe()
# The engine part of the key of a cached slide is its code: fixed, so that the keys compare.
# The key hashes the post as composed, with the absolute paths of its images: <ROOT> in their
# place, so that it does not depend on the folder of the case.
import hashlib as _hashlib
from reelforge import delivery, render


class _Hashes:
    def __getattr__(self, name):
        return getattr(_hashlib, name)

    def sha256(self, data=b""):
        return _hashlib.sha256(data.replace(os.getcwd().encode(), b"<ROOT>"))


delivery.slide_fingerprint = lambda source: f"golden-base {source.name}"
render.hashlib = _Hashes()

from reelforge import cli
cli.main(sys.argv[1:])
sys.exit(0)
'''

# ---------------------------------------------------------------------------------------------
# The projects

CONFIG = """\
[folders]
content = "content"
renders = "out"
examples = "prove"
brand = "{brand}"

[states]
drafts = "bozze"
approved = "approvati"
published = "pubblicati"

[page]
type = "educational"
language = "{language}"
formats = {formats}
{extra}"""

FIXTURE = "tests/fixture/brand"
VISEMES = ("closed", "small", "open", "wide", "round", "fv")
TALKING = ("spiega", "indica", "ciao")
# A PNG header of 4×6 pixels and one of 2×1: the presenter reads only their size.
POSE = bytes.fromhex("89504e470d0a1a0a0000000d4948445200000004000000060806000000")
PATCH = bytes.fromhex("89504e470d0a1a0a0000000d4948445200000002000000010806000000")
TRACK = {
    "version": 1,
    "mouth": {"rate": 15, "lead": 0.03, "visemes": ["rest"] * 20 + ["closed", "open", "open", "wide", "rest", "round", "fv", "small"] * 10 + ["rest"] * 30},
    "bob": {"rate": 15, "envelope": [round((i % 7) / 7, 3) for i in range(150)]},
    "poses": [[2.5, "indica"], [4.0, "festeggia"], [5.5, "spiega"], [7.2, "indica"]],
    "blink": {"duration": 0.11, "times": [1.2, 2.45, 3.3, 5.0, 6.1, 8.0]},
}
EXPLAINER = json.loads((ENGINE / "examples/explainer/copy.json").read_text())
EXPLAINER_FACTS = (ENGINE / "examples/explainer/facts.json").read_text()
FIGURE = (ENGINE / "examples/explainer/figura.png").read_bytes()
EXAMPLE_FACTS = json.loads((REPO / "examples/facts/facts.json").read_text())
PROMO = {"format": "promo", "name": "Offerta", "hook": "Un'offerta? 🎁", "emoji": "🎁",
         "reel_seconds": 30, "caption": "Promo.",
         "offer": {"tag": "Offerta", "title": "Tre mesi gratis", "text": "Prova gratis.", "pose": "spiega"},
         "proof": {"tag": "Prova", "title": "Quante sono", "value": "1.200", "label": "startup",
                   "source": "https://www.dati.example/stock-option", "pose": "indica"},
         "cta": {"tag": "Ora", "title": "Scrivici", "text": "Scrivici oggi.", "pose": "presenta"}}
MEME = {"format": "meme", "name": "Il meme", "setup": "Quando il vesting", "hook": "Ops 😅",
        "image": "meme.png", "caption": "Un meme."}
GIF = b"GIF89a\x01\x00\x01\x00\x80\x00\x00\x00\x00\x00\xff\xff\xff!\xf9\x04\x01\x00\x00\x00\x00,\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;"


def tree(folder: Path, prefix: str) -> dict:
    return {f"{prefix}/{p.relative_to(folder).as_posix()}": p.read_bytes() for p in sorted(folder.rglob("*"))
            if p.is_file() and "__pycache__" not in p.parts}


def fixture(*, posts: dict | None = None, formats: str = '["reel", "carousel", "image"]', brand: str = "",
            talking: bool = False, sfx: bool = False, music: tuple = (), language: str = "it", extra: str = "") -> dict:
    """The engine's test project: its brand pack (tests/fixture/brand) and the posts `posts` (name:
    (copy, facts, other files of the folder)) among the drafts."""
    files = tree(REPO / FIXTURE, FIXTURE)
    toml = files[f"{FIXTURE}/brand.toml"].decode()
    style = ""
    if sfx:
        style += f'sfx = "{FIXTURE}/sfx"\n\n[style.sfx_roles]\nsticker = "sticker.wav"\ncut = "cut.wav"\nname = "name.wav"\n'
        for name in ("sticker", "cut", "name", "extra/deep"):
            files[f"{FIXTURE}/sfx/{name}.wav"] = f"{name} sound".encode()
    if music:
        style = f'music = "{FIXTURE}/music"\n' + style
        for name, seconds in music:
            files[f"{FIXTURE}/music/{name}.mp3"] = f"seconds={seconds}".encode()
    if style:
        toml = toml.replace("\n[style.fonts.display]", style + "\n[style.fonts.display]", 1)
    if talking:
        toml = toml.replace("\n# A brand pack block", '\n[presenter.talking]\nbase = ["spiega", "indica", "ciao"]\n\n# A brand pack block', 1)
        base = f"{FIXTURE}/presenter/base"
        for pose in TALKING:
            fit = {"pose": pose, "mouths": {v: {"file": f"mouths/{pose}/{v}.png", "x": 1, "y": 1, "w": 2, "h": 1} for v in VISEMES}}
            if pose in ("spiega", "indica"):
                fit["eyelids"] = {"file": f"eyelids/{pose}.png", "x": 1, "y": 0, "w": 2, "h": 1}
                files[f"{base}/eyelids/{pose}.png"] = PATCH
            files[f"{base}/mouth-fit-{pose}.json"] = json.dumps(fit).encode()
            for v in VISEMES:
                files[f"{base}/mouths/{pose}/{v}.png"] = PATCH
        files[f"{base}/foglio.png"] = POSE
        files[f"{base}/mouth-sheet-spiega.png"] = POSE
    files[f"{FIXTURE}/brand.toml"] = (toml + brand).encode()
    files["reelforge.toml"] = CONFIG.format(brand=FIXTURE, language=language, formats=formats, extra=extra).encode()
    files["content/bozze/.keep"] = b""
    files["out/.keep"] = b""
    for name, (copy, facts, others) in (posts or {}).items():
        folder = f"content/bozze/{name}"
        files[f"{folder}/copy.json"] = json.dumps(copy, ensure_ascii=False, indent=2).encode()
        if facts is not None:
            files[f"{folder}/facts.json"] = facts.encode() if isinstance(facts, str) else json.dumps(facts, ensure_ascii=False).encode()
        for path, data in others.items():
            files[f"{folder}/{path}"] = data
    return files


def plain_money(posts: tuple = ("compound-interest", "week-in-review")) -> dict:
    """The example project of the engine's README: the brand pack of examples/brand (a mark, variable
    fonts, no presenter) and the posts of examples/posts."""
    files = tree(REPO / "examples/brand", "brand")
    files["reelforge.toml"] = CONFIG.format(brand="brand", language="en", formats='["reel", "carousel", "image"]', extra="").encode()
    files["out/.keep"] = b""
    for name in posts:
        files[f"content/bozze/{name}/copy.json"] = (REPO / f"examples/posts/{name}/copy.json").read_bytes()
        files[f"content/bozze/{name}/facts.json"] = json.dumps(EXAMPLE_FACTS[name], ensure_ascii=False).encode()
    return files


def wav(seconds: float, rate: int = 8000) -> bytes:
    frames = round(seconds * rate)
    head = b"RIFF" + (36 + frames * 2).to_bytes(4, "little") + b"WAVEfmt " + (16).to_bytes(4, "little")
    head += (1).to_bytes(2, "little") + (1).to_bytes(2, "little") + rate.to_bytes(4, "little") + (rate * 2).to_bytes(4, "little")
    head += (2).to_bytes(2, "little") + (16).to_bytes(2, "little") + b"data" + (frames * 2).to_bytes(4, "little")
    return head + bytes(frames * 2)


def voices(starts, seconds=9.0, track=TRACK) -> dict:
    """The voices folder of a post: voice.wav, timings.json with `starts` as written (an int stays
    an int) and the presenter track."""
    found = {"voices/voice.wav": wav(seconds), "voices/timings.json": json.dumps([{"n": i + 1, "start": s} for i, s in enumerate(starts)]).encode()}
    if track is not None:
        found["voices/presenter-track.json"] = json.dumps(track).encode()
    return found


def explainer(**changes) -> dict:
    return {**EXPLAINER, **changes}


# ---------------------------------------------------------------------------------------------
# Running the oracle


def encoded(data: bytes) -> str | dict:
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


def masked(name: str, value):
    """What differs by nature between two runs and two engines: the zip of a delivery (the times
    of its files) and the digests of delivery.json."""
    if name.endswith(".zip"):
        return "<zip>"
    if name.endswith("delivery.json") and isinstance(value, str):
        return re.sub(r"[0-9a-f]{64}", "<sha256>", value)
    return value


def changes(before: dict, after: dict, root: Path) -> tuple[dict, list]:
    written = {}
    for name, data in after.items():
        # A zip of a delivery is written again at each delivery, with the times of its files: its
        # bytes depend on the clock, so it is listed whenever it is there.
        if before.get(name) != data or name.endswith(".zip"):
            value = encoded(data)
            written[name] = masked(name, stable(value, root) if isinstance(value, str) else value)
    return written, sorted(set(before) - set(after))


def command(scratch: Scratch, name: str, files: dict, *steps, port: dict | None = None, env: dict | None = None) -> dict:
    """A case of `reelforge` steps; a step is its argv, or (argv, env) with the fakes' settings."""
    root = scratch.root(files)
    calls = root.parent / f"{root.name}.calls"
    done_steps = []
    for step in steps:
        argv, extra = step if isinstance(step, tuple) else (step, {})
        calls.write_text("")
        before = snapshot(root)
        settings = {**(env or {}), **extra}
        given = {k: v.replace("<ROOT>", str(root)) for k, v in settings.items()}
        done = subprocess.run([sys.executable, "-c", COMMAND, *argv], cwd=root, capture_output=True, text=True,
                              env={**ENV, **given, CALLS: str(calls)})
        if "Traceback" in done.stderr:
            raise SystemExit(f"{name}: the oracle crashed\n{done.stderr}")
        written, removed = changes(before, snapshot(root), root)
        recorded = [json.loads(stable(line, root)) for line in calls.read_text().splitlines()]
        found = {"argv": argv, "expected": {"stdout": stable(done.stdout, root), "stderr": stable(done.stderr, root),
                                            "exit": done.returncode, "written": written, "removed": removed, "calls": recorded}}
        if settings:
            found["env"] = settings
        done_steps.append(found)
    case = {"case": name, "files": {p: encoded(d) for p, d in files.items()}, "steps": done_steps}
    if port:
        case["port"] = port
    return case


# ---------------------------------------------------------------------------------------------
# The cases

# What the port changes in the engine's test project: the TypeScript twins of the brand pack's
# Python model and block (packages/forge/test/models/fixtures/engine/brand) in place of the .py files.
TWINS = {"twins": FIXTURE, f"{FIXTURE}/models/scheda.py": None, f"{FIXTURE}/blocks/closing/__init__.py": None}


def cases(scratch: Scratch) -> list:
    figure = {"figura.png": FIGURE}
    faro = {"faro": (EXPLAINER, EXPLAINER_FACTS, figure)}
    talking = {"faro": (EXPLAINER, EXPLAINER_FACTS, {**figure, **voices((0.0, 1.5, 5.0, 6.5))})}
    whole = {"faro": (EXPLAINER, EXPLAINER_FACTS, {**figure, **voices((0, 2, 5, 7))})}
    illustrated = explainer(slides=[{**slide, "image": "giro.gif"} if slide.get("kind") == "image" else slide for slide in EXPLAINER["slides"]])
    three_toml = (f'\n[three]\nfolder = "{FIXTURE}/three"\nlibrary = "{FIXTURE}/three/node_modules/three/build/three.module.min.js"\n'
                  f'stage = "studio/lights"\n\n[three.imports]\n"studio/lights" = "lights.mjs"\n')
    catalog = [{"id": "robot", "revision": 3, "source": "robot.mjs", "defaults": {"gaze": 0, "expression": "neutro"},
                "limits": {"gaze": [-30, 30]}, "values": {"expression": ["neutro", "felice"]}}]
    scene = {"kind": "scene3d", "tag": "3D", "title": "Il robot", "instances": [{"id": "r", "model": "robot", "position": [0, 0.5, 0], "controls": {"gaze": 10}}]}
    three_files = {
        f"{FIXTURE}/three/catalog.json": json.dumps(catalog).encode(),
        f"{FIXTURE}/three/robot.mjs": b"export function createModel() {}\n",
        f"{FIXTURE}/three/lights.mjs": b"export function illuminate() {}\n",
        f"{FIXTURE}/three/node_modules/three/build/three.module.min.js": b"// three\n",
        f"{FIXTURE}/three/.hidden": b"hidden",
    }
    three = {**fixture(posts={"robot": (explainer(slides=[EXPLAINER["slides"][0], scene]), EXPLAINER_FACTS, {})}, brand=three_toml), **three_files}
    week = json.loads((REPO / "examples/posts/week-in-review/copy.json").read_text())
    gsap = {**fixture(posts=faro), "vendor/gsap.min.js": b"/* gsap */\n"}
    failing = json.dumps({"layout": {"findings": [
        {"time": 1.25, "selector": ".title", "message": "text overflows its box", "severity": "warning"},
        {"time": 2, "message": "an entrance", "severity": "info"},
        {"time": 3.04, "selector": "#card", "message": "cut", "severity": "error"}]}})
    return [
        command(scratch, "sync of the engine's test project", fixture(), ["sync"], port=TWINS),
        command(scratch, "fill of the explainer", fixture(posts=faro), ["fill", "faro"], ["fill", "faro"], port=TWINS),
        command(scratch, "render of the explainer", fixture(posts=faro), ["render", "faro"], ["render", "faro"], port=TWINS),
        command(scratch, "render of each piece", fixture(posts=faro),
                ["render", "faro", "carousel"], ["render", "faro", "carosello"], ["render", "faro", "image"],
                ["render", "faro", "immagine"], ["render", "faro", "reel"], ["render", "faro", "caption"],
                ["render", "faro", "didascalia"], ["render", "faro", "nothing"], port=TWINS),
        command(scratch, "a talking presenter with music and effects",
                fixture(posts=talking, talking=True, sfx=True, music=(("corta", 3), ("lunga", 60), ("media", 45))),
                ["render", "faro"], port=TWINS),
        command(scratch, "int starts in timings.json",
                fixture(posts=whole, talking=True, sfx=True), ["fill", "faro"], port=TWINS),
        command(scratch, "music shorter than the reel", fixture(posts=faro, music=(("corta", 3),)), ["fill", "faro"], port=TWINS),
        command(scratch, "an animated illustration",
                fixture(posts={"giro": (illustrated, EXPLAINER_FACTS, {**figure, "giro.gif": GIF})}),
                ["fill", "giro"], ["render", "giro", "carousel"], port=TWINS),
        command(scratch, "a 3D scene", three, ["render", "robot"], ["three", "preview", "robot", "gaze=-5"], port=TWINS),
        command(scratch, "the card of the brand pack", fixture(posts={"lumen": (
            json.loads((REPO / FIXTURE / "esempi/scheda/copy.json").read_text()),
            (REPO / FIXTURE / "esempi/scheda/facts.json").read_text(), {})}), ["render", "lumen"], port=TWINS),
        command(scratch, "a promo and a meme", fixture(posts={
            "offerta": (PROMO, {"research": [{"url": "https://www.dati.example/stock-option", "fact": "1.200 startup"}]}, {}),
            "meme": (MEME, None, {"meme.png": POSE})}), ["render", "offerta"], ["render", "meme"], port=TWINS),
        command(scratch, "the examples of the README", plain_money(), ["render", "compound-interest"], ["render", "week-in-review"]),
        command(scratch, "a news recap in a project without a presenter", plain_money(posts=("week-in-review",)),
                ["fill", "week-in-review", "--out=elsewhere"]),
        command(scratch, "a trial post", {**fixture(), "prove/faro/copy.json": json.dumps(EXPLAINER).encode(),
                                          "prove/faro/facts.json": EXPLAINER_FACTS.encode(), "prove/faro/figura.png": FIGURE},
                ["render", "faro", "--example"], port=TWINS),
        command(scratch, "a check that fails", fixture(posts=faro),
                (["render", "faro"], {"FAKE_CHECK": failing}), (["render", "faro"], {"FAKE_CHECK_EXIT": "1"}), port=TWINS),
        command(scratch, "GSAP from REELFORGE_GSAP_PATH", gsap, (["fill", "faro"], {"REELFORGE_GSAP_PATH": "vendor/gsap.min.js"}),
                (["fill", "faro"], {"REELFORGE_GSAP_PATH": "vendor/missing.js"}), port=TWINS),
        command(scratch, "deliver", fixture(posts=faro), ["deliver", "faro"], ["deliver", "faro", "--json"], ["deliver", "faro", "--force"], port=TWINS),
        command(scratch, "a carousel-only post and a week with too few news", fixture(posts={
            "solo": (explainer(formats=["carousel"]), EXPLAINER_FACTS, figure),
            "week": (week | {"news": week["news"][:2]}, json.dumps(EXAMPLE_FACTS["week-in-review"]), {})}),
                ["render", "solo"], ["fill", "week"], port=TWINS),
    ]


def main() -> None:
    found = importlib.metadata.version("instagram-reel-forge")
    if found != EXPECTED:
        sys.exit(f"generate.py needs ReelForge {EXPECTED}, found {found}")
    with tempfile.TemporaryDirectory() as top:
        scratch = Scratch(Path(top).resolve())
        found_cases = {"commands": cases(scratch)}
    (HERE / "cases.json").write_text(json.dumps(found_cases, ensure_ascii=False, indent=1) + "\n")


if __name__ == "__main__":
    main()
