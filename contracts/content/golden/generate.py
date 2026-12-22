"""Writes the golden cases of contracts/content from ReelForge, the oracle of the port.

Run it from a ReelForge checkout at the commit named in contracts/content/README.md:

    uv run python <socialForge>/contracts/content/golden/generate.py

Each case is a small project written into a temporary folder, then a list of steps run on it in
order, each `reelforge <argv>` in a fresh Python process started from a bootstrap. A step keeps
stdout, stderr, the exit code, the files it wrote or changed and the files it removed. Before a
step, `write` puts files in the project and `remove` takes some away.

The bootstrap replaces what this slice does not own with fakes that the TypeScript tests copy:

- the Renderer: `cli.prepare` writes the carousel page of the filled project (1080×1350), and
  `cli.render` writes post-N.jpg (a JPEG header and the slide's name), reel.mp4, image.jpg and
  caption.txt, then handoff.json with `handoff.write`; `.fake-skip` in the renders folder of the
  post lists parts it leaves out, `.fake-size` (`WxH`) the size of its slides;
- git: `states.tracked` and `states.commit_and_push` read and write `<content>/.git/untracked`,
  `.git/commits.log` and `.git/fail`, so approve and mark-published run without git;
- the clock of the zip: every member is stamped 2026-01-01 00:00:00 with mode 0o100644.

The hook-check runs `python -m reelforge check` in a child process without the bootstrap: check
needs none of the fakes. The temporary root becomes `<ROOT>` (stdin too); in delivery.json the
source fingerprint becomes `<SOURCE>` and each media hash `<MEDIA>`, as they hash absolute paths
and the engine's own files. `digests` pins the hash itself on fixed path strings. The cases are
data: the TypeScript tests read them and never run this.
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
FIXED_NOW = "2026-12-22T10:00:00+00:00"

BOOTSTRAP = """\
import sys
import zipfile
from reelforge import cli, handoff, post_formats, states
from reelforge.content import composed
from reelforge.models import model_of

APP0 = b"\\xff\\xe0\\x00\\x10JFIF\\x00\\x01\\x01\\x00\\x00\\x01\\x00\\x01\\x00\\x00"


def jpeg(width, height):
    sof0 = (
        b"\\xff\\xc0\\x00\\x11\\x08"
        + height.to_bytes(2)
        + width.to_bytes(2)
        + b"\\x03\\x01\\x22\\x00\\x02\\x11\\x01\\x03\\x11\\x01"
    )
    return b"\\xff\\xd8" + APP0 + sof0 + b"\\xff\\xd9"


def fake_prepare(cf, content, out, formats=None):
    formats = formats or post_formats.required(cf, content)
    if "carousel" in formats:
        page = out / cf / "carousel" / "index.html"
        page.parent.mkdir(parents=True, exist_ok=True)
        page.write_text('<div id="root" data-width="1080" data-height="1350"></div>\\n')


def fake_render(cf, content, out, parts=None):
    formats = post_formats.required(cf, content)
    parts = parts or (*formats, "caption")
    post = composed(cf, content)
    folder = out / cf
    folder.mkdir(parents=True, exist_ok=True)
    skip_file = folder / ".fake-skip"
    skip = set(skip_file.read_text().split()) if skip_file.is_file() else set()
    size_file = folder / ".fake-size"
    size = (1080, 1350)
    if size_file.is_file():
        width, height = size_file.read_text().strip().split("x")
        size = (int(width), int(height))
    for part in parts:
        if part in skip:
            continue
        if part == "carousel":
            for n in range(1, len(model_of(post).carousel(post)) + 1):
                (folder / f"post-{n}.jpg").write_bytes(jpeg(*size) + f"{cf} slide {n}".encode())
        elif part == "reel":
            (folder / "reel.mp4").write_bytes(f"fake reel {cf}".encode())
        elif part == "image":
            (folder / "image.jpg").write_bytes(jpeg(1080, 1350) + b"image")
        elif part == "caption":
            (folder / "caption.txt").write_text(str(post.get("caption") or "").strip() + "\\n")
    handoff.write(cf, post, content, folder, formats=formats)


def fake_tracked(repo, path, git=None):
    file = repo / ".git" / "untracked"
    return path not in (file.read_text().splitlines() if file.is_file() else [])


def fake_commit_and_push(repo, paths, message, git=None):
    with (repo / ".git" / "commits.log").open("a") as log:
        log.write(f"{message}: {' '.join(paths)}\\n")
    fail = repo / ".git" / "fail"
    return fail.read_text().strip() if fail.is_file() else None


_from_file = zipfile.ZipInfo.from_file.__func__


