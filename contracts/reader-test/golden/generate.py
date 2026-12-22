"""Writes the golden cases of contracts/reader-test from ReelForge, the oracle of the port.

Run it from a ReelForge checkout at the commit named in contracts/reader-test/README.md:

    uv run python <socialForge>/contracts/reader-test/golden/generate.py

Each case is a small project written into a temporary folder, then a list of steps run on it in
order. A command step runs `reelforge <argv>` in a fresh Python process and keeps stdout, stderr,
the exit code, the files it wrote or changed and the files it removed. A call step runs one
function of the engine in a fresh process, `reader_test.guard` (the block of `check` and `render`)
or `publication.reader_summary` (the `reader_test` block of publication.json), and keeps its value
or its error. Before a step, `write` puts files in the project and `remove` takes some away.

The time is frozen: every process starts from a bootstrap that replaces `reader_test._now` with a
function returning FIXED_NOW, so `decision.at` of choice.json and `undone` are the same on every
run. The temporary root becomes `<ROOT>`. The readers' answers are fake and fixed: no model, no
provider, no network. The cases are data: the TypeScript tests read them and never run this.
"""

import base64
import importlib.metadata
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

EXPECTED = "0.16.0"
HERE = Path(__file__).resolve().parent
FIXED_NOW = "2026-12-22T10:00:00+00:00"

BOOTSTRAP = f"""\
import json, sys
from pathlib import Path
from reelforge import reader_test
reader_test._now = lambda: {FIXED_NOW!r}
mode, *args = sys.argv[1:]
if mode == "cli":
    from reelforge import cli
    cli.main(args)
    sys.exit(0)
from reelforge import config, publication
config.project()
cf, content, out = args[0], Path(args[1]), Path(args[2])
try:
    if mode == "guard":
        value = reader_test.guard(cf, content, out)
    else:
        value = publication.reader_summary(cf, out)
    print(json.dumps({{"value": value}}, ensure_ascii=False, indent=2))
except (reader_test.ReaderTestError, publication.PublicationError) as error:
    found = {{"type": type(error).__name__, "message": str(error)}}
    print(json.dumps({{"error": found}}, ensure_ascii=False, indent=2))
"""

# ---------------------------------------------------------------------------------------------
# The project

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
language = "{language}"
formats = ["reel", "carousel", "image"]
"""

READER_TEST = """
[reader_test]
variants = 10
criteria = ["clear", "useful", "new", "concrete", "worth saving"]
scale = { min = 0, max = 2, step = 0.5 }
threshold = 8
profiles.dev = { file = "readers/dev.md" }
profiles.junior = { file = "readers/junior.md", criteria = ["clear", "doable"], \
scale = { min = 0, max = 2, step = 1 }, threshold = 2 }
"""

BRAND = """\
[identity]
name = "Plain"

[style]
tokens = "brand/tokens.css"
{style}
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

DEV = ("clear", "useful", "new", "concrete", "worth saving")
JUNIOR = ("clear", "doable")
NAMES = ("one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten")
WORDS = ("one", "two", "three", "four", "five", "six", "seven", "eight")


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
        **overrides,
    }
    return copy


def dumped(data: object) -> str:
    return json.dumps(data, ensure_ascii=False)


def brief(**values: object) -> str:
    """A Post brief whose [reader_test] has `values` (the dev profile alone by default)."""
    values = {"profiles": ["dev"], **values}
    lines = [f"{key} = {json.dumps(value)}" for key, value in values.items()]
    return '+++\nid = "post"\n[reader_test]\n' + "\n".join(lines) + "\n+++\n# Brief\n"


def project(language: str = "en", reader_test: str | None = READER_TEST, style: str = "",
            with_brief: bool = True, **extra: str) -> dict:
    """The project of the reader test: a plain brand pack, two profiles (dev and junior), the
    post `post` among the drafts with three slides and, by default, a brief that picks dev."""
    files = {
        "reelforge.toml": CONFIG.format(language=language) + (reader_test or ""),
        "brand/brand.toml": BRAND.format(style=style),
        "brand/voice.md": "# Voice\n",
        "brand/tokens.css": ":root {}\n",
        "brand/display.woff2": "font",
        "brand/body.woff2": "font",
        "readers/dev.md": "A senior developer who reads on the train.",
        "readers/junior.md": "A junior developer in the first job.",
        "content/drafts/post/copy.json": dumped(copy_of()),
        "content/approved/.keep": "",
        "content/published/.keep": "",
        "out/.keep": "",
        "examples/.keep": "",
    }
    if with_brief:
        files["out/post/brief.md"] = brief()
    return files | extra


