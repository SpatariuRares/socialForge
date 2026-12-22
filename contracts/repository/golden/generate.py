"""Writes the golden cases of contracts/repository from ReelForge, the oracle of the port.

Run it from a ReelForge checkout at the commit named in contracts/repository/README.md:

    uv run python <socialForge>/contracts/repository/golden/generate.py

Each case is a small project in a temporary folder whose content/ is a git repo of its own with a
local bare remote (remote.git, no network). The case sets it up with `setup` operations (files
written, git commands run), then runs `reelforge <argv>` steps in fresh processes, with no fake:
the real repository.py runs the real git. Every git command (setup and ReelForge's) gets the same
fixed environment: author, committer and their dates, HOME, a minimal global gitconfig, no
system gitconfig, so the commits and their hashes are the same on every run and on both engines.

A step keeps stdout, stderr and the exit code, and the state of git afterwards: HEAD and its
commit (parents, author, committer, message), the files the commit changed, the tree, the status
of the working tree and the refs of the remote. `git` says which git ReelForge finds on its PATH:
the real one, a fake that fails (`fakebin/git`) or none. The temporary root becomes `<ROOT>`.
The cases are data: the TypeScript tests read them and never run this.
"""

import importlib.metadata
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

EXPECTED = "0.16.0"
HERE = Path(__file__).resolve().parent
DATE = "2026-12-22T10:00:00+00:00"

# The fixed environment of every git command; HOME and GIT_CONFIG_GLOBAL are under <ROOT>.
GIT_ENV = {
    "GIT_AUTHOR_NAME": "Forge Test",
    "GIT_AUTHOR_EMAIL": "forge@example.org",
    "GIT_AUTHOR_DATE": DATE,
    "GIT_COMMITTER_NAME": "Forge Test",
    "GIT_COMMITTER_EMAIL": "forge@example.org",
    "GIT_COMMITTER_DATE": DATE,
    "GIT_CONFIG_NOSYSTEM": "1",
    "GIT_TERMINAL_PROMPT": "0",
    "LANG": "C",
    "LC_ALL": "C",
    "TZ": "UTC",
    "HOME": "<ROOT>/home",
    "GIT_CONFIG_GLOBAL": "<ROOT>/home/.gitconfig",
}

GITCONFIG = """\
[user]
\tname = Forge Test
\temail = forge@example.org
[init]
\tdefaultBranch = main
[commit]
\tgpgsign = false
[core]
\tautocrlf = false
\tfsmonitor = false
[advice]
\tdetachedHead = false
"""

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
    "slides": [{"tag": "Step one", "title": "Point one", "text": "Short detail one for testing."}],
}, ensure_ascii=False, indent=2) + "\n"

FAKE_GIT = "#!/bin/sh\necho 'fatal: this git always fails' >&2\nexit 128\n"
REJECT = "#!/bin/sh\necho 'no pushes today' >&2\nexit 1\n"
VETO = "#!/bin/sh\necho 'the pre-commit hook says no' >&2\nexit 1\n"

PROJECT = {
    "reelforge.toml": CONFIG,
    "brand/brand.toml": BRAND,
    "brand/voice.md": "# Voice\n",
    "brand/tokens.css": ":root {}\n",
    "brand/display.woff2": "font",
    "brand/body.woff2": "font",
    "out/.keep": "",
    "examples/.keep": "",
    "home/.gitconfig": GITCONFIG,
}


def write(files: dict, mode: dict | None = None) -> dict:
    found = {"write": files}
    if mode:
        found["mode"] = mode
    return found


def git(*argv: str, cwd: str = "content") -> dict:
    return {"git": list(argv), "cwd": cwd}


def repo(*tracked: tuple[str, str], untracked: dict | None = None, remote: bool = True) -> list:
    """content/ as a git repo on main with `tracked` files committed (pushed to remote.git) and
    `untracked` files left in the working tree."""
    ops = [write({"content/drafts/.keep": "", "content/approved/.keep": "",
                  "content/published/.keep": "", **dict(tracked)}),
           git("init", "-q", "-b", "main"),
           git("add", "-A"),
           git("commit", "-q", "-m", "the content repo")]
    if remote:
        ops += [git("init", "-q", "--bare", "-b", "main", "remote.git", cwd=""),
                git("remote", "add", "origin", "../remote.git"),
                git("push", "-q", "origin", "main")]
    if untracked:
        ops.append(write(untracked))
    return ops


def step(*argv: str) -> dict:
    return {"argv": list(argv)}


def case(name: str, setup: list, *steps: dict, git_found: str = "real") -> dict:
    return {"case": name, "files": PROJECT, "setup": setup, "git": git_found,
            "steps": list(steps)}


POST = ("content/drafts/post/copy.json", COPY)