def from_file(cls, filename, arcname=None, *, strict_timestamps=True):
    zinfo = _from_file(cls, filename, arcname, strict_timestamps=strict_timestamps)
    zinfo.date_time = (2026, 1, 1, 0, 0, 0)
    zinfo.external_attr = (0o100644 & 0xFFFF) << 16
    return zinfo


zipfile.ZipInfo.from_file = classmethod(from_file)
cli.prepare = fake_prepare
cli.render = fake_render
states.tracked = fake_tracked
states.commit_and_push = fake_commit_and_push
cli.main(sys.argv[1:])
sys.exit(0)
"""

# ---------------------------------------------------------------------------------------------
# The projects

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
formats = {formats}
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
emoji = {emoji}
voice = "voice.md"
{avoid}{extra}"""

WORDS = ("one", "two", "three", "four", "five", "six", "seven", "eight")
FORMATS = '["reel", "carousel", "image"]'
SOURCE = ["sh", "-c", "cat facts/$0.json"]


def copy_of(slide_count: int = 3, **overrides: object) -> dict:
    """The copy.json of an explainer, as the tests of the engine write it (write_explainer)."""
    slides = [
        {
            "tag": f"Step {WORDS[n - 1]}",
            "title": f"Point {WORDS[n - 1]}",
            "text": f"Short detail {WORDS[n - 1]} for testing.",
        }
        for n in range(1, slide_count + 1)
    ]
    copy = {
        "format": "explainer",
        "name": "Compound interest",
        "hook": "Saving every month? Here is what happens. 📈",
        "emoji": "📈",
        "reel_seconds": 60,
        "caption": "  Saving every month? Here is what happens. 📈\n\nDetails inside.  ",
        "slides": slides,
    }
    for key, value in overrides.items():
        if value is None:
            copy.pop(key, None)
        else:
            copy[key] = value
    return copy


def dumped(data: object) -> str:
    return json.dumps(data, ensure_ascii=False)


def toml_list(items: list) -> str:
    return "[" + ", ".join(json.dumps(item) for item in items) + "]"


def plain(copy: dict | None = None, *, state: str = "drafts", post: str = "post",
          formats: str = FORMATS, config: str = "", emoji: str = "true", avoid: list | None = None,
          brand: str = "", facts: dict | None = None) -> dict:
    """The plain project: a brand pack without presenter, blocks or models, the post `post` in
    `state` (None: no post)."""
    files = {
        "reelforge.toml": CONFIG.format(formats=formats) + config,
        "brand/brand.toml": BRAND.format(
            emoji=emoji,
            avoid=f"avoid = {toml_list(avoid)}\n" if avoid else "",
            extra=brand,
        ),
        "brand/voice.md": "# Voice\n",
        "brand/tokens.css": ":root {}\n",
        "brand/display.woff2": "font",
        "brand/body.woff2": "font",
        "content/drafts/.keep": "",
        "content/approved/.keep": "",
        "content/published/.keep": "",
        "out/.keep": "",
        "examples/.keep": "",
    }
    if state is not None:
        files[f"content/{state}/{post}/copy.json"] = dumped(copy_of() if copy is None else copy)
        if facts is not None:
            files[f"content/{state}/{post}/facts.json"] = dumped(facts)
    return files


def checks_config(*commands: list[str]) -> str:
    return "\n[checks]\ncommands = [" + ", ".join(toml_list(c) for c in commands) + "]\n"


def post_types(**types: list[str] | None) -> str:
    lines = []
    for name, command in types.items():
        lines.append(f"\n[post_types.{name}]\nmodel = \"explainer\"\n")
        if command is not None:
            lines.append(f"facts_command = {toml_list(command)}\n")
    return "".join(lines)


def example_project() -> dict:
    """The engine example: examples/brand with the two example posts among the drafts and their
    facts."""
    oracle = Path(reelforge.__file__).resolve().parents[2] / "examples"
    files = {
        "reelforge.toml": CONFIG.format(formats=FORMATS),
        "content/drafts/.keep": "",
        "content/approved/.keep": "",
        "content/published/.keep": "",
        "out/.keep": "",
        "examples/.keep": "",
    }
    for name in ("brand.toml", "voice.md", "tokens.css", "mark.svg", "knowledge/niche.md"):
        files[f"brand/{name}"] = (oracle / "brand" / name).read_text()
    files["brand/fonts/space-grotesk.woff2"] = "font"
    files["brand/fonts/inter.woff2"] = "font"
    facts = json.loads((oracle / "facts/facts.json").read_text())
    for post in ("compound-interest", "week-in-review"):
        files[f"content/drafts/{post}/copy.json"] = (oracle / "posts" / post / "copy.json").read_text()
        files[f"content/drafts/{post}/facts.json"] = json.dumps(facts[post], indent=2)
    return files