def variant(number: int, hook: str | None = None, **overrides: object) -> dict:
    """The files of variant `number`: the post's copy.json with its own hook and first title."""
    copy = copy_of()
    copy["hook"] = hook or f"Variant {NAMES[number - 1]} hook?"
    copy["slides"][0]["title"] = f"Angle {NAMES[number - 1]}"
    copy.update(overrides)
    return {f"out/post/variants/{number:02d}/copy.json": dumped(copy)}


def variants(*numbers: int) -> dict:
    found = {}
    for number in numbers:
        found |= variant(number)
    return found


def scores_for(total: float, criteria: tuple[str, ...] = DEV) -> dict:
    scores, left = {}, total
    for criterion in criteria:
        given = min(2, left)
        scores[criterion] = given
        left -= given
    return scores


def answer(total: float, criteria: tuple[str, ...] = DEV, **overrides: object) -> str:
    data = {
        "story": "It says to save every month.",
        "scores": scores_for(total, criteria),
        "doubt": "Which bank?",
        "doubt_slide": 2,
        **overrides,
    }
    return json.dumps(data)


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


def call(function: str, cf: str = "post", write: dict | None = None,
         remove: list | None = None) -> dict:
    step = {"call": function, "cf": cf}
    if write:
        step["write"] = write
    if remove:
        step["remove"] = remove
    return step


def record(variant_id: str, profile: str, text: str, *flags: str) -> dict:
    """A `variants record` step, the answer in answer.json."""
    return cli("variants", "record", "post", variant_id, profile, "answer.json", *flags,
               write={"answer.json": text})


def read_all(totals: dict, profile: str = "dev") -> list[dict]:
    criteria = JUNIOR if profile == "junior" else DEV
    return [record(f"{n:02d}", profile, answer(total, criteria)) for n, total in totals.items()]


def edited(path_copy: dict, **changes: object) -> str:
    return dumped({**path_copy, **changes})


# ---------------------------------------------------------------------------------------------
# The cases


