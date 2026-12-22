"""Writes the golden cases of contracts/presenter from ReelForge, the oracle of the port.

Run it from a ReelForge checkout at the commit named in contracts/presenter/README.md, with the
`outfit` extra (numpy and Pillow):

    uv sync --extra outfit
    uv run python <socialForge>/contracts/presenter/golden/generate.py

Every input is drawn here, deterministically: small sheets and poses of flat shapes on flat
backgrounds (the mouth and eyelid sheets of ReelForge's own tests, in PNG, JPEG and WebP), and
Talking Explainer mascots as ReelForge's tests build them. The command cases write a small
project into a temporary folder, run `python -m reelforge <argv>` in it and keep stdout, stderr,
the exit code and every file the command wrote or changed; the library cases call the engine's
functions. The temporary root becomes `<ROOT>`. A binary file (an image) is kept once in files/,
named by its content, and a case names it as {"file": "files/<name>"}. The cases are data: the
TypeScript tests read them and never run this.
"""

import base64
import hashlib
import importlib.metadata
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

from reelforge import blinks, brand, presenter

EXPECTED = "0.16.0"
HERE = Path(__file__).resolve().parent
FILES = HERE / "files"
ENGINE = Path(presenter.__file__).resolve().parents[2]

BASE_CONFIG = """\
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
type = "educational"
language = "en"
"""
BASE_BRAND = """\
[identity]
name = "Base"

[style]
tokens = "brand/tokens.css"

[style.fonts.display]
family = "Base Display"
file = "brand/display.woff2"
weight = "700"

[style.fonts.body]
family = "Base Body"
file = "brand/body.woff2"
weight = "400"
"""
PRESENTER = """
[presenter]
folder = "brand/presenter"
base_outfit = "base"
poses = ["ciao", "spiega"]
expressions = [["sorpresa", "sorride", "perplessa", "decisa", "ride", "boh"]]
"""

# The heads of ReelForge's tests (tests/test_mouths.py): skin, hair, two eyes and a mouth.
SKIN, INK, HAIR, BODY = (236, 196, 168), (30, 20, 20), (90, 50, 30), (60, 90, 160)
SHAPES = {
    "neutral": (0.42, 0.71, 0.58, 0.73),
    "closed": (0.40, 0.70, 0.60, 0.74),
    "small": (0.44, 0.68, 0.56, 0.76),
    "open": (0.42, 0.66, 0.58, 0.80),
    "wide": (0.36, 0.68, 0.64, 0.78),
    "round": (0.45, 0.66, 0.55, 0.80),
    "fv": (0.40, 0.69, 0.60, 0.75),
}
CELLS = ["neutral", "closed", "small", "open", "wide", "round", "fv"]


def draw_head(pixels, left: float, top: float, size: float, mouth: str, eyes_closed: bool = False) -> None:
    rows, cols = np.indices(pixels.shape[:2])
    y, x = (rows - top) / size, (cols - left) / size

    def disc(cy: float, cx: float, r: float):
        return (y - cy) ** 2 + (x - cx) ** 2 < r**2

    face = disc(0.5, 0.5, 0.45)
    pixels[face] = SKIN
    pixels[face & (y < 0.25)] = HAIR
    pixels[disc(0.42, 0.35, 0.06) | disc(0.42, 0.65, 0.06)] = INK
    pixels[disc(0.40, 0.37, 0.02) | disc(0.40, 0.67, 0.02)] = (255, 255, 255)
    x0, y0, x1, y1 = SHAPES[mouth]
    pixels[(x >= x0) & (x < x1) & (y >= y0) & (y < y1)] = (150, 30, 40)
    if mouth == "fv":
        pixels[(x >= x0) & (x < x1) & (y >= y0) & (y < y0 + 0.02)] = (250, 250, 250)
    if eyes_closed:
        for cx in (0.35, 0.65):
            eye = (y - 0.42) ** 2 + (x - cx) ** 2 < 0.07**2
            pixels[eye] = SKIN
            pixels[eye & (abs(y - 0.44) < 0.012)] = INK


def encoded(pixels, fmt: str, mode: str | None = None, **options) -> bytes:
    out = io.BytesIO()
    Image.fromarray(pixels, mode).save(out, fmt, **options)
    return out.getvalue()