def cli(*argv: str, write: dict | None = None, remove: list | None = None,
        stdin: str | None = None) -> dict:
    step = {"argv": list(argv)}
    if write:
        step["write"] = write
    if remove:
        step["remove"] = remove
    if stdin is not None:
        step["stdin"] = stdin
    return step


def case(name: str, files: dict, *steps: dict, cwd: str | None = None,
         usage: bool = False) -> dict:
    found = {"case": name, "files": files, "steps": list(steps)}
    if cwd is not None:
        found["cwd"] = cwd
    if usage:
        found["usage"] = True
    return found


def checks(name: str, files: dict, copy_overrides: list[dict], cf: str = "post") -> dict:
    """One case, a check step per copy.json."""
    steps = [
        cli("check", cf, write={f"content/drafts/{cf}/copy.json": dumped(copy_of(**changes))})
        for changes in copy_overrides
    ]
    return case(name, files, *steps)


# ---------------------------------------------------------------------------------------------
# The cases

INSPIRATION = "https://www.example.org/inspiration-video"
RESEARCH = {"fact": "100 a month become 15,500", "url": "https://www.example.org/research"}


def check_cases() -> list[dict]:
    base = plain()
    facts_at = "content/drafts/post/facts.json"
    tags = " ".join(f"#tag{n}" for n in range(31))
    many_slides = [
        {"tag": f"Step {n}", "title": f"Point {n}", "text": "Short detail for testing."}
        for n in range(1, 12)
    ]
    assets_at = "content/drafts/post/assets.json"
    choice_at = "out/post/variants/choice.json"
    required = (
        '\n[[assets.required]]\nfile = "brand/logo.png"\nblocks = ["cover"]\n'
        '\n[[assets.required]]\nfile = "brand/badge.png"\n'
    )
    return [
        case("a post that holds", base, cli("check", "post")),
        case("the example posts hold", example_project(), cli("check", "compound-interest"),
             cli("check", "week-in-review")),
        checks("missing fields", base, [{"hook": None}, {"slides": None}, {"caption": None},
                                        {"slides": []}, {"format": "nothing"}]),
        checks("too many slides", base,
               [{"slides": many_slides}]),
        checks("the caption", base, [{"caption": "   "}, {"caption": "x" * 2201},
                                     {"caption": f"Saving? {tags}"}]),
        checks("the caption without emoji", plain(emoji="false"), [{}]),
        checks("a phrase to avoid", plain(avoid=["what happens"]), [{}]),
        case("the inspiration of facts.json", base,
             cli("check", "post", write={facts_at: dumped({
                 "name": "x", "research": [RESEARCH],
                 "inspiration": [{"url": INSPIRATION, "author": "Jane Doe"}]}),
                 "content/drafts/post/copy.json": dumped(copy_of(
                     caption="As Jane Doe says, save.\n\nDetails inside."))}),
             cli("check", "post", write={"content/drafts/post/copy.json": dumped(copy_of(
                 caption=f"Seen on {INSPIRATION}.\n\nDetails inside."))}),
             cli("check", "post", write={"content/drafts/post/copy.json": dumped(copy_of(
                 slides=[dict(copy_of()["slides"][0], source=INSPIRATION),
                         *copy_of()["slides"][1:]]))}),
             cli("check", "post", write={facts_at: dumped({
                 "name": "x", "research": [{"fact": "f", "url": INSPIRATION}],
                 "inspiration": [{"url": INSPIRATION}, {"author": "Nobody"}, "loose"]}),
                 "content/drafts/post/copy.json": dumped(copy_of())}),
             cli("check", "post", write={facts_at: dumped({"name": "x", "research": [],
                                                           "inspiration": "a list"})})),
        checks("the series", base, [{"series": 5}, {"series": "  "}, {"series": "Toolbox"}]),
        checks("the formats", base, [{"formats": "reel"}, {"formats": []}, {"formats": ["video"]},
                                     {"formats": ["reel", "reel", "image", "image"]},
                                     {"formats": [1]}, {"formats": ["reel"]}]),
        case("the assets the brand pack requires", plain(brand=required),
             cli("check", "post"),
             cli("check", "post", write={"brand/logo.png": "", "brand/badge.png": ""}),
             cli("check", "post", write={"brand/logo.png": "png", "brand/badge.png": "png"}),
             cli("check", "post", write={"content/drafts/post/copy.json": dumped(
                 copy_of(formats=["reel"]))}, remove=["brand/logo.png"])),
        case("the assets of the post", base,
             cli("check", "post", write={assets_at: "{broken"}),
             cli("check", "post", write={assets_at: "[1]"}),
             cli("check", "post", write={assets_at: dumped({"slides": ["a"]})}),
             cli("check", "post", write={assets_at: dumped({"slides": {
                 "0": ["a.png"], "99": ["a.png"], "x": ["a.png"], "2": "a.png",
                 "3": ["", "b.png"]}})}),
             cli("check", "post", write={assets_at: dumped({"slides": {
                 "1": ["../../../outside.png"], "2": ["logos/missing.png"],
                 "3": ["logos/empty.png"]}}),
                 "content/drafts/post/logos/empty.png": "", "outside.png": "x"}),
             cli("check", "post", write={assets_at: dumped({"slides": {
                 "2": ["logos/one.png"]}}), "content/drafts/post/logos/one.png": "png"})),
        case("the text picked in the reader test", base,
             cli("check", "post", write={choice_at: dumped(
                 {"variant": "01", "read": {"hook": "Another hook?"}, "hidden": []})}),
             cli("check", "post", write={choice_at: dumped(
                 {"variant": "01", "read": {"hook": "x"}, "hidden": [],
                  "revision": "0000000000000000"})})),
        case("check with --provider", base, cli("check", "post", "--provider=codex"),
             cli("check", "post", "--provider=a", "--provider=b")),
    ]