def check_cases() -> list[dict]:
    base = project()
    broken = project() | variant(1) | variant(2, slides=[]) | {
        "out/post/variants/03/copy.json": variant(1)["out/post/variants/01/copy.json"],
        "out/post/variants/04/copy.json": "{broken",
        "out/post/variants/05/copy.json": "[1, 2]",
        "out/post/variants/06/notes.txt": "no copy here",
        "out/post/variants/07/copy.json": edited(copy_of(), series="  "),
        "out/post/variants/08/copy.json": edited(copy_of(), hook=None),
        "out/post/variants/09/copy.json": edited(copy_of(), reel_seconds="sixty"),
        "out/post/variants/10/copy.json": edited(copy_of(), format="nothing", name=7),
        "out/post/variants/11/copy.json": edited(copy_of(), hook="Too long " * 30, slides=[
            {"title": "A title far too long for a slide of a carousel " * 4, "text": "x " * 200},
            {"title": "Two"}, {"title": "Three", "text": "Fine."}]),
        "out/post/variants/1/copy.json": dumped(copy_of()),
        "out/post/variants/abc/copy.json": dumped(copy_of()),
        "out/post/variants/100/copy.json": edited(copy_of(), hook="The hundredth?"),
        "out/post/variants/readme.md": "not a variant",
    }
    visible = copy_of(caption="Saving monthly. CAPTION-ONLY detail\n\nMore.")
    visible["hook"] = "Variant one hook?"
    visible["slides"][1]["bubble"] = "Wait, 3% a year?"
    visible["slides"][1]["note"] = "hidden by the page"
    visible["slides"][1]["source"] = "https://example.com"
    visible["slides"][2]["number"] = 3.0
    visible["slides"][2]["unit"] = "%"
    visible["tag_hook"] = "Money"
    visible["cta"] = "Save it"
    visible["setup"] = ""
    hidden_toml = READER_TEST.replace("threshold = 8\n", 'threshold = 8\nhidden = ["note"]\n', 1)
    recap = copy_of(format="news-recap")
    recap.pop("slides")
    recap["news"] = [
        {"title": "First news", "text": "What happened first.", "source": "https://a.example"},
        {"title": "Second news", "text": "What happened next.", "source": "https://b.example"},
        "not a slide",
    ]
    return [
        {"case": "check without a reader test", "files": project(reader_test=None) | variant(1),
         "steps": [cli("variants", "check", "post")]},
        {"case": "check without the post folder", "files": base | variant(1),
         "steps": [cli("variants", "check", "post",
                       remove=["content/drafts/post/copy.json"]),
                   cli("variants", "check", "other")]},
        {"case": "check without variants", "files": base,
         "steps": [cli("variants", "check", "post"),
                   cli("variants", "check", "post", "--json")]},
        {"case": "check ten variants", "files": base | variants(*range(1, 11)),
         "steps": [cli("variants", "check", "post"),
                   cli("variants", "check", "post", "--json")]},
        {"case": "check broken variants and duplicates", "files": broken,
         "steps": [cli("variants", "check", "post"),
                   cli("variants", "check", "post", "--json")]},
        {"case": "check removes the reader files of a variant that broke",
         "files": base | variants(1, 2),
         "steps": [cli("variants", "check", "post"),
                   cli("variants", "check", "post",
                       write={"out/post/variants/02/copy.json": "{"}),
                   cli("variants", "check", "post",
                       write={"out/post/variants/02/copy.json":
                              variant(1)["out/post/variants/01/copy.json"]})]},
        {"case": "check the visible text and hidden fields",
         "files": project()
         | {"reelforge.toml": CONFIG.format(language="en") + hidden_toml}
         | {"out/post/variants/01/copy.json": dumped(visible)},
         "steps": [cli("variants", "check", "post", "--json")]},
        {"case": "check a news recap", "files": base | {"out/post/variants/01/copy.json":
                                                       dumped(recap)},
         "steps": [cli("variants", "check", "post")]},
        {"case": "check two profiles without a brief",
         "files": project(with_brief=False) | variants(1, 2),
         "steps": [cli("variants", "check", "post"),
                   cli("variants", "check", "post", "--json")]},
        {"case": "check in Italian, several readings",
         "files": project(language="it") | variants(1, 2)
         | {"out/post/brief.md": brief(readings=2, aggregate="median", variants=2)},
         "steps": [cli("variants", "check", "post")]},
        {"case": "check with the language of the brief",
         "files": base | variants(1) | {"out/post/brief.md": brief(language="it")},
         "steps": [cli("variants", "check", "post", "--json")]},
        {"case": "check the brief picks the second profile",
         "files": base | variants(1, 2, 3)
         | {"out/post/brief.md": brief(profiles=["junior"], variants=3, threshold=1.5)},
         "steps": [cli("variants", "check", "post"),
                   cli("variants", "check", "post", "--json")]},
        {"case": "check settings errors", "files": base | variants(1),
         "steps": [
             cli("variants", "check", "post",
                 write={"out/post/brief.md": brief(profiles=["nobody"])}),
             cli("variants", "check", "post",
                 write={"out/post/brief.md": '+++\nid = "post"\n'}),
             cli("variants", "check", "post",
                 write={"out/post/brief.md": "+++\nid = \n+++\n"}),
             cli("variants", "check", "post",
                 write={"out/post/brief.md": '+++\nreader_test = "x"\n+++\n'}),
             cli("variants", "check", "post",
                 write={"out/post/brief.md": brief(hidden=["x"])}),
             cli("variants", "check", "post",
                 write={"out/post/brief.md": brief(profiles=["dev", "dev"])}),
             cli("variants", "check", "post",
                 write={"out/post/brief.md": brief(variants=0)}),
             cli("variants", "check", "post",
                 write={"out/post/brief.md": brief(language="xx")}),
             cli("variants", "check", "post",
                 write={"out/post/brief.md": brief()}, remove=["readers/dev.md"]),
             cli("variants", "check", "post",
                 write={"out/post/brief.md": "# Brief without a header\n",
                        "readers/dev.md": "Back."}),
         ]},
        {"case": "check settings of reelforge.toml", "files": base | variants(1),
         "steps": [
             cli("variants", "check", "post", write={"reelforge.toml": CONFIG.format(
                 language="en") + READER_TEST.replace("threshold = 8\n", 'threshold = "high"\n')}),
             cli("variants", "check", "post", write={"reelforge.toml": CONFIG.format(
                 language="en") + READER_TEST.replace("step = 0.5 }", "step = 0.3 }")}),
             cli("variants", "check", "post", write={"reelforge.toml": CONFIG.format(
                 language="en") + READER_TEST.replace("threshold = 8\n",
                                                      'threshold = 8\naggregate = "max"\n')}),
             cli("variants", "check", "post", write={"reelforge.toml": CONFIG.format(
                 language="en") + READER_TEST + "\n[reader_test.extra]\n"}),
         ]},
        {"case": "check prints the warning of brand.toml",
         "files": project(style='sfx = "brand/sfx"\n') | {"brand/sfx/chime.wav": "RIFF"}
         | variants(1),
         "steps": [cli("variants", "check", "post")]},
    ]


