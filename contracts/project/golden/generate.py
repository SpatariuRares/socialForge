"""Writes the golden cases of contracts/project from ReelForge, the oracle of the port.

Run it from a ReelForge checkout at the commit named in contracts/project/README.md:

    uv run python <socialForge>/contracts/project/golden/generate.py

Each case is a small project written into a temporary folder: the command cases run
`python -m reelforge <argv>` in it and keep stdout, stderr, the exit code and the files the
command wrote or changed; the project cases read the project with the engine's own readers
(config.load, brand.load, brand_texts.load) and keep what they read. The temporary root becomes
`<ROOT>` and init's staging folder `<STAGING>`. The cases are data: the TypeScript tests read
them and never run this.
"""

import base64
import dataclasses
import importlib.metadata
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from reelforge import brand, brand_texts, config

EXPECTED = "0.16.0"
HERE = Path(__file__).resolve().parent
ENGINE = Path(config.__file__).resolve().parents[2]

# The smallest project the engine reads: the base of most cases, changed by each one.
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

[texts]
hashtags = ["#base"]
closing = "See you."
emoji = true
voice = "voice.md"
"""
VOICE = "# Voice and tone\n\nPlain.\n"


def base(config_text: str = BASE_CONFIG, brand_text: str = BASE_BRAND, **extra: str) -> dict:
    """The files of a project: reelforge.toml, brand/brand.toml, brand/voice.md and `extra`
    (path with «/», «__» standing for «/» in keyword names is not used: pass a dict)."""
    files = {"reelforge.toml": config_text, "brand/brand.toml": brand_text, "brand/voice.md": VOICE}
    files.update(extra)
    return files


def with_config(text: str, **extra: str) -> dict:
    return base(BASE_CONFIG + text, **extra)


def with_brand(text: str, files: dict | None = None) -> dict:
    found = base(brand_text=BASE_BRAND + text)
    found.update(files or {})
    return found


def replaced(text: str, old: str, new: str) -> str:
    assert old in text, old
    return text.replace(old, new, 1)


def engine_file(name: str) -> str:
    return (ENGINE / name).read_text()


# The projects of the engine: its test project (the repo root with tests/fixture/brand) and the
# example brand pack (examples/brand) in a project of its own.
FIXTURE = {
    "reelforge.toml": engine_file("reelforge.toml"),
    "tests/fixture/brand/brand.toml": engine_file("tests/fixture/brand/brand.toml"),
    "tests/fixture/brand/voce.md": engine_file("tests/fixture/brand/voce.md"),
}
EXAMPLE_CONFIG = replaced(BASE_CONFIG, 'type = "educational"', 'type = "educational"')
EXAMPLE = {
    "reelforge.toml": EXAMPLE_CONFIG,
    "brand/brand.toml": engine_file("examples/brand/brand.toml"),
    "brand/voice.md": engine_file("examples/brand/voice.md"),
    "brand/knowledge/niche.md": engine_file("examples/brand/knowledge/niche.md"),
}

# A project with every optional table, for the readers and for info.
FULL_CONFIG = """\
# Every optional table.
python_path = ["lib"]

[folders]
content = "social/./content/"
renders = "social/out"
examples = "social/examples"
brand = "social/brand"
reference = "social/reference"

[states]
drafts = "to-review"
approved = "ready"
published = "out"

[page]
type = "news-recap"
language = "it"
formats = ["carousel", "image"]
account = " @my.page "

[post_types.recap]
model = "news-recap"
facts_command = "python3 'facts source.py' --week \\"this one\\""

[post_types.2024]
model = "custom"
facts_command = ["node", "facts.mjs"]

[providers]
speech = "openai-compatible"
images = ["openai-compatible", "codex"]

[images.openai-compatible]
url = "http://localhost:8080"
model = "gpt-image-1"
key_env = "IMAGES_API_KEY"
size = "1024x1024"

[checks]
commands = [["python3", "check.py"], ["node", "lint.mjs", "--strict"]]
after_render = [["python3", "layout.py"]]

[reader_test]
variants = 10
criteria = ["clear", "useful"]
scale = { min = 0, max = 2, step = 0.5 }
threshold = 3.0
compare = "mean"
readings = 3
aggregate = "median"
language = "en"
hidden = ["note"]

[reader_test.profiles.dev-junior]
file = "readers/dev-junior.md"

[reader_test.profiles.dev-senior]
file = "readers/dev-senior.md"
threshold = 7
scale = { min = 1, max = 10, step = 1 }
"""
FULL_BRAND = """\
[identity]
name = "Forgia «Full»"
mark = "social/brand/mark.svg"

[style]
tokens = "social/brand/tokens.css"
sfx = "social/brand/sfx"
music = "social/brand/music"

[style.sfx_roles]
sticker = "chime.wav"
cut = "sub/cut.wav"

[style.fonts.display]
family = "Full Display"
file = "social/brand/display.woff2"
weight = "200 900"
stretch = "75% 125%"

[style.fonts.body]
family = "Full Body"
file = "social/brand/body.woff2"
weight = "400"

[presenter]
folder = "social/brand/presenter"
base_outfit = "base"
poses = ["present", "hello", "explain"]
expressions = [["happy", "sad"], ["angry"]]

[presenter.roles]
greet = "hello"
present = "present"

[presenter.talking]
base = ["explain"]

[blocks]
folder = "social/brand/blocks"

[models]
folder = "social/brand/models"
default = "card"
closing = "closing"
examples = "social/brand/examples"

[cover]
art = "cover_art"

[facts]
places = "strings"
founded = "string"

[knowledge]
lessons = "social/lessons.md"
swipe = "social/swipe.md"
my_notes = "social/notes"

[[assets.required]]
file = "social/brand/logo.png"
blocks = ["cover"]

[[assets.required]]
file = "social/brand/frame.png"

[layouts.point]
number = { needs = ["value"] }
split = {}

[layouts.cover]
wide = { needs = ["image", "title"] }

[variety]
compositions = 3

[three]
folder = "social/brand/three"
library = "social/brand/three/three.module.min.js"
stage = "studio/lights"

[three.imports]
"studio/lights" = "lights.mjs"

[preset]
model = "card"
critiques = ["copywriter", "director"]
metric = "shares"