def checks_cases() -> list[dict]:
    failing = ["sh", "-c", "echo bad layout >&2; echo more on stdout; exit 1"]
    silent = ["sh", "-c", "exit 4"]
    passing = ["sh", "-c", "echo fine"]
    missing = ["no-such-check-command", "--flag"]
    return [
        case("a check that passes", plain(config=checks_config(passing)), cli("check", "post")),
        case("a check that fails", plain(config=checks_config(failing)), cli("check", "post")),
        case("a check that fails without a message", plain(config=checks_config(silent)),
             cli("check", "post")),
        case("a check that cannot start", plain(config=checks_config(missing)),
             cli("check", "post")),
        case("checks failing and unavailable",
             plain(config=checks_config(passing, failing, missing, silent)),
             cli("check", "post")),
        case("the checks get the post", plain(config=checks_config(
            ["sh", "-c", 'echo "post is $0" >&2; exit 1'])), cli("check", "post")),
        case("the rules first", plain(copy_of(hook=None), config=checks_config(failing)),
             cli("check", "post")),
    ]


def facts_cases() -> list[dict]:
    types = post_types(
        explainer=SOURCE,
        failing=["sh", "-c", "echo no source today >&2; exit 4"],
        quiet=["sh", "-c", "exit 3"],
        prose=["sh", "-c", "echo not json"],
        listing=["sh", "-c", "echo '[1, 2]'"],
        missing=["no-such-facts-source"],
        bare=None,
    )
    good = {"name": "Compound interest", "research": [RESEARCH], "site": "https://x.org",
            "photos": ["https://x.org/a.jpg"], "instagram": None, "places": ["Rome"]}

    def facts(post: str, data: object) -> dict:
        return {f"facts/{post}.json": data if isinstance(data, str) else dumped(data)}

    base = plain(state=None, config=types) | facts("new", good)
    wrong = [
        {"research": []},
        {"name": "  ", "research": []},
        {"name": "x"},
        {"name": "x", "research": [{"fact": "f"}]},
        {"name": "x", "research": ["loose"]},
        {"name": "x", "research": [{"fact": "", "url": "u"}]},
        {"name": "x", "research": [], "inspiration": "x"},
        {"name": "x", "research": [], "inspiration": [{"author": "a"}]},
        {"name": "x", "research": [], "site": ""},
        {"name": "x", "research": [], "photos": "a"},
        {"name": "x", "research": [], "photos": [""]},
        {"name": "x", "research": [], "instagram": 5},
        {"name": "x", "research": [], "instagram_site": {"handle": "h"}},
        {"name": "x", "research": [], "instagram_site": "h"},
    ]
    declared = (
        '\n[facts]\nplaces = "strings"\nmotto = "string"\nopen = "boolean"\n'
        'pins = "points"\nlinks = "mapping"\n'
    )
    fields = [
        {"places": "Rome"}, {"places": ["Rome", ""]}, {"motto": 5}, {"motto": None},
        {"open": "yes"}, {"pins": [[1, 2], [3]]}, {"pins": [[1, True]]}, {"pins": [[1, 2.5]]},
        {"links": ["a"]}, {"links": {"a": 5}}, {"links": {"a": None, "b": "x"}},
    ]
    return [
        case("facts of a new post", base, cli("facts", "explainer", "new"),
             cli("facts", "explainer", "new")),
        case("facts kept from the research", base | {"content/drafts/new/facts.json": dumped({
            "name": "Old", "research": [{"fact": "kept", "url": "https://kept.org"}],
            "inspiration": [{"url": "https://insp.org"}],
            "instagram_site": {"handle": "h", "url": "https://instagram.com/h"},
            "site": "https://old.org"})}, cli("facts", "explainer", "new")),
        case("facts of an approved post", base | {"content/approved/new/copy.json": "{}"},
             cli("facts", "explainer", "new")),
        case("facts without a source", base, cli("facts", "bare", "new"),
             cli("facts", "bare", "new", write={"content/drafts/new/facts.json": dumped(
                 {"name": "kept", "research": [RESEARCH], "photos": []})})),
        case("facts of an unknown type", base, cli("facts", "nothing", "new")),
        case("facts without post types", plain(state=None), cli("facts", "explainer", "new")),
        case("facts of a bad identifier", base, cli("facts", "explainer", "../up"),
             cli("facts", "explainer", ".hidden"), cli("facts", "explainer", "-x"),
             cli("facts", "explainer", "a" * 129)),
        case("facts sources that fail", base, cli("facts", "failing", "new"),
             cli("facts", "quiet", "new"), cli("facts", "prose", "new"),
             cli("facts", "listing", "new"), cli("facts", "missing", "new")),
        case("facts with a wrong core", base,
             *[cli("facts", "explainer", "new", write=facts("new", data)) for data in wrong]),
        case("facts with the declared fields", plain(state=None, config=types, brand=declared),
             *[cli("facts", "explainer", "new",
                   write=facts("new", {"name": "x", "research": [], **data})) for data in fields]),
    ]