def record_cases() -> list[dict]:
    base = project() | variants(1, 2)
    bad = {
        "not JSON": "the reader liked it",
        "not an object": "[1, 2]",
        "missing story and doubt": json.dumps({"scores": scores_for(9), "doubt": " ",
                                               "doubt_slide": 1}),
        "scores not an object": answer(9, scores=[1, 2]),
        "a score missing": answer(9, scores={k: v for k, v in scores_for(9).items()
                                             if k != "new"}),
        "out of scale": answer(9, scores=dict(scores_for(9), clear=2.25)),
        "a string score": answer(9, scores=dict(scores_for(9), clear="high")),
        "a bool score": answer(9, scores=dict(scores_for(9), clear=True)),
        "a list score": answer(9, scores=dict(scores_for(9), clear=[1, "a"])),
        "an extra criterion": answer(9, scores=dict(scores_for(9), zeal=1, art=1)),
        "doubt slide out of range": answer(9, doubt_slide=9),
        "doubt slide a bool": answer(9, doubt_slide=True),
        "doubt slide a float": answer(9, doubt_slide=2.0),
        "everything wrong": json.dumps({"story": 3, "scores": {"clear": -1}, "doubt_slide": 0}),
    }
    return [
        {"case": "record a reading, from a file and from stdin", "files": base,
         "steps": [
             record("01", "dev", answer(9)),
             cli("variants", "record", "post", "la 2", "dev", "-",
                 stdin="```json\n" + answer(8.5, story="  Spaced story.  ") + "\n```\n"),
             cli("variants", "check", "post"),
         ]},
        {"case": "record answers that do not hold", "files": base,
         "steps": [record("01", "dev", text) for text in bad.values()]
         + [cli("variants", "check", "post")]},
        {"case": "record whole floats and fenced without json", "files": base,
         "steps": [
             record("01", "dev", answer(9, scores={"clear": 2.0, "useful": 2, "new": 2.0,
                                                    "concrete": 1.5, "worth saving": 1.5})),
             record("02", "dev", "```\n" + answer(4) + "\n```"),
         ]},
        {"case": "record stops", "files": base | variant(3, slides=[]),
         "steps": [
             record("01", "nobody", answer(9)),
             record("03", "dev", answer(9)),
             record("7", "dev", answer(9)),
             record("x", "dev", answer(9)),
             record("01", "junior", answer(3, JUNIOR)),
             record("01", "dev", answer(9)),
             record("01", "dev", answer(8.5)),
         ]},
        {"case": "record opinions and several readings",
         "files": base | {"out/post/brief.md": brief(readings=2)},
         "steps": [
             record("01", "dev", answer(8)),
             cli("variants", "check", "post"),
             cli("variants", "check", "post", "--json"),
             record("01", "dev", answer(8.5)),
             record("01", "dev", answer(9)),
             record("01", "dev", answer(9, story="A third reader."), "--opinion"),
             record("01", "dev", answer(5, story="A fourth reader."), "--opinion"),
             record("02", "dev", answer(6), "--opinion"),
             cli("variants", "check", "post"),
         ]},
        {"case": "record for two profiles", "files": project(with_brief=False) | variants(1),
         "steps": [
             record("01", "junior", answer(3, JUNIOR)),
             record("01", "junior", answer(3, ("clear", "useful"))),
             record("01", "dev", answer(10)),
             cli("variants", "check", "post"),
         ]},
        {"case": "record after the variant changed", "files": base,
         "steps": [
             *read_all({1: 9, 2: 9}),
             cli("variants", "check", "post", write=variant(2, hook="A new angle?")),
             record("02", "dev", answer(7)),
             cli("variants", "check", "post",
                 write={"readers/dev.md": "A senior developer who hates jargon."}),
         ]},
    ]