[texts]
hashtags = ["#forgia", "#città_2"]
closing = "Seguici!"
emoji = false
avoid = ["Frase Da Non Dire"]
voice = "voce.md"
rules = ["page_rules"]
"""
CATALOG = json.dumps(
    [
        {
            "id": "robot",
            "revision": 3,
            "source": "models/robot.mjs",
            "defaults": {"gaze": 0, "expression": "neutro", "face": {"pupil": 50}},
            "limits": {"gaze": [-30, 30], "face.pupil": [0, 100.5]},
            "values": {"expression": ["neutro", "felice"]},
            "notes": "kept for the brand's tools",
        },
        {"id": "lamp", "revision": "b", "source": "lamp.js", "defaults": {}},
    ],
    indent=2,
)
FULL = {
    "reelforge.toml": FULL_CONFIG,
    "social/brand/brand.toml": FULL_BRAND,
    "social/brand/voce.md": "Voce.\n",
    "social/brand/sfx/chime.wav": "RIFF",
    "social/brand/sfx/sub/cut.wav": "RIFF",
    "social/brand/presenter/base/mouth-fit-explain.json": '{"mouths": {"a": [0, 0]}}',
    "social/brand/three/three.module.min.js": "export {}\n",
    "social/brand/three/catalog.json": CATALOG,
    "social/brand/three/lights.mjs": "export function illuminate() {}\n",
    "social/brand/three/models/robot.mjs": "export function createModel() {}\n",
    "social/brand/three/lamp.js": "export function createModel() {}\n",
    "social/lessons.md": "Lessons.\n",
    "lib/cover_art.py": "def art(project, post, cf, content):\n    pass\n",
    "lib/page_rules.py": "def hashtags(facts, hashtags):\n    return hashtags\n",
}


# Running and reading ------------------------------------------------------------------------


def materialize(root: Path, files: dict, dirs: list[str]) -> None:
    for name, content in files.items():
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        if isinstance(content, dict):
            path.write_bytes(base64.b64decode(content["base64"]))
        else:
            path.write_bytes(content.encode())
    for name in dirs:
        (root / name).mkdir(parents=True, exist_ok=True)


def snapshot(root: Path) -> dict[str, bytes]:
    return {
        path.relative_to(root).as_posix(): path.read_bytes()
        for path in sorted(root.rglob("*"))
        if path.is_file()
    }


def content(data: bytes) -> str | dict:
    try:
        return data.decode()
    except UnicodeDecodeError:
        return {"base64": base64.b64encode(data).decode()}


class Scratch:
    """A temporary root for one case, and the staging folder of init beside it."""

    def __init__(self, top: Path) -> None:
        self.top = top
        self.count = 0

    def root(self) -> Path:
        self.count += 1
        root = self.top / f"case-{self.count}"
        root.mkdir()
        return root.resolve()

    def stable(self, text: str, root: Path) -> str:
        staging = re.escape(str((self.top / "staging").resolve()))
        text = re.sub(staging + r"/tmp[A-Za-z0-9_]+", "<STAGING>", text)
        return text.replace(str(root), "<ROOT>")


def command(scratch: Scratch, case: str, files: dict, argv: list[str], **options) -> dict:
    """A command case: the project, the command line, what it printed and wrote."""
    dirs = options.get("dirs", [])
    cwd = options.get("cwd", "")
    root = scratch.root()
    materialize(root, files, dirs)
    (root / cwd).mkdir(parents=True, exist_ok=True)
    before = snapshot(root)
    env = {
        key: value
        for key, value in os.environ.items()
        if not key.startswith(("PYTHON", "VIRTUAL_ENV", "COLUMNS"))
    }
    env |= {"TMPDIR": str((scratch.top / "staging").resolve()), "PYTHONDONTWRITEBYTECODE": "1"}
    for mode in options.get("modes", {}).items():
        os.chmod(root / mode[0], mode[1])
    done = subprocess.run(
        [sys.executable, "-m", "reelforge", *argv],
        cwd=root / cwd,
        env=env,
        capture_output=True,
        text=True,
    )
    after = snapshot(root)
    written = {name: content(data) for name, data in after.items() if before.get(name) != data}
    found = {"case": case, "files": files}
    if dirs:
        found["dirs"] = dirs
    found |= {
        "cwd": cwd,
        "argv": argv,
        "expected": {
            "stdout": scratch.stable(done.stdout, root),
            "stderr": scratch.stable(done.stderr, root),
            "exit": done.returncode,
            "written": {name: scratch.stable(text, root) if isinstance(text, str) else text
                        for name, text in written.items()},
        },
    }
    return found


def shown(value: object, root: Path) -> object:
    """What the engine read, as JSON: paths as strings from <ROOT>, mappings as objects,
    tuples as lists, brand pack modules by name."""
    if isinstance(value, Path):
        return str(value).replace(str(root), "<ROOT>")
    if dataclasses.is_dataclass(value) and not isinstance(value, type):
        return {f.name: shown(getattr(value, f.name), root) for f in dataclasses.fields(value)}
    if hasattr(value, "items"):
        return {str(key): shown(item, root) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [shown(item, root) for item in value]
    if callable(value):
        return value.__module__
    if hasattr(value, "__name__") and hasattr(value, "__file__"):
        return value.__name__
    return value


def read(scratch: Scratch, case: str, files: dict, dirs: list[str] | None = None) -> dict:
    """A project case: what config.load, brand.load and brand_texts.load read, or the first
    error, the line the commands print."""
    root = scratch.root()
    materialize(root, files, dirs or [])
    found = {"case": case, "files": files}
    if dirs:
        found["dirs"] = dirs
    saved = list(sys.path)
    try:
        project = config.load(root)
        config.add_python_path(project)
        pack = brand.load(project.brand, project.root)
        texts = brand_texts.load(project.brand)
    except (config.ConfigError, brand_texts.BrandError) as error:
        found["expected"] = {"error": scratch.stable(str(error), root)}
    else:
        found["expected"] = {
            "config": shown(project, root),
            "brand": shown(pack, root),
            "texts": shown(texts, root),
        }
    finally:
        sys.path[:] = saved
        for name in ("cover_art", "page_rules"):
            sys.modules.pop(name, None)
    return found


# The cases ----------------------------------------------------------------------------------


def project_cases(scratch: Scratch) -> list[dict]:
    cases = [
        ("the test project of the engine", FIXTURE),
        ("the example brand pack", EXAMPLE),
        ("the base project", base()),
        ("every optional table", FULL),
        (
            "renamed states and formats",
            base(
                BASE_CONFIG.replace('"drafts"\n', '"bozze"\n', 1).replace(
                    '"published"', '"pubblicati"'
                )
                + 'formats = ["image"]\n'
            ),
        ),
        ("a preset override", with_brand('\n[preset]\nformats = ["reel"]\ncopy_rules = []\n')),
        ("an empty providers table", with_config("\n[providers]\n")),
        (
            "one image provider in a list",
            with_config('\n[providers]\nimages = ["agy"]\nrenderer = "hyperframes"\n'),
        ),
        (
            "image settings without the size",
            with_config(
                '\n[providers]\nimages = "openai-compatible"\n\n[images.openai-compatible]\n'
                'url = "http://x"\nmodel = "m"\nkey_env = "K"\n'
            ),
        ),
        (
            "settings of a provider not chosen are ignored",
            with_config('\n[images.openai-compatible]\nurl = 3\n'),
        ),
        ("empty checks", with_config("\n[checks]\n")),
        ("sfx without roles", with_brand('\n[style.sfx_roles]\n', {})),
        (
            "a presenter without expressions, roles or talking",
            with_brand('\n[presenter]\nfolder = "brand/p"\nbase_outfit = "base"\nposes = ["a"]\n'),
        ),
        (
            "knowledge declared, voice from the file",
            with_brand('\n[knowledge]\nvoice = "brand/other-voice.md"\nlessons = "brand/l.md"\n'),
        ),
        ("a presenter that is not a table is ignored", with_brand('\npresenter = "no"\n')),
        ("an unknown table is allowed", with_brand('\n[future]\nkey = 1\n')),
    ]
    found = [read(scratch, name, files) for name, files in cases]
    found.append(read(scratch, "an empty python_path folder", with_config_top('python_path = ["a", "b"]\n'), ["a", "b"]))
    return found


def with_config_top(line: str) -> dict:
    return base(line + "\n" + BASE_CONFIG)


INFO_VARIANTS = [
    ("the test project of the engine", FIXTURE),
    ("the example brand pack", EXAMPLE),
    ("every optional table", FULL),
    ("the base project", base()),
    (
        "a list of image providers with the settings of the second",
        with_config(
            '\n[providers]\nimages = ["codex", "openai-compatible"]\n\n'
            '[images.openai-compatible]\nurl = "http://x"\nmodel = "m"\nkey_env = "K"\n'
        ),
    ),
    (
        "the settings of the default image provider",
        with_config(
            '\n[providers]\nimages = "openai-compatible"\n\n[images.openai-compatible]\n'
            'url = "http://localhost:8080"\nmodel = "gpt-image-1"\nkey_env = "IMAGES_API_KEY"\n'
        ),
    ),
    (
        "missing knowledge files",
        with_brand(
            '\n[knowledge]\nlessons = "brand/lessons.md"\nimage_library = "brand/images"\n'
            'niche = "brand/niche.md"\n',
            {"brand/niche.md": "Niche.\n"},
        ),
    ),
    (
        "reader test numbers as written",
        with_config(
            "\n[reader_test]\nvariants = 4\ncriteria = [\"a\"]\nthreshold = 7.0\n"
            "scale = { min = 0.0, max = 1e1, step = 0.25 }\n\n"
            "[reader_test.profiles.x]\nfile = \"x.md\"\nthreshold = 1e-7\n"
        ),
    ),
    (
        "sfx without roles warns",
        base(
            brand_text=replaced(
                BASE_BRAND, 'tokens = "brand/tokens.css"\n', 'tokens = "brand/tokens.css"\nsfx = "brand/sfx"\n'
            )
        ),
    ),
]


def info_cases(scratch: Scratch) -> list[dict]:
    cases = []
    for name, files in INFO_VARIANTS:
        cases.append(command(scratch, f"{name}, json", files, ["info", "--json"]))
        cases.append(command(scratch, f"{name}, text", files, ["info"]))
    cases += [
        command(scratch, "from a subfolder", base(), ["info"], cwd="content/drafts"),
        command(scratch, "--example is an engine option", base(), ["info", "--example"]),
        command(
            scratch, "--content= and --out= are engine options", base(),
            ["--content=elsewhere", "info", "--out=x", "--json"],
        ),
        command(scratch, "--provider= is only for the drawing commands", base(),
                ["info", "--provider=agy"]),
        command(scratch, "--provider= after a broken configuration", {}, ["info", "--provider=agy"]),
    ]
    cases += [command(scratch, name, files, ["info"], **options) for name, files, options in errors()]
    return cases


def errors() -> list[tuple[str, dict, dict]]:
    """One case per distinct error line of the readers: reelforge.toml, brand.toml, its
    [texts], [reader_test], [preset] and [three]."""
    c = BASE_CONFIG
    b = BASE_BRAND
    cases: list[tuple[str, dict, dict]] = [
        ("no reelforge.toml", {"a.txt": "x"}, {"cwd": "sub"}),
        # tomllib's own lines
        ("toml: a value without a key", base(c + "= 3\n"), {}),
        ("toml: a key without a value", base(c + "key\n"), {}),
        ("toml: an invalid value", base(c + "x = nope\n"), {}),
        ("toml: an unterminated string", base(c + 'x = "abc\n'), {}),
        ("toml: an unterminated string at the end", base(c + 'x = "abc'), {}),
        ("toml: a key twice", base(c + 'x = 1\nx = 2\n'), {}),
        ("toml: a table twice", base(c + "[page]\n"), {}),
        ("toml: an unclosed array", base(c + "x = [1, 2\n"), {}),
        ("toml: an unclosed inline table", base(c + "x = { a = 1\n"), {}),
        ("toml: a duplicate inline key", base(c + "x = { a = 1, a = 2 }\n"), {}),
        ("toml: a control character in a comment", base(c + "# a\x01b\n"), {}),
        ("toml: an illegal character in a string", base(c + 'x = "a\x7fb"\n'), {}),
        ("toml: an invalid escape", base(c + 'x = "a\\qb"\n'), {}),
        ("toml: an invalid hex escape", base(c + 'x = "\\u12"\n'), {}),
        ("toml: a surrogate escape", base(c + 'x = "\\uD800"\n'), {}),
        ("toml: an invalid date", base(c + "x = 2021-02-30\n"), {}),
        ("toml: an unclosed literal string", base(c + "x = 'abc\n"), {}),
        ("toml: an unclosed multiline literal", base(c + "x = '''abc\n"), {}),
        ("toml: a statement after a value", base(c + "x = 1 y = 2\n"), {}),
        ("toml: an invalid statement", base(c + "!\n"), {}),
        ("toml: a table header not closed", base(c + "[a\n"), {}),
        ("toml: an array of tables not closed", base(c + "[[a]\n"), {}),
        ("toml: redefining a dotted namespace", base(c + "[x]\na.b = 1\n[x.a]\n"), {}),
        ("toml: mutating an inline table", base(c + "x = {a = 1}\n[page.x.b]\n"), {}),
        ("toml: an array of tables over a value", base(c + "x = 1\n[[page.x]]\n"), {}),
        ("toml: an invalid key start", base(c + "[ = ]\n"), {}),
        ("toml: an error past the first line, wide characters", base("# «città» è\nx = «\n" + c), {}),
        ("toml: a carriage return alone is a newline", base(c + "x = 1\r# a\n"), {}),
        # [folders]
        ("folders missing", base(c.replace("[folders]\n", "[nothing]\n")), {}),
        ("folders.content missing", base(replaced(c, 'content = "content"\n', "")), {}),
        ("folders.renders empty", base(replaced(c, 'renders = "out"', 'renders = " "')), {}),
        ("folders.examples not a string", base(replaced(c, 'examples = "examples"', "examples = 3")), {}),
        ("folders.brand missing", base(replaced(c, 'brand = "brand"\n', "")), {}),
        ("folders.reference empty", base(replaced(c, 'brand = "brand"\n', 'brand = "brand"\nreference = ""\n')), {}),
        ("folders.reference not a string", base(replaced(c, 'brand = "brand"\n', 'brand = "brand"\nreference = []\n')), {}),
        ("folders as a string", base('folders = "x"\n' + c.replace("[folders]\n", "[other]\n")), {}),
        # [states]
        ("states.drafts missing", base(replaced(c, 'drafts = "drafts"\n', "")), {}),
        ("states.approved with a slash", base(replaced(c, 'approved = "approved"', 'approved = "a/b"')), {}),
        ("states.published is a dot", base(replaced(c, 'published = "published"', 'published = "."')), {}),
        ("states.published is two dots", base(replaced(c, 'published = "published"', 'published = ".."')), {}),
        ("states twice the same", base(replaced(c, 'published = "published"', 'published = "drafts"')), {}),
        # [page]
        ("page.type missing", base(replaced(c, 'type = "educational"\n', "")), {}),
        ("page.type unknown", base(replaced(c, 'type = "educational"', 'type = "vlog"')), {}),
        ("page.language missing", base(replaced(c, 'language = "en"\n', "")), {}),
        ("page.language unknown", base(replaced(c, 'language = "en"', 'language = "fr"')), {}),
        ("page.formats not a list", base(c + 'formats = "reel"\n'), {}),
        ("page.formats empty", base(c + "formats = []\n"), {}),
        ("page.formats repeated", base(c + 'formats = ["reel", "reel"]\n'), {}),
        ("page.formats unknown", base(c + 'formats = ["story"]\n'), {}),
        ("page.account empty", base(c + 'account = "  "\n'), {}),
        ("page.account not a string", base(c + "account = 3\n"), {}),
        # [preset] of brand.toml, read with the configuration
        ("preset not a table", base(brand_text='preset = "x"\n' + b), {}),
        ("preset unknown field", base(brand_text=b + '\n[preset]\ndescription = "x"\n'), {}),
        ("preset.formats wrong", base(brand_text=b + '\n[preset]\nformats = ["reel", "reel"]\n'), {}),
        ("preset.model empty", base(brand_text=b + '\n[preset]\nmodel = ""\n'), {}),
        ("preset.metric not a string", base(brand_text=b + "\n[preset]\nmetric = 3\n"), {}),
        ("preset.critiques not a list", base(brand_text=b + '\n[preset]\ncritiques = "copywriter"\n'), {}),
        ("preset.copy_rules with an empty item", base(brand_text=b + '\n[preset]\ncopy_rules = ["a", " "]\n'), {}),
        ("preset in a broken brand.toml is not read", base(brand_text="[preset\n"), {}),
        # [providers]
        ("providers not a table", base('providers = "codex"\n' + c), {}),
        ("providers unknown kind", with_config('\n[providers]\nvideo = "x"\n'), {}),
        ("providers unknown name", with_config('\n[providers]\nspeech = "say"\n'), {}),
        ("providers name not a string", with_config("\n[providers]\nrenderer = 3\n"), {}),
        ("providers name a list where one is expected", with_config('\n[providers]\nspeech = ["elevenlabs"]\n'), {}),
        ("providers.images empty list", with_config("\n[providers]\nimages = []\n"), {}),
        ("providers.images repeated", with_config('\n[providers]\nimages = ["codex", "codex"]\n'), {}),
        ("providers.images not strings", with_config("\n[providers]\nimages = [1, 2]\n"), {}),
        ("providers.images unknown in a list", with_config('\n[providers]\nimages = ["codex", "dall-e"]\n'), {}),
        ("images settings missing", with_config('\n[providers]\nimages = "openai-compatible"\n'), {}),
        (
            "images settings missing a key",
            with_config('\n[providers]\nimages = "openai-compatible"\n\n[images.openai-compatible]\nurl = "u"\nkey_env = "K"\n'),
            {},
        ),
        (
            "images settings with a wrong required key",
            with_config('\n[providers]\nimages = "openai-compatible"\n\n[images.openai-compatible]\nurl = "u"\nmodel = 3\nkey_env = "K"\n'),
            {},
        ),
        (
            "images settings with a wrong size",
            with_config('\n[providers]\nimages = "openai-compatible"\n\n[images.openai-compatible]\nurl = "u"\nmodel = "m"\nkey_env = "K"\nsize = ""\n'),
            {},
        ),
        (
            "images settings under a non-table",
            with_config('\n[providers]\nimages = ["codex", "openai-compatible"]\n\n[images]\nopenai-compatible = "x"\n'),
            {},
        ),
        # [post_types]
        ("post_types not a table", base('post_types = 3\n' + c), {}),
        ("post_types.x not a table", base(c + "\n[post_types]\nx = 1\n"), {}),
        ("post_types.x without model", base(c + '\n[post_types.x]\nfacts_command = "a"\n'), {}),
        ("post_types.x renamed model", base(c + '\n[post_types.x]\nmodel = "spiegazione"\n'), {}),
        ("post_types.x empty command", base(c + '\n[post_types.x]\nmodel = "m"\nfacts_command = []\n'), {}),
        ("post_types.x command with a number", base(c + '\n[post_types.x]\nmodel = "m"\nfacts_command = ["a", 1]\n'), {}),
        ("post_types.x empty string command", base(c + '\n[post_types.x]\nmodel = "m"\nfacts_command = "  "\n'), {}),
        ("post_types.x command not a list", base(c + '\n[post_types.x]\nmodel = "m"\nfacts_command = 3\n'), {}),
        # python_path
        ("python_path not a list", base('python_path = "lib"\n' + c), {}),
        ("python_path with an empty name", base('python_path = ["lib", ""]\n' + c), {}),
        ("python_path missing folder", base('python_path = ["lib"]\n' + c), {}),
        # [checks]
        ("checks not a table", base('checks = ["a"]\n' + c), {}),
        ("checks unknown key", base(c + '\n[checks]\nbefore = []\n'), {}),
        ("checks.commands not a list", base(c + '\n[checks]\ncommands = "a"\n'), {}),
        ("checks.commands with a wrong command", base(c + '\n[checks]\ncommands = [["a"], []]\n'), {}),
        ("checks.after_render with a wrong command", base(c + '\n[checks]\nafter_render = [["a", ""]]\n'), {}),
        ("checks.after_render not a list", base(c + '\n[checks]\nafter_render = 1\n'), {}),
    ]
    reader = c + "\n[reader_test]\n"
    profile = '\n[reader_test.profiles.x]\nfile = "x.md"\n'
    full = 'variants = 3\ncriteria = ["a"]\nscale = { min = 0, max = 2, step = 1 }\nthreshold = 1\n'
    cases += [
        ("reader_test not a table", base('reader_test = 3\n' + c), {}),
        ("reader_test unknown key", base(reader + full + "zeta = 1\nalpha = 2\n" + profile), {}),
        ("reader_test profiles missing", base(reader + full), {}),
        ("reader_test profiles empty", base(reader + full + "profiles = {}\n"), {}),
        ("reader_test profile not a table", base(reader + full + "profiles = { x = 1 }\n"), {}),
        ("reader_test profile unknown key", base(reader + full + profile + "variants = 2\n"), {}),
        ("reader_test profile without file", base(reader + full + '\n[reader_test.profiles.x]\nthreshold = 2\n'), {}),
        ("reader_test variants zero", base(reader + full.replace("variants = 3", "variants = 0") + profile), {}),
        ("reader_test variants a boolean", base(reader + full.replace("variants = 3", "variants = true") + profile), {}),
        ("reader_test variants a float", base(reader + full.replace("variants = 3", "variants = 1.0") + profile), {}),
        ("reader_test variants missing", base(reader + full.replace("variants = 3\n", "") + profile), {}),
        ("reader_test criteria repeated", base(reader + full.replace('["a"]', '["a", "a"]') + profile), {}),
        ("reader_test criteria empty", base(reader + full.replace('["a"]', "[]") + profile), {}),
        ("reader_test scale shape", base(reader + full.replace("step = 1 }", "steps = 1 }") + profile), {}),
        ("reader_test scale not numbers", base(reader + full.replace("max = 2", 'max = "2"') + profile), {}),
        ("reader_test scale step zero", base(reader + full.replace("step = 1 }", "step = 0 }") + profile), {}),
        ("reader_test scale max under min", base(reader + full.replace("max = 2", "max = -1") + profile), {}),
        ("reader_test scale inexact steps", base(reader + full.replace("step = 1 }", "step = 0.3 }") + profile), {}),
        ("reader_test threshold not a number", base(reader + full.replace("threshold = 1", 'threshold = "1"') + profile), {}),
        ("reader_test compare unknown", base(reader + full + 'compare = "max"\n' + profile), {}),
        ("reader_test readings zero", base(reader + full + "readings = 0\n" + profile), {}),
        ("reader_test aggregate unknown", base(reader + full + 'aggregate = "max"\n' + profile), {}),
        ("reader_test language unknown", base(reader + full + 'language = "fr"\n' + profile), {}),
        ("reader_test profile threshold wrong", base(reader + full + profile + "threshold = true\n"), {}),
        ("reader_test profile file empty", base(reader + full + '\n[reader_test.profiles.x]\nfile = " "\n'), {}),
        ("reader_test a required key nowhere", base(reader + full.replace("threshold = 1\n", "") + profile), {}),
        ("reader_test hidden not strings", base(reader + full + "hidden = [1]\n" + profile), {}),
        ("reader_test hidden not a list", base(reader + full + 'hidden = "note"\n' + profile), {}),
    ]
    cases += brand_errors()
    return cases


def brand_errors() -> list[tuple[str, dict, dict]]:
    b = BASE_BRAND

    def brand_case(name: str, text: str, files: dict | None = None, **options) -> tuple:
        found = base(brand_text=text)
        found.update(files or {})
        return (name, found, options)

    presenter = '\n[presenter]\nfolder = "brand/p"\nbase_outfit = "base"\nposes = ["a", "b"]\n'
    three = '\n[three]\nfolder = "brand/three"\nlibrary = "brand/three/three.js"\n'
    three_files = {"brand/three/three.js": "x", "brand/three/catalog.json": "[]"}

    def catalog(entries: object) -> dict:
        return {**three_files, "brand/three/catalog.json": json.dumps(entries)}

    robot = {"id": "robot", "revision": 1, "source": "robot.mjs", "defaults": {}}
    robot_file = {"brand/three/robot.mjs": "x"}
    return [
        ("brand.toml missing", {k: v for k, v in base().items() if k != "brand/brand.toml"}, {}),
        brand_case("brand.toml not toml", "[identity\n"),
        brand_case("brand.toml a key twice", b + '\n[identity]\n'),
        brand_case("fonts.display.family missing", replaced(b, 'family = "Base Display"\n', "")),
        brand_case("fonts.display.file missing", replaced(b, 'file = "brand/display.woff2"\n', "")),
        brand_case("fonts.body.weight missing", replaced(b, 'weight = "400"\n', "")),
        brand_case("fonts.body missing", b.split("[style.fonts.body]")[0] + b.split('weight = "400"\n')[1]),
        brand_case("identity.name missing", replaced(b, 'name = "Base"\n', "")),
        brand_case("identity.name and fonts missing, fonts first", replaced(replaced(b, 'name = "Base"\n', ""), 'family = "Base Body"\n', "")),
        brand_case("style.tokens missing", replaced(b, 'tokens = "brand/tokens.css"\n', "")),
        brand_case("style.tokens empty", replaced(b, 'tokens = "brand/tokens.css"', 'tokens = ""')),
        brand_case("sfx_roles not a table", replaced(b, 'tokens = "brand/tokens.css"\n', 'tokens = "brand/tokens.css"\nsfx_roles = "x"\n')),
        brand_case("sfx_roles empty value", b + '\n[style.sfx_roles]\ncut = ""\n'),
        brand_case("sfx_roles without sfx", b + '\n[style.sfx_roles]\ncut = "a.wav"\n'),
        brand_case(
            "sfx_roles absolute",
            replaced(b, 'tokens = "brand/tokens.css"\n', 'tokens = "brand/tokens.css"\nsfx = "brand/sfx"\n') + '\n[style.sfx_roles]\ncut = "/a.wav"\n',
        ),
        brand_case(
            "sfx_roles outside sfx",
            replaced(b, 'tokens = "brand/tokens.css"\n', 'tokens = "brand/tokens.css"\nsfx = "brand/sfx"\n') + '\n[style.sfx_roles]\ncut = "../voice.md"\n',
            {"brand/sfx/x.wav": "x"},
        ),
        brand_case(
            "sfx_roles missing file",
            replaced(b, 'tokens = "brand/tokens.css"\n', 'tokens = "brand/tokens.css"\nsfx = "brand/sfx"\n') + '\n[style.sfx_roles]\ncut = "./sub/../cut.wav"\n',
        ),
        brand_case("presenter folder missing", b + '\n[presenter]\nbase_outfit = "base"\n'),
        brand_case("presenter base_outfit empty", b + '\n[presenter]\nfolder = "p"\nbase_outfit = " "\n'),
        brand_case("presenter poses not a list", b + '\n[presenter]\nfolder = "p"\nbase_outfit = "b"\nposes = "a"\n'),
        brand_case("presenter poses empty", b + '\n[presenter]\nfolder = "p"\nbase_outfit = "b"\nposes = []\n'),
        brand_case("presenter poses with an empty name", b + '\n[presenter]\nfolder = "p"\nbase_outfit = "b"\nposes = ["a", ""]\n'),
        brand_case("presenter expressions not a list", b + presenter + 'expressions = "x"\n'),
        brand_case("presenter expressions sheet empty", b + presenter + "expressions = [[]]\n"),
        brand_case("presenter roles not a table", b + presenter + 'roles = "x"\n'),
        brand_case("presenter role not a pose", b + presenter + '\n[presenter.roles]\ngreet = "c"\n'),
        brand_case("presenter role not a string", b + presenter + '\n[presenter.roles]\ngreet = 3\n'),
        brand_case("presenter talking not a table", b + presenter + 'talking = ["a"]\n'),
        brand_case("presenter talking not a list", b + presenter + '\n[presenter.talking]\nbase = "a"\n'),
        brand_case("presenter talking not a pose", b + presenter + '\n[presenter.talking]\nbase = ["z"]\n'),
        brand_case("presenter talking without a fit file", b + presenter + '\n[presenter.talking]\nbase = ["a"]\n'),
        brand_case(
            "presenter talking fit without mouths",
            b + presenter + '\n[presenter.talking]\nbase = ["a"]\n',
            {"brand/p/base/mouth-fit-a.json": '{"eyelids": {}}'},
        ),
        brand_case(
            "presenter talking fit not json",
            b + presenter + '\n[presenter.talking]\nbase = ["a"]\n',
            {"brand/p/base/mouth-fit-a.json": "{"},
        ),
        brand_case(
            "presenter talking fit a list",
            b + presenter + '\n[presenter.talking]\nbase = ["a"]\n',
            {"brand/p/base/mouth-fit-a.json": "[1]"},
        ),
        brand_case("blocks without folder", b + '\n[blocks]\nname = "x"\n'),
        brand_case("models without folder", b + '\n[models]\ndefault = "x"\n'),
        brand_case("facts core field", b + '\n[facts]\nname = "string"\n'),
        brand_case("facts unknown type", b + '\n[facts]\nplaces = "list"\n'),
        brand_case("facts type not a string", b + '\n[facts]\nplaces = ["strings"]\n'),
        brand_case("knowledge not a table", 'knowledge = "x"\n' + b),
        brand_case("knowledge bad key", b + '\n[knowledge]\n"Bad-Key" = "x"\n'),
        brand_case("knowledge empty value", b + '\n[knowledge]\nlessons = ""\n'),
        brand_case("assets not a table", "assets = []\n" + b),
        brand_case("assets extra key", b + '\n[assets]\noptional = []\n'),
        brand_case("assets.required not a list of tables", b + '\n[assets]\nrequired = ["x"]\n'),
        brand_case("assets.required unknown field", b + '\n[[assets.required]]\nfile = "x"\nwhere = 1\nalso = 2\n'),
        brand_case("assets.required without file", b + '\n[[assets.required]]\nblocks = []\n'),
        brand_case("assets.required blocks wrong", b + '\n[[assets.required]]\nfile = "x"\n\n[[assets.required]]\nfile = "y"\nblocks = [""]\n'),
        brand_case("layouts not a table", "layouts = 1\n" + b),
        brand_case("layouts block not a table", b + '\n[layouts]\npoint = 1\n'),
        brand_case("layouts bad name", b + '\n[layouts.point]\nWide = {}\n'),
        brand_case("layouts variant not a table", b + '\n[layouts.point]\nwide = 1\n'),
        brand_case("layouts unknown field", b + '\n[layouts.point]\nwide = { needs = [], wants = [] }\n'),
        brand_case("layouts needs wrong", b + '\n[layouts.point]\nwide = { needs = "value" }\n'),
        brand_case("variety extra key", b + '\n[variety]\ncompositions = 3\nmore = 1\n'),
        brand_case("variety not a table", "variety = 3\n" + b),
        brand_case("variety compositions one", b + '\n[variety]\ncompositions = 1\n'),
        brand_case("variety compositions a boolean", b + '\n[variety]\ncompositions = true\n'),
        brand_case("three not a table", 'three = "x"\n' + b),
        brand_case("three unknown keys", b + three + 'zoom = 1\nangle = 2\n', three_files),
        brand_case("three folder missing", b + '\n[three]\nlibrary = "x"\n'),
        brand_case("three folder not a folder", b + three, {}),
        brand_case("three library missing", b + '\n[three]\nfolder = "brand/three"\n', three_files),
        brand_case("three library does not exist", b + '\n[three]\nfolder = "brand/three"\nlibrary = "brand/nope.js"\n', three_files),
        brand_case("three catalog does not exist", b + three + 'catalog = "models.json"\n', three_files),
        brand_case("three imports not files", b + three + "\n[three.imports]\na = 1\n", three_files),
        brand_case("three imports an engine name", b + three + '\n[three.imports]\nthree = "x.mjs"\n', three_files),
        brand_case("three imports a reelforge name", b + three + '\n[three.imports]\n"reelforge/x" = "x.mjs"\n', three_files),
        brand_case("three imports a missing file", b + three + '\n[three.imports]\nlights = "lights.mjs"\n', three_files),
        brand_case("three imports outside the folder", b + three + '\n[three.imports]\nvoice = "../voice.md"\n', three_files),
        brand_case("three stage not imported", b + three + 'stage = "lights"\n', three_files),
        brand_case("three catalog not json", b + three, {**three_files, "brand/three/catalog.json": "{"}),
        brand_case("three catalog not json, a trailing comma", b + three, {**three_files, "brand/three/catalog.json": '[{"id": "a",}]'}),
        brand_case("three catalog not json, extra data", b + three, {**three_files, "brand/three/catalog.json": "[] []"}),
        brand_case("three catalog not json, a bad escape", b + three, {**three_files, "brand/three/catalog.json": '["\\q"]'}),
        brand_case("three catalog not json, a control character", b + three, {**three_files, "brand/three/catalog.json": '["a\nb"]'}),
        brand_case("three catalog not json, a byte order mark", b + three, {**three_files, "brand/three/catalog.json": "\ufeff[]"}),
        brand_case("three catalog not json, unterminated", b + three, {**three_files, "brand/three/catalog.json": '["abc'}),
        brand_case("three catalog not json, no colon", b + three, {**three_files, "brand/three/catalog.json": '{"a" 1}'}),
        brand_case("three catalog not json, a single quote key", b + three, {**three_files, "brand/three/catalog.json": "{'a': 1}"}),
        brand_case("three catalog not a list", b + three, {**three_files, "brand/three/catalog.json": "{}"}),
        brand_case("three model not an object", b + three, catalog([1])),
        brand_case("three model bad id", b + three, catalog([{"id": "Robot"}])),
        brand_case("three model no revision", b + three, catalog([{"id": "robot", "revision": ""}])),
        brand_case("three model revision a boolean", b + three, catalog([{"id": "robot", "revision": True}])),
        brand_case("three model source not mjs", b + three, catalog([{**robot, "source": "robot.ts"}])),
        brand_case("three model source missing", b + three, catalog([robot])),
        brand_case("three model source outside", b + three, {**catalog([{**robot, "source": "../voice.mjs"}]), "brand/voice.mjs": "x"}),
        brand_case("three model defaults missing", b + three, {**catalog([{**robot, "defaults": None}]), **robot_file}),
        brand_case("three model limits wrong", b + three, {**catalog([{**robot, "limits": {"gaze": [3, 1]}}]), **robot_file}),
        brand_case("three model values wrong", b + three, {**catalog([{**robot, "values": {"look": []}}]), **robot_file}),
        brand_case(
            "three model defaults outside the controls",
            b + three,
            {
                **catalog([{**robot, "defaults": {"gaze": 50, "look": "up", "mood": "x", "size": True, "face": {"pupil": "big"}}, "limits": {"gaze": [-30, 30.5]}, "values": {"look": ["down", 1.5]}}]),
                **robot_file,
            },
        ),
        brand_case("three model twice", b + three, {**catalog([robot, robot]), **robot_file}),
        # [texts], read after the rest of the brand pack
        brand_case("texts missing", b.split("[texts]")[0]),
        brand_case("texts.hashtags empty", replaced(b, 'hashtags = ["#base"]', "hashtags = []")),
        brand_case("texts.hashtags not a hashtag", replaced(b, 'hashtags = ["#base"]', 'hashtags = ["base"]')),
        brand_case("texts.hashtags not a list", replaced(b, 'hashtags = ["#base"]', 'hashtags = "#base"')),
        brand_case("texts.hashtags with an empty item", replaced(b, 'hashtags = ["#base"]', 'hashtags = ["#a", ""]')),
        brand_case("texts.closing missing", replaced(b, 'closing = "See you."\n', "")),
        brand_case("texts.emoji not a boolean", replaced(b, "emoji = true", 'emoji = "yes"')),
        brand_case("texts.voice missing file", replaced(b, 'voice = "voice.md"', 'voice = "nope.md"')),
        brand_case("texts.voice not a string", replaced(b, 'voice = "voice.md"', "voice = 1")),
        brand_case("texts.avoid not strings", b + "avoid = [1]\n"),
        brand_case("texts.rules not a list", b + 'rules = "a.b"\n'),
    ]


def provider_cases(scratch: Scratch) -> list[dict]:
    project = """\