def payload(file: str, cwd: str | None = "<ROOT>") -> str:
    data: dict = {"tool_name": "Write", "tool_input": {"file_path": file}}
    if cwd is not None:
        data["cwd"] = cwd
    return json.dumps(data)


def hook_cases() -> list[dict]:
    base = plain()
    copy = "<ROOT>/content/drafts/post/copy.json"
    broken = dumped(copy_of(hook=None))
    return [
        case("hook payloads with nothing to check", base | {
            "elsewhere/post/copy.json": dumped(copy_of()),
            "content/drafts/lonely/facts.json": "{}",
            "content/drafts/post/notes.md": "x"},
             cli("hook-check", stdin="not json"),
             cli("hook-check", stdin="[1]"),
             cli("hook-check", stdin="{}"),
             cli("hook-check", stdin=json.dumps({"tool_input": {"file_path": ""}})),
             cli("hook-check", stdin=json.dumps({"tool_input": "x"})),
             cli("hook-check", stdin=payload("<ROOT>/content/drafts/post/notes.md")),
             cli("hook-check", stdin=payload("<ROOT>/content/drafts/lonely/facts.json")),
             cli("hook-check", stdin=payload("<ROOT>/elsewhere/post/copy.json")),
             cli("hook-check", stdin=payload("<ROOT>/content/drafts/copy.json"))),
        case("hook on a post that holds", base, cli("hook-check", stdin=payload(copy)),
             cli("hook-check", stdin=payload("<ROOT>/content/drafts/post/facts.json"),
                 write={"content/drafts/post/facts.json": "{}"})),
        case("hook on a post that breaks", base,
             cli("hook-check", stdin=payload(copy),
                 write={"content/drafts/post/copy.json": broken})),
        case("hook with checks that cannot run", plain(config=checks_config(["no-such-check"])),
             cli("hook-check", stdin=payload(copy))),
        case("hook with a failing check", plain(config=checks_config(
            ["sh", "-c", "for n in $(seq 1 30); do echo line $n; done; exit 1"])),
             cli("hook-check", stdin=payload(copy))),
        case("hook on an example post", base | {"examples/post/copy.json": broken},
             cli("hook-check", stdin=payload("<ROOT>/examples/post/copy.json"))),
        case("hook on posts of each state", base | {
            "content/approved/done/copy.json": broken, "content/loose/copy.json": broken},
             cli("hook-check", stdin=payload("<ROOT>/content/approved/done/copy.json")),
             cli("hook-check", stdin=payload("<ROOT>/content/loose/copy.json"))),
        case("hook with a relative path", base | {"content/drafts/bad/copy.json": broken},
             cli("hook-check", stdin=payload("content/drafts/bad/copy.json")),
             cli("hook-check", stdin=payload("content/drafts/bad/copy.json", cwd=None))),
        case("hook on a broken reelforge.toml", base | {"reelforge.toml": "[folders\n"},
             cli("hook-check", stdin=payload(copy))),
    ]