def mouth_sheet(empty: str | None = None, same: bool = False, cell: int = 200) -> np.ndarray:
    """A white 4×2 sheet of `cell`-pixel cells, a head per cell in the mouth sheet order, each a
    little off the centre of its cell; the cell of `empty` stays white; with `same` every head
    has the neutral mouth."""
    pixels = np.full((2 * cell, 4 * cell, 3), 255, np.uint8)
    size = cell * 0.75
    for n, mouth in enumerate(CELLS):
        if mouth != empty:
            nudge = (n * 3) % 7 - 3
            left = cell * (n % 4) + cell / 8 + nudge
            draw_head(pixels, left, cell * (n // 4) + cell / 8 - nudge, size, "neutral" if same else mouth)
    return pixels


def eyelid_sheet(empty: bool = False) -> np.ndarray:
    pixels = np.full((200, 400, 3), 255, np.uint8)
    draw_head(pixels, 25, 25, 150, "neutral")
    if not empty:
        draw_head(pixels, 227, 23, 150, "neutral", eyes_closed=True)
    return pixels


def pose(scale: float = 1, head: bool = True) -> np.ndarray:
    """A 260×420 pose (times `scale`) on a transparent background: a body and, at (90, 40), a
    75-pixel head with the neutral mouth (half the size of the sheet's)."""
    h, w = round(420 * scale), round(260 * scale)
    pixels = np.full((h, w, 3), 255, np.uint8)
    pixels[round(110 * scale) : round(400 * scale), round(60 * scale) : round(200 * scale)] = BODY
    if head:
        draw_head(pixels, 90 * scale, 40 * scale, 75 * scale, "neutral")
    alpha = np.where((pixels != 255).any(axis=2), 255, 0).astype(np.uint8)
    return np.dstack([pixels, alpha])


# The mascot of ReelForge's tests (tests/test_import_mascot.py).
VISEMES = ["closed", "small", "open", "wide", "round", "fv"]
WIDTH, HEIGHT = 60, 100
EYES = ((20, 16, 25, 21), (35, 16, 40, 21))
MOUTH = {"x": 24, "y": 30, "w": 12, "h": 6}
FACES = ["blink", "happy", "neutral", "thinking"]
FX = ["coffee-ring", "confetti", "question", "sparkle-burst", "steam"]


def png(pixels, mode: str = "RGBA") -> bytes:
    return encoded(pixels, "PNG", mode)


def pose_pixels(blink: bool = False):
    pixels = np.zeros((HEIGHT, WIDTH, 4), np.uint8)
    pixels[10:40, 15:45] = (*SKIN, 255)
    pixels[10:15, 15:45] = (*HAIR, 255)
    pixels[40:95, 18:42] = (*BODY, 255)
    for left, top, right, bottom in EYES:
        if blink:
            pixels[bottom - 1 : bottom, left:right] = (*INK, 255)
        else:
            pixels[top:bottom, left:right] = (*INK, 255)
    return pixels


def mouth_patch(n: int):
    pixels = np.zeros((MOUTH["h"], MOUTH["w"], 4), np.uint8)
    pixels[1:-1, 2:-2] = (120 + 20 * n, 30, 40, 255)
    return pixels


def mascot(prefix: str = "mascot", low: bool = False, extras: bool = False) -> dict:
    talking = ["explain", "point"] + (["sit"] if low else [])
    files = {}
    for name in ["walk", *talking]:
        files[f"{prefix}/poses/{name}.png"] = png(pose_pixels())
    for name in ["explain"] + (["sit"] if low else []):
        files[f"{prefix}/poses/{name}-blink.png"] = png(pose_pixels(blink=True))
    for name in talking:
        for n, viseme in enumerate(VISEMES):
            files[f"{prefix}/mouths/{name}/{viseme}.png"] = png(mouth_patch(n))
    mouth_fit = {name: {**MOUTH, "score": 0.3 if name == "sit" else 0.9} for name in talking}
    blink_fit = {
        "explain": {"score": 0.9, "scale": 0.5, "x": 15, "y": 10, "blink": True},
        "point": {"score": 0.9, "scale": 0.5, "x": 15, "y": 10, "blink": False},
        "walk": {"score": 0.65, "scale": 0.2, "x": 15, "y": 10, "blink": False},
    }
    if low:
        blink_fit["sit"] = {"score": 0.3, "scale": 0.5, "x": 15, "y": 10, "blink": True}
    files[f"{prefix}/mouth-fit.json"] = json.dumps(mouth_fit)
    files[f"{prefix}/blink-fit.json"] = json.dumps(blink_fit)
    if extras:
        for n, face in enumerate([*FACES, "mouth-open", "mouth-closed"]):
            pixels = np.zeros((60, 60, 4), np.uint8)
            pixels[5:55, 5:55] = (*SKIN, 255)
            pixels[40:44, 20 + n : 40] = (*INK, 255)
            files[f"{prefix}/faces/{face}.png"] = png(pixels)
        for n, sticker in enumerate(FX):
            files[f"{prefix}/fx/{sticker}.png"] = png(np.full((8, 8, 4), 40 * n, np.uint8))
        files[f"{prefix}/manifest.json"] = json.dumps({"poses/explain": {"sheet": "poses.jpg"}})
        for review in ("_review.png", "_mouth-review.png", "_blink-review.png"):
            files[f"{prefix}/{review}"] = png(np.full((4, 4, 4), 200, np.uint8))
        files[f"{prefix}/poses.jpg"] = b"the original pose sheet"
    return files


def project(presenter_table: str | None = PRESENTER, **extra) -> dict:
    files = {"reelforge.toml": BASE_CONFIG, "brand/brand.toml": BASE_BRAND + (presenter_table or "")}
    files.update(extra)
    return files


def with_pose(files: dict, name: str = "spiega", pixels=None) -> dict:
    return {**files, f"brand/presenter/base/{name}.png": png(pose() if pixels is None else pixels)}


def stored(data: bytes, name: str) -> dict:
    """The binary file kept once in files/, named by its content."""
    suffix = Path(name).suffix or ".bin"
    kept = f"{hashlib.sha256(data).hexdigest()[:16]}{suffix}"
    FILES.mkdir(exist_ok=True)
    (FILES / kept).write_bytes(data)
    return {"file": f"files/{kept}"}


def content(data: bytes, name: str):
    """A file of a case: its text when it is UTF-8 and not an image, else a file of files/."""
    if Path(name).suffix.lower() not in (".png", ".jpg", ".jpeg", ".webp"):
        try:
            return data.decode("utf-8")
        except UnicodeDecodeError:
            pass
    return stored(data, name)


def snapshot(root: Path) -> dict:
    return {
        str(path.relative_to(root)): path.read_bytes()
        for path in sorted(root.rglob("*"))
        if path.is_file()
    }


class Scratch:
    def __init__(self, top: Path) -> None:
        self.top = top
        self.count = 0

    def root(self) -> Path:
        self.count += 1
        root = self.top / f"case-{self.count}"
        root.mkdir()
        return root


def command(scratch: Scratch, name: str, files: dict, argv: list[str], cwd: str = "", dirs: tuple = ()) -> dict:
    root = scratch.root()
    for path, data in files.items():
        (root / path).parent.mkdir(parents=True, exist_ok=True)
        (root / path).write_bytes(data.encode() if isinstance(data, str) else data)
    if cwd and not (root / cwd).exists():
        dirs = (*dirs, cwd)
    for path in dirs:
        (root / path).mkdir(parents=True, exist_ok=True)
    before = snapshot(root)
    env = {**os.environ, "PYTHONHASHSEED": "0"}
    done = subprocess.run(
        [sys.executable, "-m", "reelforge", *argv],
        cwd=root / cwd,
        capture_output=True,
        text=True,
        env=env,
    )
    after = snapshot(root)
    written = {path: content(data, path) for path, data in after.items() if before.get(path) != data}
    gone = sorted(set(before) - set(after))
    stable = lambda text: text.replace(str(root), "<ROOT>")  # noqa: E731
    if "Traceback" in done.stderr:
        raise SystemExit(f"{name}: the engine crashed\n{done.stderr}")
    found = {
        "case": name,
        "files": {path: content(data.encode() if isinstance(data, str) else data, path) for path, data in files.items()},
        "cwd": cwd,
        "argv": argv,
        "expected": {
            "stdout": stable(done.stdout),
            "stderr": stable(done.stderr),
            "exit": done.returncode,
            "written": {path: stable(value) if isinstance(value, str) else value for path, value in written.items()},
        },
    }
    if dirs:
        found["dirs"] = list(dirs)
    if gone:
        found["expected"]["removed"] = gone
    return found


def mouths_cases(scratch: Scratch) -> list:
    sheet = mouth_sheet()
    base = with_pose(project())
    as_png, as_jpeg = png(sheet, "RGB"), encoded(sheet, "JPEG", quality=92)
    as_webp = encoded(sheet, "WEBP", quality=90)
    fit_with_eyelids = json.dumps(
        {
            "pose": "spiega",
            "eyelids": {"file": "eyelids/spiega.png", "sheet": "eyelid-sheet-spiega.png", "scale": 0.5, "match": 0.97, "x": 96, "y": 52, "w": 63, "h": 22},
        },
        indent=2,
    )
    cases = [
        ("a PNG mouth sheet", {**base, "bocche.png": as_png}, ["mouths", "bocche.png", "base", "spiega"]),
        ("a JPEG mouth sheet", {**base, "bocche.jpg": as_jpeg}, ["mouths", "bocche.jpg", "base", "spiega"]),
        ("a WebP mouth sheet", {**base, "sheets/bocche.webp": as_webp}, ["mouths", "./sheets//bocche.webp", "base", "spiega"]),
        ("the eyelids of the pose stay in its fit file", {**base, "bocche.png": as_png, "brand/presenter/base/mouth-fit-spiega.json": fit_with_eyelids}, ["mouths", "bocche.png", "base", "spiega"]),
        ("a fit file that is not JSON is written anew", {**base, "bocche.png": as_png, "brand/presenter/base/mouth-fit-spiega.json": "{not json"}, ["mouths", "bocche.png", "base", "spiega"]),
        ("the kept sheet cut again", {**base, "brand/presenter/base/mouth-sheet-spiega.png": as_png}, ["mouths", "brand/presenter/base/mouth-sheet-spiega.png", "base", "spiega"]),
        ("a pose twice as large (searched on a smaller copy)", {**with_pose(project(), pixels=pose(2)), "bocche.png": as_png}, ["mouths", "bocche.png", "base", "spiega"]),
        ("a sheet of small cells", {**base, "bocche.png": png(mouth_sheet(cell=120), "RGB")}, ["mouths", "bocche.png", "base", "spiega"]),
        ("from a subfolder, with the engine options", {**base, "bocche.png": as_png}, ["mouths", "../bocche.png", "base", "spiega", "--example"], "content"),
        ("an unknown pose", {**base, "bocche.png": as_png}, ["mouths", "bocche.png", "base", "vola"]),
        ("an outfit without the pose", {**base, "bocche.png": as_png}, ["mouths", "bocche.png", "formale", "spiega"]),
        ("a sheet that is not an image", {**base, "bocche.png": "non è un'immagine"}, ["mouths", "bocche.png", "base", "spiega"]),
        ("a sheet that does not exist", base, ["mouths", "manca.png", "base", "spiega"]),
        ("a sheet with an empty cell", {**base, "bocche.png": png(mouth_sheet(empty="round"), "RGB")}, ["mouths", "bocche.png", "base", "spiega"]),
        ("a sheet whose mouths do not change", {**base, "bocche.png": png(mouth_sheet(same=True), "RGB")}, ["mouths", "bocche.png", "base", "spiega"]),
        ("a pose without the head of the sheet", {**with_pose(project(), pixels=pose(head=False)), "bocche.png": as_png}, ["mouths", "bocche.png", "base", "spiega"]),
        ("a brand pack without a presenter", {**project(None), "bocche.png": as_png}, ["mouths", "bocche.png", "base", "spiega"]),
        ("--provider is not for this command", {**base, "bocche.png": as_png}, ["mouths", "bocche.png", "base", "spiega", "--provider=codex"]),
        ("no reelforge.toml", {"bocche.png": as_png}, ["mouths", "bocche.png", "base", "spiega"]),
    ]
    return [command(scratch, name, *rest) for name, *rest in cases]


def eyelids_cases(scratch: Scratch) -> list:
    base = with_pose(project())
    sheet = png(eyelid_sheet(), "RGB")
    with_mouths = command(scratch, "(setup)", {**base, "bocche.png": png(mouth_sheet(), "RGB")}, ["mouths", "bocche.png", "base", "spiega"])
    cut = {path: value for path, value in with_mouths["expected"]["written"].items()}
    after_mouths = {**base}
    for path, value in cut.items():
        after_mouths[path] = value if isinstance(value, str) else (HERE / value["file"]).read_bytes()
    after_mouths = {path: value.replace("<ROOT>", "") if isinstance(value, str) else value for path, value in after_mouths.items()}
    cases = [
        ("a PNG eyelid sheet", {**base, "palpebre.png": sheet}, ["eyelids", "palpebre.png", "base", "spiega"]),
        ("a WebP eyelid sheet", {**base, "palpebre.webp": encoded(eyelid_sheet(), "WEBP", lossless=True)}, ["eyelids", "palpebre.webp", "base", "spiega"]),
        ("the mouths of the pose stay in its fit file", {**after_mouths, "palpebre.png": sheet}, ["eyelids", "palpebre.png", "base", "spiega"]),
        ("a sheet without the closed eyes", {**base, "palpebre.png": png(eyelid_sheet(empty=True), "RGB")}, ["eyelids", "palpebre.png", "base", "spiega"]),
        ("an unknown pose", {**base, "palpebre.png": sheet}, ["eyelids", "palpebre.png", "base", "vola"]),
        ("an outfit without the pose", {**base, "palpebre.png": sheet}, ["eyelids", "palpebre.png", "formale", "spiega"]),
        ("a brand pack without a presenter", {**project(None), "palpebre.png": sheet}, ["eyelids", "palpebre.png", "base", "spiega"]),
    ]
    return [command(scratch, name, *rest) for name, *rest in cases]


def mascot_cases(scratch: Scratch) -> list:
    base = project()
    plain = mascot()
    full = mascot(extras=True)
    approved = {"brand/presenter/base/explain.png": "approved"}

    def changed(files: dict, path: str, data) -> dict:
        return {**files, path: data}

    def dropped(files: dict, path: str) -> dict:
        return {key: value for key, value in files.items() if key != path}

    def entry_dropped(files: dict, file: str, pose_name: str) -> dict:
        table = json.loads(files[file])
        del table[pose_name]
        return {**files, file: json.dumps(table)}

    off_head = pose_pixels(blink=True)
    off_head[18:21, 50:56] = (*INK, 255)
    full_mouth = np.zeros((HEIGHT, WIDTH, 4), np.uint8)
    full_mouth[31:35, 26:34] = (200, 30, 40, 255)
    cases = [
        ("a mascot with talking and plain poses", {**base, **plain}, ["import-mascot", "mascot", "base"]),
        ("a mascot with faces, stickers and sources", {**base, **full}, ["import-mascot", "mascot", "base"]),
        ("a pose with a low fit score is imported plain", {**base, **mascot(low=True)}, ["import-mascot", "mascot", "base"]),
        ("without faces the head is the pose times the scale", {**base, **changed(plain, "mascot/poses/explain-blink.png", png(off_head))}, ["import-mascot", "mascot", "base"]),
        ("a mouth patch the size of the pose is cut to its box", {**base, **changed(plain, "mascot/mouths/explain/open.png", png(full_mouth))}, ["import-mascot", "mascot", "base"]),
        ("an existing outfit stops the import", {**base, **plain, **approved}, ["import-mascot", "mascot", "base"]),
        ("--force replaces the existing outfit and sources", {**base, **full, **approved, "brand/presenter/base/stale.png": png(np.zeros((2, 2, 4), np.uint8)), "brand/presenter/base-source/old.txt": "old"}, ["import-mascot", "mascot", "base", "--force"]),
        ("the stickers are added to an fx folder already there", {**base, **full, "brand/fx/other.png": png(np.full((3, 3, 4), 9, np.uint8))}, ["import-mascot", "mascot", "base"]),
        ("into a new outfit beside the base", {**base, **plain, **approved}, ["import-mascot", "./mascot/", "nuovo"]),
        ("a blink frame of another size writes nothing", {**base, **changed(full, "mascot/poses/explain-blink.png", png(np.zeros((10, 10, 4), np.uint8)))}, ["import-mascot", "mascot", "base"]),
        ("a blink frame with the eyes open", {**base, **changed(plain, "mascot/poses/explain-blink.png", png(pose_pixels()))}, ["import-mascot", "mascot", "base"]),
        ("a missing pose PNG", {**base, **dropped(plain, "mascot/poses/point.png")}, ["import-mascot", "mascot", "base"]),
        ("a missing mouth patch", {**base, **dropped(plain, "mascot/mouths/explain/wide.png")}, ["import-mascot", "mascot", "base"]),
        ("a missing mouth fit entry", {**base, **entry_dropped(plain, "mascot/mouth-fit.json", "point")}, ["import-mascot", "mascot", "base"]),
        ("a missing blink fit entry", {**base, **entry_dropped(plain, "mascot/blink-fit.json", "explain")}, ["import-mascot", "mascot", "base"]),
        ("mouth patches without a mouth fit entry", {**base, **entry_dropped(entry_dropped(plain, "mascot/mouth-fit.json", "point"), "mascot/mouth-fit.json", "explain"), "mascot/mouth-fit.json": json.dumps({"explain": {**MOUTH, "score": 0.9}, "ghost": {**MOUTH, "score": 0.9}})}, ["import-mascot", "mascot", "base"]),
        ("a fit file that is not JSON", {**base, **changed(plain, "mascot/mouth-fit.json", "{")}, ["import-mascot", "mascot", "base"]),
        ("a fit file that is not UTF-8", {**base, **changed(plain, "mascot/blink-fit.json", b"\xff\xfe")}, ["import-mascot", "mascot", "base"]),
        ("a fit file that is not a table of poses", {**base, **changed(plain, "mascot/blink-fit.json", json.dumps({"explain": {"x": 1}}))}, ["import-mascot", "mascot", "base"]),
        ("a folder that is not a mascot", {**base, "mascot/readme.txt": "no poses"}, ["import-mascot", "mascot", "base"]),
        ("a brand pack without a presenter", {**project(None), **plain}, ["import-mascot", "mascot", "base"]),
    ]
    return [command(scratch, name, *rest) for name, *rest in cases]


def outfit_cases(scratch: Scratch) -> list:
    """`outfit` and `expressions` need magick and rembg past their first checks: only those."""
    sheet = png(np.full((20, 30, 3), 255, np.uint8), "RGB")
    cases = [
        ("outfit: a brand pack without a presenter", {**project(None), "foglio.png": sheet}, ["outfit", "foglio.png", "base"]),
        ("expressions: a brand pack without a presenter", {**project(None), "e.png": sheet}, ["expressions", "e.png", "base", "1"]),
        ("expressions: a sheet the brand pack does not have", {**project(), "e.png": sheet}, ["expressions", "e.png", "base", "2"]),
        ("espressioni, the older name", {**project(), "e.png": sheet}, ["espressioni", "e.png", "base", "3"]),
        ("outfit: --provider is not for this command", {**project(), "foglio.png": sheet}, ["outfit", "foglio.png", "base", "--provider=codex"]),
    ]
    return [command(scratch, name, *rest) for name, *rest in cases]


def raw(array) -> dict:
    return {"shape": list(array.shape), "dtype": str(array.dtype), "data": base64.b64encode(np.ascontiguousarray(array).tobytes()).decode()}


def resample_cases() -> list:
    """Pillow's resize on small images of every mode and filter the presenter code uses."""
    rng = np.random.default_rng(16)
    filters = {"bilinear": Image.BILINEAR, "bicubic": Image.BICUBIC, "lanczos": Image.LANCZOS}
    sizes = [((23, 17), (9, 31)), ((16, 24), (16, 7)), ((11, 13), (29, 21)), ((30, 9), (7, 9))]
    found = []
    for mode in ("L", "RGB", "RGBA", "F"):
        for (w, h), (to_w, to_h) in sizes:
            for name, number in filters.items():
                if mode == "F":
                    pixels = (rng.random((h, w)) * 255).astype(np.float32)
                else:
                    pixels = rng.integers(0, 256, (h, w) if mode == "L" else (h, w, len(mode))).astype(np.uint8)
                    if mode == "RGBA":
                        pixels[..., 3] = rng.choice([0, 7, 128, 200, 255], (h, w))
                image = Image.fromarray(pixels, mode)
                found.append({"mode": mode, "filter": name, "size": [to_w, to_h], "input": raw(pixels), "output": raw(np.array(image.resize((to_w, to_h), number)))})
    return found


def decode_cases() -> list:
    """How Pillow decodes the sheets of the cases, PNG, JPEG and WebP (RGB)."""
    sheet = mouth_sheet()
    inputs = {
        "bocche.png": png(sheet, "RGB"),
        "bocche.jpg": encoded(sheet, "JPEG", quality=92),
        "bocche.webp": encoded(sheet, "WEBP", quality=90),
        "palpebre.webp": encoded(eyelid_sheet(), "WEBP", lossless=True),
    }
    found = []
    for name, data in inputs.items():
        rgb = np.array(Image.open(io.BytesIO(data)).convert("RGB"))
        found.append({"name": name, "file": stored(data, name), "rgb": stored(png(rgb, "RGB"), "decoded.png")})
    return found


def blink_cases() -> list:
    seeds = ["faro", "sole", "seed", "è-una-prova", "", *(f"post-{n}" for n in range(8))]
    found = []
    for seed in seeds:
        for seconds, starts in ((20.0, ()), (10, (2.0, 5.5)), (37.5, (1.6, 1.9, 2.2, 8.0, 8.4, 20.25)), (1.0, ())):
            found.append({"seed": seed, "seconds": seconds, "starts": list(starts), "track": blinks.track(seed, seconds, starts)})
    return found


def talking_cases(scratch: Scratch) -> list:
    """presenter.talking and blinks.eyelids on fit files, as render reads them."""
    fit = {
        "pose": "spiega",
        "sheet": "mouth-sheet-spiega.png",
        "scale": 0.5,
        "match": 0.97,
        "head": {"x": 90, "y": 40, "w": 75, "h": 75},
        "mouths": {viseme: {"file": f"mouths/spiega/{viseme}.png", "x": 113, "y": 85.5, "w": 29, "h": 19} for viseme in VISEMES},
        "eyelids": {"file": "eyelids/spiega.png", "x": 1, "y": "0", "w": 2, "h": 1},
    }
    fits = {
        "a fit file with mouths and eyelids": json.dumps(fit),
        "a fit file without eyelids": json.dumps({k: v for k, v in fit.items() if k != "eyelids"}),
        "eyelids null": json.dumps({**fit, "eyelids": None}),
        "not JSON": "{",
        "not UTF-8": b"\xc3\x28",
        "a list": "[1, 2]",
        "mouths a list": json.dumps({**fit, "mouths": [1]}),
        "a box without x": json.dumps({**fit, "mouths": {"open": {"file": "o.png", "y": 1, "w": 1, "h": 1}}, "eyelids": {"file": "e.png", "y": 1, "w": 1, "h": 1}}),
        "a box with a word for x": json.dumps({**fit, "mouths": {"open": {"file": "o.png", "x": "left", "y": 1, "w": 1, "h": 1}}, "eyelids": {"file": "e.png", "x": [1], "y": 1, "w": 1, "h": 1}}),
        "a box that is a string": json.dumps({**fit, "mouths": {"open": "o.png"}, "eyelids": 3}),
    }
    found = []
    for name, text in fits.items():
        root = scratch.root()
        folder = root / "presenter"
        (folder / "base").mkdir(parents=True)
        (folder / "base" / "spiega.png").write_bytes(png(pose()))
        (folder / "base" / "mouth-fit-spiega.json").write_bytes(text if isinstance(text, bytes) else text.encode())
        who = brand.Presenter(folder, "base", ("ciao", "spiega"), (), {}, {"base": ("spiega",)})
        result = {}
        for what, call in (("talking", lambda: presenter.talking(who, "base", "spiega")), ("eyelids", lambda: blinks.eyelids(who, "base", "spiega"))):
            try:
                value = call()
            except SystemExit as stop:
                result[what] = {"error": str(stop.code).replace(str(root), "<ROOT>")}
                continue
            if value is None:
                result[what] = None
            elif what == "talking":
                result[what] = {"pose": value.pose, "width": value.width, "height": value.height, "mouths": [[v, vars(p) | {"src": p.src.replace(str(root), "<ROOT>")}] for v, p in value.mouths]}
            else:
                result[what] = vars(value) | {"src": value.src.replace(str(root), "<ROOT>")}
        found.append({"case": name, "fit": content(text if isinstance(text, bytes) else text.encode(), "fit.json"), "expected": result})
    return found


def main() -> None:
    found = importlib.metadata.version("instagram-reel-forge")
    if found != EXPECTED:
        sys.exit(f"generate.py needs ReelForge {EXPECTED}, found {found}")
    shutil.rmtree(FILES, ignore_errors=True)
    with tempfile.TemporaryDirectory() as top:
        scratch = Scratch(Path(top).resolve())
        write = {
            "commands.json": mouths_cases(scratch) + eyelids_cases(scratch) + mascot_cases(scratch) + outfit_cases(scratch),
            "library.json": {
                "resample": resample_cases(),
                "decode": decode_cases(),
                "blinks": blink_cases(),
                "talking": talking_cases(scratch),
            },
        }
    for name, data in write.items():
        (HERE / name).write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n")


if __name__ == "__main__":
    main()