# My page: the configuration of the engine.
[folders]
content = "posts"      # the texts
renders = "built"
examples = "trials"
brand = "pack"

[states]
drafts = "to-review"
approved = "ready"
published = "out"

[page]
type = "educational"
language = "en"
formats = ["reel", "carousel"]
"""
    table = """
# Who does the work.
[providers]
speech = "elevenlabs"   # the presenter's voice
images = "codex"

# Kept for later.
[post_types.explainer]
model = "explainer"
"""
    images = """
[images.openai-compatible]
url = "http://localhost:8080"
model = "gpt-image-1"
key_env = "IMAGES_TEST_KEY"
"""
    run = [
        ("overview", {"reelforge.toml": project + table}, []),
        ("overview of the test project", FIXTURE, []),
        ("overview with a list of image providers", {"reelforge.toml": project + '\n[providers]\nimages = ["openai-compatible", "agy"]\n' + images}, []),
        ("overview without a configuration", {}, []),
        ("overview of a broken configuration", {"reelforge.toml": project + "[providers]\nspeech = 'say'\n"}, []),
        ("overview reads the preset of brand.toml", {"reelforge.toml": project, "pack/brand.toml": '[preset]\nmetric = ""\n'}, []),
        ("set a kind on its line", {"reelforge.toml": project + table}, ["set", "speech", "openai-compatible"]),
        ("set a kind not written yet", {"reelforge.toml": project + table}, ["set", "renderer", "hyperframes"]),
        ("set without a providers table", {"reelforge.toml": project}, ["set", "transcription", "openai-compatible"]),
        ("set without a providers table nor a final newline", {"reelforge.toml": project.rstrip("\n")}, ["set", "images", "agy"]),
        ("set on a file with CRLF line ends", {"reelforge.toml": (project + table).replace("\n", "\r\n")}, ["set", "images", "agy"]),
        ("set a kind not written yet, CRLF", {"reelforge.toml": (project + table).replace("\n", "\r\n")}, ["set", "renderer", "hyperframes"]),
        ("set without a table, CRLF", {"reelforge.toml": project.replace("\n", "\r\n")}, ["set", "speech", "elevenlabs"]),
        ("set an image provider that needs settings it has", {"reelforge.toml": project + table + images}, ["set", "images", "openai-compatible"]),
        ("set an image provider without its settings", {"reelforge.toml": project + table}, ["set", "images", "openai-compatible"]),
        ("set an image provider with some of its settings", {"reelforge.toml": project + table + '\n[images.openai-compatible]\nurl = "x"\nmodel = ""\n'}, ["set", "images", "openai-compatible"]),
        ("set an image provider, images not a table", {"reelforge.toml": project + table + '\nimages = 3\n'}, ["set", "images", "openai-compatible"]),
        ("set the same provider", {"reelforge.toml": project + table}, ["set", "speech", "elevenlabs"]),
        ("set an unknown kind", {"reelforge.toml": project + table}, ["set", "video", "x"]),
        ("set an unknown name", {"reelforge.toml": project + table}, ["set", "speech", "say"]),
        ("set in a list moves it first", {"reelforge.toml": project + '\n[providers]\nimages = ["codex", "agy"]   # by preference\n'}, ["set", "images", "agy"]),
        ("set in a list adds it first", {"reelforge.toml": project + '\n[providers]\nimages = ["codex"]\n'}, ["set", "images", "agy"]),
        ("set in a list already first", {"reelforge.toml": project + '\n[providers]\nimages = ["agy", "codex"]\n'}, ["set", "images", "agy"]),
        ("set in a list of one already first", {"reelforge.toml": project + '\n[providers]\nimages = ["agy"]\n'}, ["set", "images", "agy"]),
        ("set in a list on several lines", {"reelforge.toml": project + '\n[providers]\nimages = [\n  "codex",  # first\n  "agy",\n]\nrenderer = "hyperframes"\n'}, ["set", "images", "agy"]),
        ("set a quoted key", {"reelforge.toml": project + "\n[providers]\n\"speech\" = 'elevenlabs'\n"}, ["set", "speech", "openai-compatible"]),
        ("set with a comment on the header", {"reelforge.toml": project + "\n[ providers ]  # who\n\n# speech later\n\n[other]\nx = 1\n"}, ["set", "speech", "openai-compatible"]),
        ("set providers as an inline table", {"reelforge.toml": project + 'providers = { speech = "elevenlabs" }\n'}, ["set", "speech", "openai-compatible"]),
        ("set providers as dotted keys", {"reelforge.toml": 'providers.speech = "elevenlabs"\n' + project}, ["set", "speech", "openai-compatible"]),
        ("set on a broken configuration", {"reelforge.toml": project.replace('language = "en"\n', "") + table}, ["set", "speech", "openai-compatible"]),
        ("set that fixes a wrong provider", {"reelforge.toml": project + '\n[providers]\nspeech = "say"\n'}, ["set", "speech", "elevenlabs"]),
        ("set on a file that is not toml", {"reelforge.toml": project + "[providers\n"}, ["set", "speech", "elevenlabs"]),
        ("set without a configuration", {}, ["set", "speech", "elevenlabs"]),
        ("set after a table that ends without newline", {"reelforge.toml": project + '\n[providers]\nspeech = "elevenlabs"'}, ["set", "images", "agy"]),
        ("set in an empty table at the end", {"reelforge.toml": project + "\n[providers]\n"}, ["set", "images", "agy"]),
        ("set in an empty table at the end without newline", {"reelforge.toml": project + "\n[providers]"}, ["set", "images", "agy"]),
        ("set with a nested providers table", {"reelforge.toml": project + '\n[providers]\nspeech = "elevenlabs"\n[providers.extra]\nx = 1\n'}, ["set", "speech", "openai-compatible"]),
    ]
    return [command(scratch, name, files, ["provider", *argv], cwd="a") for name, files, argv in run]


def init_cases(scratch: Scratch) -> list[dict]:
    answers_full = {
        "language": "it",
        "page_type": "meme",
        "formats": ["image"],
        "name": "Città Nuova",
        "mark": "assets/mark.svg",
        "fonts": {"display": {"family": "Grotesk", "file": "assets/g.woff2", "weight": "300 700"}, "body": {"weight": "500"}},
        "colors": {"background": "#fff", "accent": "#123456"},
        "presenter": True,
        "post_types": {"meme": {}, "news": {"model": "news-recap", "facts_command": "python3 facts.py"}},
        "hashtags": ["#città", "#nuova"],
        "closing": "Ciao!",
        "emoji": False,
        "voice": "  Diretta, ironica.  ",
        "folders": {"content": "social/content", "brand": "social/pack"},
        "states": {"drafts": "bozze"},
        "providers": {"speech": "openai-compatible", "images": "openai-compatible"},
        "images_settings": {"url": "http://localhost:8080", "model": "gpt-image-1", "key_env": "KEY"},
    }
    assets = {"assets/mark.svg": '<svg viewBox="0 0 1 1"></svg>', "assets/g.woff2": {"base64": base64.b64encode(b"wOF2\x00\x01\xff").decode()}}
    source = {
        "packs/brand/brand.toml": '# A pack.\n[identity]\nname = "Plain"\nmark = "brand/mark.svg"\n\n[style]\ntokens = "brand/tokens.css"\n\n'
        '[style.fonts.display]\nfamily = "D"\nfile = "brand/fonts/d.woff2"\nweight = "700"\n\n[style.fonts.body]\nfamily = "B"\nfile = "brand/fonts/b.woff2"\nweight = "400"\n\n'
        '[texts]\nhashtags = ["#plain"]\nclosing = "Bye"\nemoji = true\nvoice = "voice.md"\n',
        "packs/brand/voice.md": "Voice.\n",
        "packs/brand/mark.svg": "<svg/>",
        "packs/brand/fonts/d.woff2": {"base64": base64.b64encode(b"\x00\x01binary").decode()},
        "packs/brand/fonts/b.woff2": {"base64": base64.b64encode(b"\x00\x02binary").decode()},
        "packs/brand/a-b.txt": "sorted after a/ by parts\n",
        "packs/brand/a/b.txt": "x\n",
        "packs/brand/__pycache__/x.pyc": "x",
        "packs/brand/nested/brand.toml": "skipped",
    }
    cases = [
        ("the smallest answers", {}, ["--language", "en", "--name", "My Page"]),
        ("all the answers in a file", {"answers.json": json.dumps(answers_full, ensure_ascii=False), **assets}, ["--answers", "answers.json"]),
        ("flags win over the file", {"answers.json": json.dumps({"language": "it", "name": "File", "providers": {"images": "openai-compatible"}, "images_settings": {"url": "u", "model": "m", "key_env": "K"}}), **assets},
         ["--answers=answers.json", "--name", "Flag", "--images", "agy", "--emoji", "no", "--no-presenter", "--formats", "reel, image ,", "--hashtags", " #a, #b  #c ", "--display-family", "Disp", "--body-file", "assets/g.woff2", "--content-folder", "c", "--published", "fuori", "--post-type", "explainer", "--post-type", "custom=meme", "--facts-command", "custom=node f.mjs", "--accent", "#abcdef", "--brand", "#000"]),
        ("a page type and its preset", {}, ["--language", "en", "--name", "Recap", "--page-type", "news-recap", "--presenter"]),
        ("image settings by flags", {}, ["--language=en", "--name=X", "--images=openai-compatible", "--images-url", "http://x", "--images-model", "m", "--images-key-env", "K", "--images-size", "512x512"]),
        ("a speech provider with its to-do", {}, ["--language", "en", "--name", "X", "--speech", "openai-compatible"]),
        ("a voice and tokens of the project", {"t.css": ":root {}\n"}, ["--language", "en", "--name", "X", "--voice", "Short.", "--tokens", "t.css"]),
        ("brand_from a pack", source, ["--language", "en", "--brand-from", "packs/brand", "--brand-folder", "mine"]),
        ("brand_from a pack with a new name", source, ["--language", "en", "--brand-from", "packs/brand", "--name", "Renamed «x»"]),
        ("brand_from with a brand answer", source, ["--language", "en", "--brand-from", "packs/brand", "--emoji", "yes", "--mark", "m.svg"]),
        ("brand_from without brand.toml", {"packs/empty/x.txt": "x"}, ["--language", "en", "--brand-from", "packs/empty"]),
        ("brand_from without a name to replace", {"packs/p/brand.toml": "[identity]\nmark = 'x'\n"}, ["--language", "en", "--brand-from", "packs/p", "--name", "N"]),
        ("brand_from a pack the engine cannot read", {"packs/p/brand.toml": "[identity]\nname = 'x'\n"}, ["--language", "en", "--brand-from", "packs/p"]),
        ("a file in the way", {"brand/voice.md": "mine\n"}, ["--language", "en", "--name", "X"]),
        ("files in the way", {"reelforge.toml.bak": "", "brand/voice.md": "mine\n", "brand/brand.toml": "x"}, ["--language", "en", "--name", "X"]),
        ("no language", {}, ["--name", "X"]),
        ("an unknown language", {}, ["--language", "fr", "--name", "X"]),
        ("an unknown page type", {}, ["--language", "en", "--name", "X", "--page-type", "vlog"]),
        ("wrong formats", {}, ["--language", "en", "--name", "X", "--formats", "reel,story"]),
        ("no name", {}, ["--language", "en"]),
        ("an empty name", {}, ["--language", "en", "--name="]),
        ("an unknown provider kind", {"a.json": '{"language": "en", "name": "X", "providers": {"video": "x"}}'}, ["--answers", "a.json"]),
        ("an unknown provider name", {}, ["--language", "en", "--name", "X", "--speech", "say"]),
        ("a list of image providers", {"a.json": '{"language": "en", "name": "X", "providers": {"images": ["codex"]}}'}, ["--answers", "a.json"]),
        ("image settings for codex", {}, ["--language", "en", "--name", "X", "--images-url", "u"]),
        ("image settings missing", {}, ["--language", "en", "--name", "X", "--images", "openai-compatible", "--images-url", "u"]),
        ("image settings wrong", {"a.json": '{"language": "en", "name": "X", "providers": {"images": "openai-compatible"}, "images_settings": {"url": "u", "model": " ", "key_env": "K"}}'}, ["--answers", "a.json"]),
        ("image settings with an unknown key", {"a.json": '{"language": "en", "name": "X", "providers": {"images": "openai-compatible"}, "images_settings": {"url": "u", "token": "t"}}'}, ["--answers", "a.json"]),
        ("a wrong hashtag", {}, ["--language", "en", "--name", "X", "--hashtags", "#ok, bad"]),
        ("hashtags in the file not a list", {"a.json": '{"language": "en", "name": "X", "hashtags": "#a"}'}, ["--answers", "a.json"]),
        ("a wrong colour", {}, ["--language", "en", "--name", "X", "--accent", "red"]),
        ("colours with an unknown key", {"a.json": '{"language": "en", "name": "X", "colors": {"link": "#fff"}}'}, ["--answers", "a.json"]),
        ("a wrong colour in the file", {"a.json": '{"language": "en", "name": "X", "colors": {"text": 3}}'}, ["--answers", "a.json"]),
        ("a mark that does not exist", {}, ["--language", "en", "--name", "X", "--mark", "nope.svg"]),
        ("tokens that do not exist", {}, ["--language", "en", "--name", "X", "--tokens", "nope.css"]),
        ("a font file that does not exist", {}, ["--language", "en", "--name", "X", "--display-file", "nope.woff2"]),
        ("fonts with an unknown role", {"a.json": '{"language": "en", "name": "X", "fonts": {"title": {}}}'}, ["--answers", "a.json"]),
        ("a font with an unknown key", {"a.json": '{"language": "en", "name": "X", "fonts": {"body": {"size": "1"}}}'}, ["--answers", "a.json"]),
        ("a font not an object", {"a.json": '{"language": "en", "name": "X", "fonts": {"body": "Inter"}}'}, ["--answers", "a.json"]),
        ("emoji not a boolean", {"a.json": '{"language": "en", "name": "X", "emoji": "yes"}'}, ["--answers", "a.json"]),
        ("presenter not a boolean", {"a.json": '{"language": "en", "name": "X", "presenter": 1}'}, ["--answers", "a.json"]),
        ("voice empty", {"a.json": '{"language": "en", "name": "X", "voice": " "}'}, ["--answers", "a.json"]),
        ("unknown answers", {"a.json": '{"language": "en", "name": "X", "zeta": 1, "alpha": 2}'}, ["--answers", "a.json"]),
        ("folders with an unknown key", {"a.json": '{"language": "en", "name": "X", "folders": {"cache": "c"}}'}, ["--answers", "a.json"]),
        ("a folder absolute", {}, ["--language", "en", "--name", "X", "--content-folder", "/abs"]),
        ("a state not a string", {"a.json": '{"language": "en", "name": "X", "states": {"drafts": 1}}'}, ["--answers", "a.json"]),
        ("a table of the file not an object", {"a.json": '{"language": "en", "name": "X", "colors": "red"}'}, ["--answers", "a.json"]),
        ("fonts.display not an object", {"a.json": '{"language": "en", "name": "X", "fonts": {"display": 1}}'}, ["--answers", "a.json"]),
        ("post types empty", {"a.json": '{"language": "en", "name": "X", "post_types": {}}'}, ["--answers", "a.json"]),
        ("a post type name", {}, ["--language", "en", "--name", "X", "--post-type", "my type"]),
        ("a post type with an unknown key", {"a.json": '{"language": "en", "name": "X", "post_types": {"a": {"source": "x"}}}'}, ["--answers", "a.json"]),
        ("a facts command without a name", {}, ["--language", "en", "--name", "X", "--facts-command", "python3 x.py"]),
        ("a facts command empty", {}, ["--language", "en", "--name", "X", "--facts-command", "a= "]),
        ("an answers file that does not exist", {}, ["--answers", "nope.json"]),
        ("an answers file not json", {"a.json": "{'language': 'en'}"}, ["--answers", "a.json"]),
        ("an answers file with a trailing comma", {"a.json": '{"language": "en",}'}, ["--answers", "a.json"]),
        ("an answers file empty", {"a.json": ""}, ["--answers", "a.json"]),
        ("an answers file not an object", {"a.json": "[1]"}, ["--answers", "a.json"]),
        ("an invalid choice", {}, ["--emoji", "maybe"]),
        ("an option without its value", {}, ["--language", "en", "--name"]),
        ("an option followed by another", {}, ["--name", "--language", "en"]),
        ("an explicit value for a switch", {}, ["--presenter=yes"]),
        ("unknown arguments", {}, ["--foo", "bar", "--language", "en", "-x", "extra", "--nam", "X"]),
        ("unknown arguments after --", {}, ["--language", "en", "--", "--name", "X"]),
        ("a negative number as a value", {}, ["--language", "en", "--name", "-1"]),
        ("a value with a space that starts with a dash", {}, ["--language", "en", "--name", "-a b"]),
        ("the answers make a project the engine cannot read", {"a.json": '{"language": "en", "name": "X", "closing": 5}'}, ["--answers", "a.json"]),
        ("a facts command that is not a string", {"a.json": '{"language": "en", "name": "X", "post_types": {"a": {"facts_command": 1.5}}}'}, ["--answers", "a.json"]),
    ]
    found = [command(scratch, name, files, ["init", *argv]) for name, files, argv in cases]
    found += [
        command(scratch, "on a configured project", base(), ["init", "--language", "en"]),
        command(scratch, "on a configured project, from a subfolder", base(), ["init"], cwd="content/x"),
        command(scratch, "on a configuration that does not load", {"reelforge.toml": "[folders]\r\ncontent = 1\r\n\r\n"}, ["init"]),
        command(scratch, "on a configuration whose brand.toml is missing", {"reelforge.toml": BASE_CONFIG}, ["init", "--help"]),
    ]
    return found


def main() -> None:
    found = importlib.metadata.version("instagram-reel-forge")
    if found != EXPECTED:
        sys.exit(f"generate.py needs ReelForge {EXPECTED}, found {found}")
    with tempfile.TemporaryDirectory() as top:
        scratch = Scratch(Path(top).resolve())
        (scratch.top / "staging").mkdir()
        write = {
            "project.json": project_cases(scratch),
            "info.json": info_cases(scratch),
            "provider.json": provider_cases(scratch),
            "init.json": init_cases(scratch),
        }
    for name, data in write.items():
        (HERE / name).write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    main()