def cases() -> list[dict]:
    half_done = {"content/drafts/half/copy.json": "{}\n"}
    return [
        case("approve and publish a tracked draft, the rest of content/ left alone",
             repo(POST, ("content/drafts/other/copy.json", COPY), untracked=half_done)
             + [write({"content/drafts/other/copy.json": COPY + "\n"})],
             step("approve", "post"), step("mark-published", "post"), step("approve", "post")),
        case("approve a draft git never tracked", repo(untracked={POST[0]: POST[1]}),
             step("approve", "post")),
        case("publish a draft by hand", repo(POST), step("mark-published", "post")),
        case("a post with several files and a subfolder",
             repo(POST, ("content/drafts/post/facts.json", "{}\n"),
                  ("content/drafts/post/assets/logo.svg", "<svg/>\n")),
             step("approve", "post")),
        case("the push fails: no remote", repo(POST, remote=False)
             + [git("remote", "add", "origin", "../nowhere.git")],
             step("approve", "post"), step("mark-published", "post")),
        case("the push fails: the remote rejects it",
             repo(POST) + [write({"remote.git/hooks/pre-receive": REJECT},
                                 {"remote.git/hooks/pre-receive": 0o755})],
             step("approve", "post")),
        case("the commit fails: a pre-commit hook",
             repo(POST) + [write({"content/.git/hooks/pre-commit": VETO},
                                 {"content/.git/hooks/pre-commit": 0o755})],
             step("approve", "post")),
        case("a git that fails", repo(POST), step("approve", "post"), git_found="fake"),
        case("no git at all", repo(POST), step("approve", "post"), git_found="none"),
        case("content/ is not a repo of its own",
             [write({POST[0]: POST[1], "content/approved/.keep": "", "content/published/.keep": ""})],
             step("approve", "post")),
    ]


# ---------------------------------------------------------------------------------------------
# Running


def env_of(root: Path, path: str) -> dict:
    found = {key: value for key, value in os.environ.items()
             if not key.startswith(("PYTHON", "VIRTUAL_ENV", "GIT_", "CLAUDE_PROJECT_DIR"))}
    found |= {key: value.replace("<ROOT>", str(root)) for key, value in GIT_ENV.items()}
    found["PATH"] = path
    found["PYTHONDONTWRITEBYTECODE"] = "1"
    return found


def run_git(root: Path, argv: list[str], cwd: str = "content") -> str:
    done = subprocess.run(["git", *argv], cwd=root / cwd, env=env_of(root, os.environ["PATH"]),
                          capture_output=True, text=True)
    if done.returncode:
        sys.exit(f"git {' '.join(argv)} failed in {root / cwd}: {done.stderr}")
    return done.stdout


def materialize(root: Path, op: dict) -> None:
    for name, text in op["write"].items():
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(text.encode())
    for name, mode in op.get("mode", {}).items():
        (root / name).chmod(mode)


def state(root: Path) -> dict:
    """The state of git after a step (or the setup): what the TypeScript tests compare."""
    content = root / "content"
    if not (content / ".git").exists():
        return {}
    show = ["show", "-s", "--format=%H%n%P%n%an <%ae> %aI%n%cn <%ce> %cI%n%B", "HEAD"]
    found = {
        "head": run_git(root, show),
        "changed": run_git(root, ["diff-tree", "--root", "--no-commit-id", "-r", "--name-status",
                                  "--no-renames", "HEAD"]),
        "tree": run_git(root, ["ls-tree", "-r", "HEAD"]),
        "status": run_git(root, ["status", "--porcelain=v1", "-uall"]),
    }
    if (root / "remote.git").is_dir():
        found["remote"] = run_git(root, ["for-each-ref", "--format=%(refname) %(objectname)"],
                                  cwd="remote.git")
    return found


def run_case(top: Path, number: int, found: dict) -> dict:
    root = (top / f"case-{number}")
    root.mkdir()
    root = root.resolve()
    materialize(root, {"write": found["files"]})
    for op in found["setup"]:
        if "write" in op:
            materialize(root, op)
        else:
            run_git(root, op["git"], op["cwd"])
    path = os.environ["PATH"]
    if found["git"] == "fake":
        materialize(root, {"write": {"fakebin/git": FAKE_GIT}, "mode": {"fakebin/git": 0o755}})
        path = f"{root / 'fakebin'}:{path}"
    elif found["git"] == "none":
        (root / "empty").mkdir()
        path = str(root / "empty")
    before = state(root)
    steps = []
    for item in found["steps"]:
        done = subprocess.run([sys.executable, "-m", "reelforge", *item["argv"]], cwd=root,
                              env=env_of(root, path), capture_output=True, text=True)
        if "Traceback" in done.stderr:
            sys.exit(f"{found['case']}: {item['argv']} ended in a traceback\n{done.stderr}")
        expected = {
            "stdout": done.stdout.replace(str(root), "<ROOT>"),
            "stderr": done.stderr.replace(str(root), "<ROOT>"),
            "exit": done.returncode,
        } | {key: value.replace(str(root), "<ROOT>") for key, value in state(root).items()}
        steps.append(item | {"expected": expected})
    result = {key: found[key] for key in ("case", "files", "setup", "git")}
    if found["git"] == "fake":
        result["fake_git"] = FAKE_GIT
    return result | {"before": {k: v.replace(str(root), "<ROOT>") for k, v in before.items()},
                     "steps": steps}


def main() -> None:
    version = importlib.metadata.version("instagram-reel-forge")
    if version != EXPECTED:
        sys.exit(f"generate.py needs ReelForge {EXPECTED}, found {version}")
    if shutil.which("git") is None:
        sys.exit("generate.py needs git on the PATH")
    git_version = subprocess.run(["git", "--version"], capture_output=True, text=True).stdout.strip()
    with tempfile.TemporaryDirectory() as top:
        top_path = Path(top).resolve()
        done = [run_case(top_path, n, found) for n, found in enumerate(cases(), 1)]
    data = {"git_env": GIT_ENV, "git_version": git_version, "cases": done}
    (HERE / "cases.json").write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n")


if __name__ == "__main__":
    main()
