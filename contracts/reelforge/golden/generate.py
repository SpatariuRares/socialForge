"""Writes the golden cases of contracts/reelforge from ReelForge, the oracle of the port.

Run it from a ReelForge checkout at the commit named in contracts/reelforge/README.md, with
ffmpeg on the PATH:

    uv run python <socialForge>/contracts/reelforge/golden/generate.py

It writes two things:

- `commands`: what cli.py v0.16.0 knows, read from the module and its source: USAGE (the
  docstring), COMMANDS, ALIASES, the help and engine options, the kinds of `image`, the pieces of
  `render`, the usage of `provider`, the sub-usage lines of `variants` and `three`, and the
  dispatch: every `case` of `run` (its pattern as source and the command word) and the commands
  `main` handles before `run` (hook-check, init, provider). The command map of packages/forge/src/cli
  is tested against it.
- `cases`: `reelforge <argv>` steps on small projects in temporary folders, each in a fresh
  process, with no fake: wrong command lines, the help, the aliases, the engine options, no
  project, and one cheap case per command (an error path where the command would need a Provider,
  ImageMagick or a browser: those run through the golden cases of their packages, with fakes). A
  step keeps stdout, stderr, the exit code and the files it wrote or removed. The temporary root
  becomes `<ROOT>`. The PATH is the system's folders and ffmpeg's, HOME is under the root: no
  Provider CLI is found.
"""

import ast
import base64
import importlib.metadata
import inspect
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from reelforge import cli, images, provider, render