def rank_cases() -> list[dict]:
    base = project()
    return [
        {"case": "rank incomplete and empty", "files": base | variants(1, 2),
         "steps": [cli("variants", "rank", "post"),
                   *read_all({1: 9}),
                   cli("variants", "rank", "post", "--json")]},
        {"case": "rank without a usable variant", "files": base | variant(1, slides=[]),
         "steps": [cli("variants", "rank", "post")]},
        {"case": "rank finalists and the zip", "files": base | variants(1, 2, 3),
         "steps": [*read_all({1: 8, 2: 8.5, 3: 9}),
                   cli("variants", "rank", "post", "--json"),
                   cli("variants", "rank", "post")]},
        {"case": "rank no finalist, the recurring problems", "files": base | variants(1, 2, 3),
         "steps": [*read_all({1: 8, 2: 6}),
                   record("03", "dev", answer(7.5, doubt_slide=4, doubt="Where is the rate?")),
                   cli("variants", "rank", "post"),
                   cli("variants", "rank", "post", "--json")]},
        {"case": "rank ties keep the id order", "files": base | variants(1, 2, 3),
         "steps": [*read_all({1: 9, 2: 6, 3: 9}),
                   cli("variants", "rank", "post", "--json")]},
        {"case": "rank two profiles by the lowest share",
         "files": project(with_brief=False) | variants(1, 2, 3),
         "steps": [*read_all({1: 10, 2: 9, 3: 10}),
                   *read_all({1: 3, 2: 4, 3: 2}, "junior"),
                   cli("variants", "rank", "post", "--json"),
                   cli("variants", "rank", "post")]},
        {"case": "rank two profiles without finalists",
         "files": project(with_brief=False) | variants(1, 2),
         "steps": [*read_all({1: 7, 2: 9}),
                   *read_all({1: 3, 2: 1}, "junior"),
                   cli("variants", "rank", "post")]},
        {"case": "rank several readings and opinions",
         "files": base | variants(1, 2) | {"out/post/brief.md": brief(readings=2)},
         "steps": [*read_all({1: 8, 2: 9}),
                   *read_all({1: 9, 2: 9.5}),
                   record("01", "dev", answer(10, story="An opinion."), "--opinion"),
                   record("02", "dev", answer(4, story="Another opinion."), "--opinion"),
                   cli("variants", "rank", "post"),
                   cli("variants", "rank", "post", "--json")]},
        {"case": "rank only opinions above",
         "files": base | variants(5),
         "steps": [*read_all({5: 8}),
                   record("05", "dev", answer(8.5, story="A second reader."), "--opinion"),
                   cli("variants", "rank", "post"),
                   cli("variants", "rank", "post", "--json")]},
        *[
            {"case": f"rank aggregate {aggregate}",
             "files": base | variants(1, 2)
             | {"out/post/brief.md": brief(readings=3, aggregate=aggregate, threshold=5)},
             "steps": [*read_all({1: 9, 2: 6}), *read_all({1: 7.5, 2: 6.5}),
                       *read_all({1: 9, 2: 3}),
                       cli("variants", "rank", "post", "--json"),
                       cli("variants", "rank", "post")]}
            for aggregate in ("first", "mean", "median", "min")
        ],
        {"case": "rank the mean of the grid",
         "files": base | variants(1, 2)
         | {"out/post/brief.md": brief(compare="mean", threshold=1.5)},
         "steps": [*read_all({1: 9, 2: 8}), cli("variants", "rank", "post"),
                   cli("variants", "rank", "post", "--json")]},
        {"case": "rank in Italian with unicode", "files": project(language="it", with_brief=False)
         | variant(1, hook="Perché risparmiare?") | variant(2),
         "steps": [record("01", "dev", answer(9, story="Ho capito: «risparmia»", doubt="Già?"),
                          ),
                   record("01", "junior", answer(3, JUNIOR)),
                   *read_all({2: 9}), *read_all({2: 4}, "junior"),
                   cli("variants", "rank", "post"),
                   cli("variants", "rank", "post", "--json")]},
    ]