def handoff_cases() -> list[dict]:
    base = plain()
    out = "out/post"
    rendered = {
        f"{out}/post-1.jpg": "jpeg one", f"{out}/post-2.jpg": "jpeg two",
        f"{out}/post-3.jpg": "jpeg three", f"{out}/post-4.jpg": "jpeg four",
        f"{out}/post-5.jpg": "jpeg five", f"{out}/reel.mp4": "reel",
        f"{out}/image.jpg": "image", f"{out}/caption.txt": "The caption.\n",
    }
    publication = dumped({"url": "https://www.instagram.com/p/X/", "date": "2026-12-16",
                          "account": "plain.page", "formats": ["reel"]})
    return [
        case("handoff of a draft", base, cli("handoff", "post"), cli("handoff", "post", "--json")),
        case("handoff of a rendered post", base | rendered, cli("handoff", "post"),
             cli("handoff", "post", "--json")),
        case("handoff of a rendered example post", example_project() | {
            "out/compound-interest/reel.mp4": "reel",
            "out/compound-interest/caption.txt": "Caption\n"},
             cli("handoff", "compound-interest", "--json"),
             cli("handoff", "week-in-review", "--json", write={
                 "out/week-in-review/reel.mp4": "reel"})),
        case("handoff of incomplete slides", base | {
            f"{out}/post-1.jpg": "one", f"{out}/post-2.jpg": "",
            f"{out}/post-4.jpg": "four", f"{out}/post-9.jpg": "nine",
            f"{out}/post-1.mp4": "", f"{out}/caption.txt": "c\n"},
             cli("handoff", "post"), cli("handoff", "post", "--json")),
        case("handoff without slides", base | {f"{out}/caption.txt": "c\n"},
             cli("handoff", "post")),
        case("handoff in each state", plain(state="approved") | {
            "content/published/old/copy.json": dumped(copy_of(series="Toolbox")),
            "content/published/old/publication.json": publication,
            "content/loose/copy.json": dumped(copy_of(name="Loose"))},
             cli("handoff", "post"), cli("handoff", "old"), cli("handoff", "old", "--json"),
             cli("handoff", "loose")),
        case("handoff errors", base | {
            "content/approved/post/copy.json": dumped(copy_of()),
            "content/drafts/empty/facts.json": "{}"},
             cli("handoff", "post"), cli("handoff", "nothing"), cli("handoff", "empty"),
             cli("handoff", "..x")),
        case("handoff of a wrong copy.json", base,
             cli("handoff", "post", write={"content/drafts/post/copy.json": "{broken"}),
             cli("handoff", "post", write={"content/drafts/post/copy.json": dumped(
                 copy_of(formats=["video"]))}),
             cli("handoff", "post", write={"content/drafts/post/copy.json": dumped(
                 copy_of(series=""))}),
             cli("handoff", "post", write={"content/drafts/post/copy.json": dumped(
                 copy_of(formats=["carousel"], series="Toolbox"))}),
             cli("handoff", "post", write={"content/drafts/post/copy.json": dumped(
                 copy_of(hook=None))}),
             cli("handoff", "post", write={"content/drafts/post/publication.json": "{x",
                                           "content/drafts/post/copy.json": dumped(copy_of())})),
        case("handoff of the approved posts", base, cli("handoff", "--approved"),
             cli("handoff", "--approved", "--json"),
             cli("handoff", "--approved", write={
                 "content/approved/b-post/copy.json": dumped(copy_of(name="B")),
                 "content/approved/a-post/copy.json": dumped(copy_of(formats=["carousel"])),
                 "content/approved/no-copy/facts.json": "{}",
                 "out/a-post/post-1.jpg": "1", "out/a-post/post-2.jpg": "2",
                 "out/a-post/post-3.jpg": "3", "out/a-post/post-4.jpg": "4",
                 "out/a-post/post-5.jpg": "5", "out/a-post/caption.txt": "c\n"}),
             cli("handoff", "--approved", "--json")),
    ]