EXPECTED = "0.16.0"
HERE = Path(__file__).resolve().parent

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
type = "educational"
language = "en"
formats = ["reel", "carousel", "image"]
"""

BRAND = """\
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
emoji = true
voice = "voice.md"
"""

COPY = json.dumps({
    "format": "explainer",
    "name": "Compound interest",
    "hook": "Saving every month? Here is what happens. 📈",
    "emoji": "📈",
    "reel_seconds": 60,
    "caption": "Saving every month? Here is what happens. 📈\n\nDetails inside.",
    "slides": [
        {"tag": "Step one", "title": "Point one", "text": "Short detail one for testing."},
        {"tag": "Step two", "title": "Point two", "text": "Short detail two for testing."},
        {"tag": "Step three", "title": "Point three", "text": "Short detail three for testing."},
    ],
}, ensure_ascii=False)

PLAIN = {
    "reelforge.toml": CONFIG,
    "brand/brand.toml": BRAND,
    "brand/voice.md": "# Voice\n",
    "brand/tokens.css": ":root {}\n",
    "brand/display.woff2": "font",
    "brand/body.woff2": "font",
    "content/drafts/post/copy.json": COPY,
    "content/approved/.keep": "",
    "content/published/.keep": "",
    "out/.keep": "",
    "examples/.keep": "",
    "home/.keep": "",
}


def clip() -> str:
    """A one-second 64×64 MP4 with a tone, made by ffmpeg, as base64."""
    with tempfile.TemporaryDirectory() as folder:
        target = Path(folder) / "clip.mp4"
        subprocess.run(
            ["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i",
             "testsrc=size=64x64:rate=10:duration=1", "-f", "lavfi", "-i",
             "sine=frequency=440:duration=1", "-shortest", "-c:v", "libx264", "-pix_fmt",
             "yuv420p", "-c:a", "aac", "-fflags", "+bitexact", "-flags:v", "+bitexact",
             "-flags:a", "+bitexact", "-map_metadata", "-1", str(target)],
            check=True,
        )
        return base64.b64encode(target.read_bytes()).decode()


def step(*argv: str, cwd: str = "", stdin: str = "") -> dict:
    found = {"argv": list(argv)}
    if cwd:
        found["cwd"] = cwd
    if stdin:
        found["stdin"] = stdin
    return found


def case(name: str, files: dict, *steps: dict) -> dict:
    return {"case": name, "files": files, "steps": list(steps)}


def cases(movie: str) -> list[dict]:
    with_clip = PLAIN | {"clip.mp4": {"base64": movie}}
    empty = {"empty/.keep": "", "home/.keep": ""}
    usage = [
        [], ["bogus"], ["check"], ["check", "a", "b"], ["info", "x"], ["info", "--yaml"],
        ["sync", "x"], ["reference", "x"], ["facts", "a"], ["fill"], ["render"],
        ["render", "post", "bogus"], ["render", "post", "reel", "x"], ["deliver"],
        ["deliver", "-x"], ["deliver", "post", "--bogus"], ["handoff"], ["handoff", "a", "b"],
        ["handoff", "--approved", "x"], ["handoff", "-x"], ["approve"], ["approve", "a", "b"],
        ["mark-published"], ["record"], ["record", "-x"], ["motion"], ["loudness", "a", "b"],
        ["illustration", "a"], ["image", "nope", "n", "p.txt"], ["image", "sheets", "n"],
        ["outfit", "a"], ["expressions", "s", "o", "5"], ["expressions", "s", "o"],
        ["mouths", "s", "o"], ["eyelids", "s"], ["import-mascot", "f"],
        ["import-mascot", "f", "o", "--bad"], ["presenter-track"], ["hook-check", "x"],
        ["livello"], ["--example"], ["--content=x"], ["Check", "post"],
    ]
    return [
        case("wrong command lines", PLAIN, *[step(*argv) for argv in usage]),
        case("the sub-usage of variants and three", PLAIN,
             step("variants"), step("variants", "bogus", "post"), step("variants", "check"),
             step("variants", "pick", "post", "01", "--bogus"), step("three"),
             step("three", "check")),
        case("the help", PLAIN,
             step("--help"), step("-h"), step("check", "--help"), step("approve", "-h"),
             step("variants", "--help"), step("livello", "--help"), step("riferimento", "-h"),
             step("provider", "--help"), step("bogus", "--help"), step("check", "post", "--help"),
             step("--help", "bogus")),
        case("the help needs no project", empty, step("--help", cwd="empty"),
             step("check", "-h", cwd="empty"), step("bogus", "-h", cwd="empty")),
        case("no project", empty, step("check", "post", cwd="empty"),
             step("motion", "x.mp4", cwd="empty"), step("bogus", cwd="empty"),
             step("info", cwd="empty"), step("provider", cwd="empty")),
        case("--provider is only for the drawing commands", PLAIN,
             step("check", "post", "--provider=codex"), step("motion", "x", "--provider=a"),
             step("illustration", "post", "a sea", "--provider=a", "--provider=b"),
             step("bogus", "--provider=a")),
        case("info", PLAIN, step("info"), step("info", "--json")),
        case("provider", PLAIN, step("provider"), step("provider", "bogus"),
             step("provider", "set", "images", "nobody"), step("provider", "set", "images", "agy")),
        case("init", {"home/.keep": ""}, step("init", "--help"),
             step("init", "--bogus"),
             step("init", "--name", "My page", "--page-type", "educational", "--language", "en",
                  "--no-presenter"),
             step("init"), step("info")),
        case("the drawing commands without a Provider CLI", PLAIN | {"prompt.txt": "a sea\n"},
             step("illustration", "post", "a sea"), step("illustrazione", "post", "a sea"),
             step("image", "memes", "n", "prompt.txt"), step("immagine", "meme", "n", "prompt.txt"),
             step("image", "illustrations", "n", "prompt.txt", "--provider=agy"),
             step("image", "sheets", "n", "prompt.txt", "--provider=nobody")),
        case("motion and loudness", with_clip, step("motion", "clip.mp4"),
             step("loudness", "clip.mp4"), step("livello", "clip.mp4")),
        case("check, handoff and facts", PLAIN, step("check", "post"), step("handoff", "post"),
             step("handoff", "post", "--json"), step("handoff", "--approved"),
             step("facts", "explainer", "new")),
        case("approve and mark-published without a repo", PLAIN, step("approve", "post"),
             step("mark-published", "post"), step("approve", "post"), step("approve", "nothing")),
        case("the engine options", PLAIN | {"examples/drafts/trial/copy.json": COPY},
             step("check", "trial", "--example"), step("--esempio", "check", "trial"),
             step("check", "post", "--content=content"), step("approve", "trial", "--example")),
        case("record", PLAIN, step("record", "post"),
             step("record", "post", "--url=https://www.instagram.com/p/EXAMPLE/",
                  "--date=2026-12-16")),
        case("the presenter commands without their inputs", PLAIN,
             step("outfit", "missing.png", "base"), step("expressions", "missing.png", "base", "1"),
             step("espressioni", "missing.png", "base", "2"),
             step("mouths", "missing.png", "base", "pose"),
             step("eyelids", "missing.png", "base", "pose"),
             step("import-mascot", "missing", "base"), step("presenter-track", "post")),
        case("the compose and render commands without what they need", PLAIN,
             step("three", "check"), step("three", "preview", "robot"), step("reference"),
             step("riferimento"), step("variants", "check", "post")),
        case("hook-check", PLAIN,
             step("hook-check", stdin=json.dumps({"tool_input": {"file_path": "<ROOT>/content/drafts/post/copy.json"}, "cwd": "<ROOT>"})),
             step("hook-check", stdin="not json")),
    ]


# ---------------------------------------------------------------------------------------------
# What cli.py knows


def dispatch() -> list[dict]:
    """Every case of `run`: the pattern as source and its command word."""
    tree = ast.parse(inspect.getsource(cli.run))
    found = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Match):
            for item in node.cases:
                pattern = ast.unparse(item.pattern)
                first = None
                patterns = item.pattern.patterns if isinstance(item.pattern, ast.MatchOr) else [item.pattern]
                for one in patterns:
                    if isinstance(one, ast.MatchSequence) and one.patterns and isinstance(one.patterns[0], ast.MatchValue):
                        first = one.patterns[0].value.value
                guard = ast.unparse(item.guard) if item.guard else None
                found.append({"pattern": pattern, "command": first, "guard": guard})
    return found


def exit_text(function) -> str:
    """The text of the `sys.exit` of the `case _:` of `function`."""
    tree = ast.parse(inspect.getsource(function))
    for node in ast.walk(tree):
        if isinstance(node, ast.match_case) and isinstance(node.pattern, ast.MatchAs) and node.pattern.pattern is None:
            for inner in ast.walk(node):
                if isinstance(inner, ast.Call) and ast.unparse(inner.func) == "sys.exit":
                    return ast.literal_eval(inner.args[0])
    raise SystemExit(f"no sys.exit in the case _ of {function.__name__}")


def commands() -> dict:
    return {
        "usage": cli.USAGE,
        "commands": sorted(cli.COMMANDS),
        "aliases": cli.ALIASES,
        "help": list(cli.HELP),
        "example": list(cli.EXAMPLE),
        "folders": list(cli.FOLDERS),
        "provider_option": cli.PROVIDER,
        "drawing": list(cli.DRAWING),
        "image_kinds": list(images.KINDS),
        "render_parts": list(render.PARTS),
        "provider_usage": provider.USAGE,
        "variants_usage": exit_text(cli._variants),
        "three_usage": exit_text(cli._three),
        "before_run": ["hook-check", "init", "provider"],
        "dispatch": dispatch(),
    }


# ---------------------------------------------------------------------------------------------
# Running


def materialize(root: Path, files: dict) -> None:
    for name, text in files.items():
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(base64.b64decode(text["base64"]) if isinstance(text, dict) else text.encode())


def snapshot(root: Path) -> dict[str, bytes]:
    return {path.relative_to(root).as_posix(): path.read_bytes()
            for path in sorted(root.rglob("*")) if path.is_file()}


def shown(data: bytes, root: Path) -> str | dict:
    try:
        return data.decode().replace(str(root), "<ROOT>")
    except UnicodeDecodeError:
        return {"base64": base64.b64encode(data).decode()}


PATH = os.pathsep.join(p for p in ("/usr/bin", "/bin", str(Path(shutil.which("ffmpeg")).parent)))


def run_case(top: Path, number: int, found: dict) -> dict:
    root = top / f"case-{number}"
    root.mkdir()
    root = root.resolve()
    materialize(root, found["files"])
    env = {"PATH": PATH, "HOME": str(root / "home"), "SHELL": "/bin/sh", "LANG": "C.UTF-8", "TZ": "UTC",
           "PYTHONDONTWRITEBYTECODE": "1", "PYTHONIOENCODING": "utf-8"}
    steps = []
    for item in found["steps"]:
        before = snapshot(root)
        done = subprocess.run([sys.executable, "-m", "reelforge", *item["argv"]],
                              cwd=root / item.get("cwd", ""), env=env,
                              input=item.get("stdin", "").replace("<ROOT>", str(root)),
                              capture_output=True, text=True)
        if "Traceback" in done.stderr:
            message = f"{found['case']}: {item['argv']} ended in a traceback"
            if not os.environ.get("GOLDEN_KEEP_GOING"):
                sys.exit(f"{message}\n{done.stderr}")
            print(message, done.stderr.strip().splitlines()[-1], file=sys.stderr)
        after = snapshot(root)
        steps.append(item | {"expected": {
            "stdout": done.stdout.replace(str(root), "<ROOT>"),
            "stderr": done.stderr.replace(str(root), "<ROOT>"),
            "exit": done.returncode,
            "written": {name: shown(data, root) for name, data in after.items()
                        if before.get(name) != data},
            "removed": sorted(name for name in before if name not in after),
        }})
    return found | {"steps": steps}


def main() -> None:
    version = importlib.metadata.version("instagram-reel-forge")
    if version != EXPECTED:
        sys.exit(f"generate.py needs ReelForge {EXPECTED}, found {version}")
    if shutil.which("ffmpeg") is None:
        sys.exit("generate.py needs ffmpeg on the PATH")
    movie = clip()
    with tempfile.TemporaryDirectory() as top:
        top_path = Path(top).resolve()
        done = [run_case(top_path, n, found) for n, found in enumerate(cases(movie), 1)]
    data = {"version": EXPECTED, "commands": commands(), "cases": done}
    (HERE / "cases.json").write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n")


if __name__ == "__main__":
    main()