def pick_cases() -> list[dict]:
    base = project()
    reason = "The author prefers the new cover"
    return [
        {"case": "pick a finalist", "files": base | variants(1, 2, 3, 4)
         | {"content/drafts/post/a.png": "png"},
         "steps": [*read_all({1: 9, 2: 9, 3: 9, 4: 9.5}),
                   cli("variants", "pick", "post", "la 04"),
                   call("guard"),
                   call("summary")]},
        {"case": "pick below the threshold", "files": base | variants(5, 6),
         "steps": [*read_all({5: 8, 6: 7}),
                   cli("variants", "pick", "post", "05"),
                   cli("variants", "pick", "post", "05", "--below", " "),
                   cli("variants", "pick", "post", "05", "--below", reason, "--by", "spati"),
                   call("summary")]},
        {"case": "pick a finalist with --below", "files": base | variants(1, 2),
         "steps": [*read_all({1: 9}),
                   cli("variants", "pick", "post", "02", "--below", reason),
                   *read_all({2: 5}),
                   cli("variants", "pick", "post", "01", "--below", reason),
                   cli("variants", "pick", "post", "01", "--by", "spati"),
                   cli("variants", "pick", "post", "01")]},
        {"case": "pick keeps the history", "files": base | variants(1, 5),
         "steps": [*read_all({1: 9, 5: 8}),
                   cli("variants", "pick", "post", "01"),
                   cli("variants", "pick", "post", "05", "--below", reason),
                   cli("variants", "pick", "post", "01", "--prune"),
                   cli("variants", "pick", "post", "01", remove=["out/post/variants/choices/01.json"]),
                   ]},
        {"case": "pick prune", "files": base | variants(1, 2, 3) | variant(4, slides=[])
         | {"out/other/variants/01/copy.json": "{}"},
         "steps": [*read_all({1: 9, 2: 9.5, 3: 6}),
                   cli("variants", "pick", "post", "02", "--prune")]},
        {"case": "pick options", "files": base | variants(1, 5),
         "steps": [*read_all({1: 9, 5: 8}),
                   cli("variants", "pick", "post", "01", "--force"),
                   cli("variants", "pick", "post", "05", "--below", "--prune"),
                   cli("variants", "pick", "post", "05", "--below"),
                   cli("variants", "pick", "post", "01", "--prune", "--prune"),
                   cli("variants", "pick", "post", "01", "--by", "a", "--by", "b"),
                   cli("variants", "pick", "post", "9"),
                   cli("variants", "pick", "post", "01", "--prune", "--by", "spati")]},
        {"case": "pick a variant that cannot be read", "files": base | variants(1)
         | variant(2, slides=[]),
         "steps": [*read_all({1: 9}), cli("variants", "pick", "post", "02")]},
        {"case": "pick never touches an approved or published post",
         "files": project(**{"content/drafts/post/copy.json": None}) | variants(1)
         | {"content/approved/post/copy.json": dumped(copy_of())},
         "steps": [*read_all({1: 9}),
                   cli("variants", "pick", "post", "01"),
                   cli("variants", "unpick", "post",
                       write={"out/post/variants/choice.json": json.dumps({"variant": "01"})}),
                   cli("variants", "pick", "post", "01",
                       write={"content/published/post/copy.json": dumped(copy_of())},
                       remove=["content/approved/post/copy.json"])]},
        {"case": "pick into a post without copy.json", "files": project(
            **{"content/drafts/post/copy.json": None, "content/drafts/post/facts.json": "{}"})
         | variants(1),
         "steps": [*read_all({1: 9}), cli("variants", "pick", "post", "01")]},
        {"case": "pick the same text twice", "files": base | variants(1),
         "steps": [*read_all({1: 9}),
                   cli("variants", "pick", "post", "01"),
                   cli("variants", "pick", "post", "01")]},
        {"case": "pick keeps the series of the draft",
         "files": base | variant(1, series="Myths")
         | {"content/drafts/post/copy.json": edited(copy_of(), series="Toolbox")},
         "steps": [*read_all({1: 9}), cli("variants", "pick", "post", "01")]},
        {"case": "pick a draft without series adopts the variant's",
         "files": base | variant(1, series="Toolbox"),
         "steps": [*read_all({1: 9}), cli("variants", "pick", "post", "01")]},
        {"case": "pick a variant without series keeps the draft's",
         "files": base | variant(1)
         | {"content/drafts/post/copy.json": edited(copy_of(), series="Toolbox")},
         "steps": [*read_all({1: 9}), cli("variants", "pick", "post", "01")]},
        {"case": "pick over a draft with a wrong series",
         "files": base | variant(1, series="Myths")
         | {"content/drafts/post/copy.json": edited(copy_of(), series="  ")},
         "steps": [*read_all({1: 9}), cli("variants", "pick", "post", "01")]},
        {"case": "pick over a draft that is not JSON",
         "files": base | variant(1, series="Myths")
         | {"content/drafts/post/copy.json": "{"},
         "steps": [*read_all({1: 9}), cli("variants", "check", "post"),
                   cli("variants", "pick", "post", "01")]},
        {"case": "pick in Italian", "files": project(language="it")
         | variant(1, hook="Perché risparmiare? 📈"),
         "steps": [*read_all({1: 9}), cli("variants", "pick", "post", "1", "--by", "Spàti")]},
    ]


def unpick_cases() -> list[dict]:
    base = project()
    return [
        {"case": "unpick", "files": base | variants(1),
         "steps": [cli("variants", "unpick", "post"),
                   *read_all({1: 9}),
                   cli("variants", "pick", "post", "01"),
                   cli("variants", "unpick", "post", write={
                       "content/drafts/post/copy.json": edited(copy_of(), hook="Another hook?")}),
                   call("guard"),
                   call("summary"),
                   cli("variants", "unpick", "post"),
                   cli("variants", "pick", "post", "01"),
                   cli("variants", "unpick", "post")]},
        {"case": "unpick an old choice", "files": base
         | {"out/post/variants/choice.json": json.dumps({"variant": "04", "read": {},
                                                          "hidden": []}),
            "out/post/variants/choices/07.json": "{}",
            "out/post/variants/choices/x.json": "{}"},
         "steps": [cli("variants", "unpick", "post")]},
        {"case": "unpick a choice without variant", "files": base
         | {"out/post/variants/choice.json": "{}"},
         "steps": [cli("variants", "unpick", "post")]},
    ]