def deliver_cases() -> list[dict]:
    carousel = plain(copy_of(formats=["carousel"])) | {
        "content/drafts/post/logos/one.png": "logo one",
        "out/post/carousel/.slides/stale.jpg": "cached"}
    facts_at = "content/drafts/post/facts.json"
    return [
        case("deliver a carousel", carousel, cli("deliver", "post"), cli("deliver", "post"),
             cli("deliver", "post", "--json", write={facts_at: dumped(
                 {"name": "x", "research": []})}),
             cli("deliver", "post", write={"content/drafts/post/logos/one.png": "logo two"}),
             cli("deliver", "post", remove=["out/post/post-2.jpg"]),
             cli("deliver", "post", write={"out/post/post-3.jpg": "broken"}),
             cli("deliver", "post", write={"out/post/caption.txt": "edited\n"}),
             cli("deliver", "post", "--force"),
             cli("deliver", "post", "--json", "--force")),
        case("deliver every format", plain(), cli("deliver", "post", "--json"),
             cli("deliver", "post"), cli("deliver", "post", remove=["out/post/reel.mp4"])),
        case("deliver a reel and an image", plain(copy_of(formats=["reel", "image"])),
             cli("deliver", "post"), cli("deliver", "post", "--json")),
        case("deliver the example", example_project(), cli("deliver", "compound-interest"),
             cli("deliver", "week-in-review", "--json")),
        case("deliver without the carousel", carousel | {"out/post/.fake-skip": "carousel\n"},
             cli("deliver", "post")),
        case("deliver without the caption", plain() | {"out/post/.fake-skip": "caption\nreel\n"},
             cli("deliver", "post")),
        case("deliver slides of another size", carousel | {"out/post/.fake-size": "800x600"},
             cli("deliver", "post")),
        case("deliver slides that are not JPEG", carousel, cli("deliver", "post"),
             cli("deliver", "post", write={"out/post/post-1.jpg": "not a jpeg",
                                           "out/post/.fake-skip": "carousel"}),
             cli("deliver", "post", "--force")),
        case("deliver a post that breaks the rules", plain(copy_of(hook=None)),
             cli("deliver", "post")),
        case("deliver with a failing check", plain(config=checks_config(
            ["sh", "-c", "echo no >&2; exit 1"])), cli("deliver", "post")),
        case("deliver a big carousel", plain(copy_of(slide_count=8, formats=["carousel"])),
             cli("deliver", "post")),
    ]


def states_cases() -> list[dict]:
    base = plain()
    repo = {"content/.git/HEAD": "ref: refs/heads/main\n"}
    return [
        case("approve and publish without a repo", base, cli("approve", "post"),
             cli("approve", "post"), cli("mark-published", "post"),
             cli("mark-published", "post"), cli("approve", "post")),
        case("publish a draft", base, cli("mark-published", "post")),
        case("approve with a repo", base | repo, cli("approve", "post"),
             cli("mark-published", "post")),
        case("approve an untracked draft", base | repo | {"content/.git/untracked": "drafts/post\n"},
             cli("approve", "post")),
        case("approve and the push fails", base | repo | {"content/.git/fail": "push: rejected\n"},
             cli("approve", "post"), cli("mark-published", "post")),
        case("approve errors", base | {"content/approved/post/copy.json": "{}"},
             cli("approve", "post"), cli("approve", "nothing"), cli("mark-published", "../x"),
             cli("approve", "")),
        case("approve without an approved folder", {
            name: text for name, text in base.items() if name != "content/approved/.keep"},
             cli("approve", "post")),
        case("approve an example", base | {"examples/drafts/trial/copy.json": "{}"},
             cli("approve", "trial", "--example")),
    ]


def usage_cases() -> list[dict]:
    lines = [
        ["check"], ["check", "a", "b"], ["deliver"], ["deliver", "post", "--bogus"],
        ["deliver", "--force"], ["handoff"], ["handoff", "a", "b"], ["handoff", "--approved", "x"],
        ["handoff", "--json"], ["approve"], ["approve", "a", "b"], ["mark-published"],
        ["facts", "x"], ["hook-check", "x"], ["frobnicate"], [],
    ]
    return [case("wrong command lines", plain(), *[cli(*argv) for argv in lines], usage=True)]


def folder_cases() -> list[dict]:
    trial = {"examples/trial/copy.json": dumped(copy_of(formats=["carousel"]))}
    other = {"other/drafts/post/copy.json": dumped(copy_of(name="Other", formats=["carousel"])),
             "other/drafts/.keep": "", "sub/.keep": ""}
    return [
        case("the example posts", plain() | trial, cli("check", "trial", "--example"),
             cli("check", "trial", "--esempio"), cli("handoff", "trial", "--example"),
             cli("deliver", "trial", "--example")),
        case("chosen folders", plain() | other,
             cli("check", "post", "--content=other"),
             cli("handoff", "post", "--content=other", "--out=renders"),
             cli("deliver", "post", "--content=other", "--out=renders", "--json")),
        case("from a subfolder", plain() | other, cli("check", "post"),
             cli("handoff", "post", "--json"), cli("check", "post", "--content=../other"),
             cli("deliver", "post", "--content=../other", "--out=../renders"), cwd="sub"),
        case("without a project", {"empty/.keep": ""}, cli("check", "post"), cwd="empty"),
    ]


# ---------------------------------------------------------------------------------------------
# Running


def materialize(root: Path, files: dict) -> None:
    for name, text in files.items():
        path = root / name
        if text is None:
            path.unlink(missing_ok=True)
            continue
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(text.encode())


def snapshot(root: Path) -> dict[str, bytes]:
    return {
        path.relative_to(root).as_posix(): path.read_bytes()
        for path in sorted(root.rglob("*"))
        if path.is_file()
    }


DIGEST = re.compile(r'"([0-9a-f]{64})"')


def content(name: str, data: bytes, root: Path) -> str | dict:
    try:
        text = data.decode().replace(str(root), "<ROOT>")
    except UnicodeDecodeError:
        return {"base64": base64.b64encode(data).decode()}
    if name.endswith("delivery.json"):
        text = re.sub(r'"source": "[0-9a-f]{64}"', '"source": "<SOURCE>"', text)
        text = DIGEST.sub('"<MEDIA>"', text)
    return text


def run_case(top: Path, number: int, found: dict, bootstrap: Path) -> dict:
    root = top / f"case-{number}"
    root.mkdir()
    root = root.resolve()
    files = {name: text for name, text in found["files"].items() if text is not None}
    materialize(root, files)
    cwd = root / found.get("cwd", "")
    env = {
        key: value
        for key, value in os.environ.items()
        if not key.startswith(("PYTHON", "VIRTUAL_ENV", "COLUMNS", "CLAUDE_PROJECT_DIR"))
    }
    env |= {"PYTHONDONTWRITEBYTECODE": "1"}
    steps = []
    for step in found["steps"]:
        materialize(root, step.get("write", {}))
        for name in step.get("remove", []):
            (root / name).unlink()
        before = snapshot(root)
        done = subprocess.run(
            [sys.executable, str(bootstrap), *step["argv"]],
            cwd=cwd,
            env=env,
            input=step.get("stdin", "").replace("<ROOT>", str(root)),
            capture_output=True,
            text=True,
        )
        after = snapshot(root)
        expected = {
            "stdout": done.stdout.replace(str(root), "<ROOT>"),
            "stderr": done.stderr.replace(str(root), "<ROOT>"),
            "exit": done.returncode,
            "written": {name: content(name, data, root) for name, data in after.items()
                        if before.get(name) != data},
            "removed": sorted(name for name in before if name not in after),
        }
        if "Traceback" in done.stderr:
            message = f"{found['case']}: {step['argv']} ended in a traceback\n{done.stderr}"
            if not os.environ.get("GOLDEN_KEEP_GOING"):
                sys.exit(message)
            print(message.splitlines()[0], done.stderr.strip().splitlines()[-1], file=sys.stderr)
        steps.append(step | {"expected": expected})
    result = {"case": found["case"], "files": files}
    if "cwd" in found:
        result["cwd"] = found["cwd"]
    if found.get("usage"):
        result["usage"] = True
    return result | {"steps": steps}


def digests(top: Path) -> list[dict]:
    """delivery._digest on fixed files: the hash of the path strings and the bytes, pinned."""
    from reelforge import delivery

    vectors = [
        ("", {"a.txt": b"alpha", "b/c.bin": b"\x00\xff\x10"}),
        (f"{EXPECTED}|carousel,caption", {"post-1.jpg": b"\xff\xd8one", "caption.txt": b"Hi\n"}),
        (f"{EXPECTED}|slides", {"città/è.txt": "perché".encode(), "empty": b""}),
    ]
    found = []
    before = Path.cwd()
    for n, (extra, files) in enumerate(vectors):
        # Relative paths from the folder of the vector: the hash takes the path as given, so the
        # strings stay the same on every run and every machine.
        folder = top / f"digest-{n}"
        folder.mkdir()
        os.chdir(folder)
        try:
            paths = []
            for name, data in files.items():
                path = Path(name)
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(data)
                paths.append(path)
            found.append({
                "extra": extra,
                "files": [{"path": str(path),
                           "base64": base64.b64encode(path.read_bytes()).decode()}
                          for path in paths],
                "digest": delivery._digest(paths, extra),
            })
        finally:
            os.chdir(before)
    return found


def main() -> None:
    found = importlib.metadata.version("instagram-reel-forge")
    if found != EXPECTED:
        sys.exit(f"generate.py needs ReelForge {EXPECTED}, found {found}")
    groups = {
        "check": check_cases(),
        "checks": checks_cases(),
        "facts": facts_cases(),
        "hook": hook_cases(),
        "handoff": handoff_cases(),
        "deliver": deliver_cases(),
        "states": states_cases(),
        "usage": usage_cases(),
        "folders": folder_cases(),
    }
    with tempfile.TemporaryDirectory() as top:
        top_path = Path(top).resolve()
        bootstrap = top_path / "bootstrap.py"
        bootstrap.write_text(BOOTSTRAP)
        number = 0
        written = {}
        for name, cases in groups.items():
            done = []
            for item in cases:
                number += 1
                done.append(run_case(top_path, number, item, bootstrap))
            written[name] = done
        vectors = digests(top_path)
    data = {"now": FIXED_NOW, "digests": vectors, "groups": written}
    (HERE / "cases.json").write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n")


if __name__ == "__main__":
    main()