def usage_cases() -> list[dict]:
    base = project() | variants(1)
    lines = [
        ["variants"], ["variants", "check"], ["variants", "check", "post", "--xml"],
        ["variants", "rank", "post", "--json", "x"], ["variants", "record", "post", "01", "dev"],
        ["variants", "record", "post", "01", "dev", "a.json", "--json"], ["variants", "pick"],
        ["variants", "pick", "post"], ["variants", "unpick"], ["variants", "unpick", "post", "x"],
        ["variants", "nothing", "post"],
    ]
    return [{"case": "usage", "files": base, "usage": True,
             "steps": [cli(*argv) for argv in lines]}]


def folder_cases() -> list[dict]:
    example = copy_of()
    files = project() | {
        "examples/post/copy.json": dumped(example),
        "examples/post/variants/01/copy.json": variant(1)["out/post/variants/01/copy.json"],
        "alt/drafts/post/copy.json": dumped(copy_of()),
        "renders/post/variants/01/copy.json": variant(2)["out/post/variants/02/copy.json"],
        "examples/post/brief.md": brief(),
        "renders/post/brief.md": brief(),
    }
    return [
        {"case": "the engine options", "files": files,
         "steps": [cli("variants", "check", "post", "--example"),
                   cli("--example", "variants", "record", "post", "01", "dev", "answer.json",
                       write={"answer.json": answer(9)}),
                   cli("variants", "rank", "post", "--example"),
                   cli("variants", "pick", "post", "01", "--esempio"),
                   cli("variants", "check", "post", "--content=alt", "--out=renders"),
                   cli("variants", "record", "post", "01", "dev", "answer.json",
                       "--content=alt", "--out=renders"),
                   cli("variants", "rank", "post", "--content=alt", "--out=renders"),
                   cli("variants", "pick", "post", "01", "--content=alt", "--out=renders"),
                   cli("variants", "unpick", "post", "--out=renders", "--content=alt"),
                   ]},
        {"case": "a subfolder", "files": files | {"sub/deeper/.keep": ""}, "cwd": "sub/deeper",
         "steps": [cli("variants", "check", "post")]},
    ]


def library_cases() -> list[dict]:
    """guard and reader_summary on choice.json files written by hand."""
    base = project() | variants(1)
    choice = {
        "version": 2,
        "variant": "05",
        "read": {"hook": "x"},
        "hidden": [],
        "revision": "0123456789abcdef",
        "decision": {
            "at": "2026-12-18T10:00:00+00:00",
            "by": "spati",
            "below_threshold": True,
            "reason": "The new cover",
            "score": 8,
            "scores": {"dev": 8},
            "thresholds": {"dev": 8},
            "readings": {"dev": 1},
            "aggregates": {"dev": "mean"},
            "finalists": [],
            "simulated": "Simulated readers.",
        },
    }
    at = "out/post/variants/choice.json"
    copy = copy_of()
    view = {
        "hook": copy["hook"],
        "slides": [{key: value for key, value in slide.items()} for slide in copy["slides"]],
    }
    return [
        {"case": "guard and summary without a choice", "files": base,
         "steps": [call("guard"), call("summary")]},
        {"case": "summary of a full choice", "files": base | {at: json.dumps(choice)},
         "steps": [call("summary")]},
        {"case": "summary of an old choice", "files": base
         | {at: json.dumps({"variant": "04", "read": {"hook": "x"}, "hidden": []})},
         "steps": [call("summary")]},
        {"case": "summary of a hand decision", "files": base
         | {at: json.dumps({"variant": "05", "read": {"hook": "x"}, "hidden": [],
                            "decision": {"by": "author", "finalist": False,
                                         "reason": "The new cover"}})},
         "steps": [call("summary"),
                   call("summary", write={at: json.dumps(
                       {"variant": "05", "decision": {"finalist": True,
                                                       "below_threshold": None}})}),
                   call("summary", write={at: json.dumps(
                       {"variant": 5, "revision": "", "decision": {"finalist": 1}})})]},
        {"case": "summary of a broken choice", "files": base,
         "steps": [call("summary", write={at: "{broken"}),
                   call("summary", write={at: "[1]"}),
                   call("summary", write={at: json.dumps(
                       {"variant": "05", "read": {}, "hidden": [], "decision": "by hand"})})]},
        {"case": "guard a choice", "files": base | {at: json.dumps(
            {"variant": "01", "read": view, "hidden": ["image", "pose"]})},
         "steps": [call("guard"),
                   call("guard", write={"content/drafts/post/copy.json": edited(
                       copy, slides=[dict(s, image="a.png") for s in copy["slides"]])}),
                   call("guard", write={"content/drafts/post/copy.json": edited(
                       copy, hook="A longer hook that explains more?", caption="new")}),
                   call("guard", write={"content/drafts/post/copy.json": edited(
                       copy, slides=copy["slides"][:2] + [{"title": "New", "text": "Many"}]
                       + copy["slides"][2:], tag_hook="Tag")}),
                   call("guard", write={at: json.dumps(
                       {"variant": "01", "read": view, "hidden": ["image"],
                        "revision": "0000000000000000"})}),
                   ]},
        {"case": "guard a long diff", "files": base | {at: json.dumps(
            {"variant": "01", "hidden": [], "read": {
                "hook": "h", "slides": [{"title": f"T{n}", "text": f"x{n}"} for n in range(40)]}})}
         | {"content/drafts/post/copy.json": edited(copy, hook="h", slides=[
             {"title": f"T{n}", "text": f"x{n}" if n % 9 else f"y{n}"} for n in range(40)])},
         "steps": [call("guard")]},
    ]


# ---------------------------------------------------------------------------------------------
# Running


def materialize(root: Path, files: dict) -> None:
    for name, content in files.items():
        path = root / name
        if content is None:
            path.unlink(missing_ok=True)
            continue
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content.encode())


def snapshot(root: Path) -> dict[str, bytes]:
    return {
        path.relative_to(root).as_posix(): path.read_bytes()
        for path in sorted(root.rglob("*"))
        if path.is_file()
    }


def content(data: bytes, root: Path) -> str | dict:
    try:
        return data.decode().replace(str(root), "<ROOT>")
    except UnicodeDecodeError:
        return {"base64": base64.b64encode(data).decode()}


def run_case(top: Path, number: int, case: dict, bootstrap: Path) -> dict:
    root = top / f"case-{number}"
    root.mkdir()
    root = root.resolve()
    files = {name: text for name, text in case["files"].items() if text is not None}
    materialize(root, files)
    cwd = root / case.get("cwd", "")
    env = {
        key: value
        for key, value in os.environ.items()
        if not key.startswith(("PYTHON", "VIRTUAL_ENV", "COLUMNS"))
    }
    env |= {"PYTHONDONTWRITEBYTECODE": "1"}
    steps = []
    for step in case["steps"]:
        materialize(root, step.get("write", {}))
        for name in step.get("remove", []):
            (root / name).unlink()
        before = snapshot(root)
        if "call" in step:
            argv = [step["call"], step["cf"], str(root / "content"), str(root / "out")]
        else:
            argv = ["cli", *step["argv"]]
        done = subprocess.run(
            [sys.executable, str(bootstrap), *argv],
            cwd=cwd,
            env=env,
            input=step.get("stdin", ""),
            capture_output=True,
            text=True,
        )
        after = snapshot(root)
        expected = {
            "stdout": done.stdout.replace(str(root), "<ROOT>"),
            "stderr": done.stderr.replace(str(root), "<ROOT>"),
            "exit": done.returncode,
            "written": {name: content(data, root) for name, data in after.items()
                        if before.get(name) != data},
            "removed": sorted(name for name in before if name not in after),
        }
        if "call" in step:
            if done.returncode != 0:
                sys.exit(f"{case['case']}: {step['call']} failed\n{done.stderr}")
            expected = {"outcome": expected["stdout"], "written": expected["written"],
                        "removed": expected["removed"]}
        if "Traceback" in done.stderr:
            sys.exit(f"{case['case']}: {step} ended in a traceback\n{done.stderr}")
        steps.append(step | {"expected": expected})
    found = {"case": case["case"], "files": files}
    if "cwd" in case:
        found["cwd"] = case["cwd"]
    if case.get("usage"):
        found["usage"] = True
    return found | {"steps": steps}


def main() -> None:
    found = importlib.metadata.version("instagram-reel-forge")
    if found != EXPECTED:
        sys.exit(f"generate.py needs ReelForge {EXPECTED}, found {found}")
    groups = {
        "check": check_cases(),
        "record": record_cases(),
        "rank": rank_cases(),
        "pick": pick_cases(),
        "unpick": unpick_cases(),
        "usage": usage_cases(),
        "folders": folder_cases(),
        "library": library_cases(),
    }
    with tempfile.TemporaryDirectory() as top:
        top_path = Path(top).resolve()
        bootstrap = top_path / "bootstrap.py"
        bootstrap.write_text(BOOTSTRAP)
        number = 0
        written = {}
        for name, cases in groups.items():
            done = []
            for case in cases:
                number += 1
                done.append(run_case(top_path, number, case, bootstrap))
            written[name] = done
    data = {"now": FIXED_NOW, "groups": written}
    (HERE / "cases.json").write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n")


if __name__ == "__main__":
    main()
