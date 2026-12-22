"""Writes the golden cases of contracts/media-gen from ReelForge, the oracle of the port.

Run it from a ReelForge checkout at the commit named in contracts/media-gen/README.md, with the
`outfit` extra (numpy), FFmpeg on PATH:

    uv sync --extra outfit
    uv run python <socialForge>/contracts/media-gen/golden/generate.py

No Provider is ever called. The cases run against fakes only: `codex`, `agy` and `magick` are
shell scripts in the project's bin/ (first on PATH, a PATH without the user's own folders), the
HTTP Providers are two servers of this process on 127.0.0.1 (one in place of ElevenLabs, whose
address the voice script gets through a wrapper, one for the openai-compatible servers), each
answering the replies the case scripts and keeping every request it gets.

The command cases write a small project into a temporary folder, run `python -m reelforge <argv>`
(illustration, image, presenter-track) or the voice script (`voice <command>`) in it, and keep
stdout, stderr, the exit code, every file the command wrote or changed, the files it removed and
the requests the servers got. The temporary root becomes `<ROOT>`, the address of the local
server `<SERVER>`, a multipart boundary `<BOUNDARY>`. A binary file is kept once in files/, named
by its content. The library cases call the engine's functions. PYTHONHASHSEED=0 throughout (the
file names of `voice take` hash their text). The cases are data: the TypeScript tests read them
and never run this.
"""

import hashlib
import http.server
import importlib.metadata
import io
import json
import os
import random
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import wave
from pathlib import Path

import numpy as np
from PIL import Image

from reelforge import pose_track, visemes

EXPECTED = "0.16.0"
HERE = Path(__file__).resolve().parent
FILES = HERE / "files"
ENGINE = Path(visemes.__file__).resolve().parents[2]
SCRIPTS = ENGINE / "skills" / "voice" / "scripts"
sys.path.insert(0, str(SCRIPTS))

import speech_providers  # noqa: E402
import voice as voice_script  # noqa: E402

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
language = "it"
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
hashtags = ["#base", "#reel"]
closing = "Un post di prova: seguici!"
emoji = true
avoid = ["frase da non dire"]
voice = "voce.md"
"""
PRESENTER = """
[presenter]
folder = "brand/presenter"
base_outfit = "base"
poses = ["ciao", "spiega", "indica", "pensa", "festeggia"]
expressions = [["sorpresa", "sorride", "perplessa", "decisa", "ride", "boh"]]

[presenter.roles]
greet = "ciao"
celebrate = "festeggia"

[presenter.talking]
base = ["spiega", "indica", "pensa", "ciao"]
"""
VISEMES = ("closed", "small", "open", "wide", "round", "fv")
TALKING = ("spiega", "indica", "pensa", "ciao")

EXPLAINER = {
    "format": "explainer",
    "name": "Il faro",
    "hook": "Perché il faro gira? Tre risposte brevi. 💡",
    "emoji": "💡",
    "tag_hook": "Da sapere",
    "reel_seconds": 40,
    "caption": "Perché il faro gira? Tre risposte brevi. 💡\n\nUna prova del motore.",
    "slides": [
        {"tag": "Luce", "title": "Si vede da lontano", "text": "Un fascio stretto arriva.", "pose": "spiega"},
        {"tag": "Ritmo", "title": "Ogni faro ha il suo", "text": "Le pause dicono quale.", "pose": "indica"},
    ],
}

# The fakes on PATH: they keep what they were given in a log of the project, so the log is among
# the written files of the case; the temporary folder of codex is `<TMP>`.
FAKE_CODEX = r"""#!/bin/sh
if [ "$1" = "login" ]; then
  echo "${FAKE_LOGIN-Logged in using ChatGPT}"
  exit 0
fi
log="$FAKE_LOG"
: > "$log"
previous=""
folder=""
for arg in "$@"; do
  if [ "$previous" = "-C" ]; then folder="$arg"; echo "<TMP>" >> "$log"; else printf '%s\n' "$arg" >> "$log"; fi
  previous="$arg"
done
if [ -n "$OPENAI_API_KEY$CODEX_API_KEY" ]; then echo "an API key" >> "$log"; fi
if [ -n "$FAKE_REFUSE" ]; then echo "You've hit your usage limit. Try again later."; exit 1; fi
if [ -n "$FAKE_NOTHING" ]; then echo "Working."; echo "I could not draw it."; exit 0; fi
cp "$FAKE_IMAGE" "$folder/image.png"
"""
FAKE_AGY = r"""#!/bin/sh
log="$FAKE_AGY_LOG"
: > "$log"
for arg in "$@"; do printf '%s\n' "$arg" >> "$log"; done
find . -type f | sort >> "$log"
if [ -n "$GEMINI_API_KEY$GOOGLE_API_KEY" ]; then echo "an API key" >> "$log"; fi
if [ -n "$FAKE_AGY_ERROR" ]; then
  printf '{"conversation_id": "", "status": "ERROR", "response": "", "error": "%s"}\n' "$FAKE_AGY_ERROR"
  exit 1
fi
cp "$FAKE_IMAGE" image.png
printf '{"conversation_id": "c", "status": "SUCCESS", "response": "Generated image.png"}\n'
"""
FAKE_MAGICK = r"""#!/bin/sh
log="$FAKE_MAGICK_LOG"
: > "$log"
for arg in "$@"; do printf '%s\n' "$arg" >> "$log"; done
exit "${FAKE_MAGICK_EXIT-0}"
"""
# The voice script with the address of ElevenLabs from the environment: the fake server.
VOICE_RUNNER = """\
import os, sys
sys.path.insert(0, {scripts!r})
import speech_providers
speech_providers.ELEVENLABS = os.environ["FAKE_ELEVENLABS"]
import voice
voice.main(sys.argv[1:])
"""


# --- files ---------------------------------------------------------------------------------


def stored(data: bytes, name: str) -> dict:
    """The binary file kept once in files/, named by its content."""
    suffix = Path(name).suffix or ".bin"
    kept = f"{hashlib.sha256(data).hexdigest()[:16]}{suffix}"
    FILES.mkdir(exist_ok=True)
    (FILES / kept).write_bytes(data)
    return {"file": f"files/{kept}"}


BINARY = (".png", ".jpg", ".jpeg", ".webp", ".wav", ".mp3")


def content(data: bytes, name: str):
    """A file of a case: its text when it is UTF-8 and not an image or audio, else in files/."""
    if Path(name).suffix.lower() not in BINARY:
        try:
            return data.decode("utf-8")
        except UnicodeDecodeError:
            pass
    return stored(data, name)


def snapshot(root: Path) -> dict:
    return {str(path.relative_to(root)): path.read_bytes() for path in sorted(root.rglob("*")) if path.is_file()}


def ffmpeg(*args: str) -> None:
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)


def png(width: int = 4, height: int = 6, color: tuple = (200, 40, 40)) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGBA", (width, height), (*color, 255)).save(buffer, "PNG")
    return buffer.getvalue()


def webp(width: int = 6, height: int = 4) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (width, height), (32, 64, 192)).save(buffer, "WEBP", lossless=True)
    return buffer.getvalue()


def tone_mp3(seconds: float, frequency: int) -> bytes:
    """A short MP3 the fake Speech Providers answer: a tone with silence around it."""
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "a.mp3"
        source = f"sine=frequency={frequency}:duration={seconds}:sample_rate=16000"
        ffmpeg("-f", "lavfi", "-i", source, "-af", "adelay=200:all=1,apad=pad_dur=0.3", "-c:a", "libmp3lame", "-q:a", "4", str(out))
        return out.read_bytes()


def tone_wav(seconds: float, frequency: int) -> bytes:
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "a.wav"
        ffmpeg("-f", "lavfi", "-i", f"sine=frequency={frequency}:duration={seconds}:sample_rate=44100", "-af", "apad=pad_dur=0.4", "-ac", "1", str(out))
        return out.read_bytes()


def speech_like(seconds: float, rate: int = 16000, channels: int = 1, seed: int = 7, silent: bool = False) -> np.ndarray:
    """Samples that move like speech: syllables of voiced tones and of hiss, with short and long
    pauses, as float from -1 to 1, one column per channel."""
    rng = np.random.default_rng(seed)
    n = round(seconds * rate)
    x = np.zeros(n)
    if not silent:
        at = int(0.3 * rate)
        while at < n:
            length = int(rng.uniform(0.08, 0.35) * rate)
            t = np.arange(min(length, n - at)) / rate
            kind = rng.integers(0, 4)
            if kind == 0:
                piece = rng.normal(0, 0.25, len(t)) * np.hanning(len(t))
            else:
                f0 = rng.uniform(110, 260)
                piece = sum(np.sin(2 * np.pi * f0 * k * t) / k for k in range(1, 6 + 4 * int(kind))) * 0.3
                piece *= np.hanning(len(t)) * rng.uniform(0.2, 1.0)
            x[at : at + len(t)] = piece
            at += length + int(rng.choice([0.02, 0.05, 0.12, 0.4]) * rate)
    out = np.stack([x * (0.9 if c else 1.0) for c in range(channels)], axis=1)
    return np.clip(out, -1, 1)


def wav_bytes(samples: np.ndarray, rate: int = 16000, width: int = 2) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav:
        wav.setnchannels(samples.shape[1])
        wav.setsampwidth(width)
        wav.setframerate(rate)
        if width == 2:
            wav.writeframes((samples * 32767).astype("<i2").tobytes())
        else:
            wav.writeframes(((samples + 1) * 127.5).astype("u1").tobytes())
    return buffer.getvalue()


def timings(starts: list[float], length: float, words: list[list[float]] | None) -> str:
    ends = [*(start - 0.3 for start in starts[1:]), length - 0.3]
    blocks = []
    for n, (start, end) in enumerate(zip(starts, ends, strict=True), start=1):
        block = {"n": n, "text": f"Frase {n}.", "start": start, "end": round(end, 3)}
        if words is not None:
            block["words"] = [{"word": f"w{i}", "start": at, "end": round(at + 0.4, 3)} for i, at in enumerate(words[n - 1])]
        blocks.append(block)
    return json.dumps(blocks, ensure_ascii=False, indent=1)


# --- the fake HTTP servers -----------------------------------------------------------------


class Server:
    """A server on 127.0.0.1 that answers the scripted replies in order and keeps the requests."""

    def __init__(self, name: str, log: list) -> None:
        self.name = name
        self.log = log
        self.replies: list[dict] = []
        server = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self, *args) -> None:
                pass

            def handle_one(self) -> None:
                length = int(self.headers.get("Content-Length") or 0)
                body = self.rfile.read(length) if length else b""
                server.log.append({"to": server.name, "method": self.command, "path": self.path, "headers": dict(self.headers.items()), "body": body})
                reply = server.replies.pop(0) if server.replies else {"status": 599, "body": "no reply scripted"}
                data = reply["body"]
                data = data.replace("<SERVER>", LOCAL.url).encode() if isinstance(data, str) else data
                self.send_response(reply["status"])
                self.send_header("Content-Type", reply.get("type", "application/json"))
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            do_GET = do_POST = handle_one

        self.http = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.http.server_address[1]}"
        threading.Thread(target=self.http.serve_forever, daemon=True).start()


REQUESTS: list = []
ELEVEN = Server("elevenlabs", REQUESTS)
LOCAL = Server("server", REQUESTS)
KEPT_HEADERS = ("content-type", "authorization", "xi-api-key")


def recorded(request: dict, root: Path) -> dict:
    """A request as a case keeps it: the headers the adapters set, the boundary as <BOUNDARY>."""
    headers = {key.lower(): value for key, value in request["headers"].items() if key.lower() in KEPT_HEADERS}
    body = request["body"]
    boundary = re.search(r"boundary=([0-9a-f]+)", headers.get("content-type", ""))
    if boundary:
        headers["content-type"] = headers["content-type"].replace(boundary.group(1), "<BOUNDARY>")
        body = body.replace(boundary.group(1).encode(), b"<BOUNDARY>")
    try:
        text = body.decode("utf-8")
        kept = text.replace(str(root), "<ROOT>")
    except UnicodeDecodeError:
        kept = stored(body, "body.bin")
    return {"to": request["to"], "method": request["method"], "path": request["path"], "headers": headers, "body": kept}


def served(reply: dict) -> dict:
    """A scripted reply as a case keeps it."""
    body = reply["body"]
    return {**reply, "body": body if isinstance(body, str) else stored(body, reply.get("name", "reply.bin"))}


# --- the command cases ---------------------------------------------------------------------


class Scratch:
    def __init__(self, top: Path) -> None:
        self.top = top
        self.count = 0
        self.tools = top / "tools"
        self.tools.mkdir()
        for tool in ("ffmpeg", "ffprobe"):
            (self.tools / tool).symlink_to(shutil.which(tool))
        self.runner = top / "voice_runner.py"
        self.runner.write_text(VOICE_RUNNER.format(scripts=str(SCRIPTS)))

    def root(self) -> Path:
        self.count += 1
        root = self.top / f"case-{self.count}"
        root.mkdir()
        return root


FAKES = {"bin/codex": FAKE_CODEX, "bin/agy": FAKE_AGY, "bin/magick": FAKE_MAGICK}


def command(scratch: Scratch, name: str, files: dict, argv: list[str], env: dict | None = None, replies: dict | None = None, cwd: str = "") -> dict:
    """One case: `files` written in a new project with the fakes, `argv` run in it."""
    root = scratch.root()
    every = {**FAKES, **files}
    for path, data in every.items():
        target = root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data.encode() if isinstance(data, str) else data)
    for fake in FAKES:
        (root / fake).chmod(0o755)
    before = snapshot(root)
    given = {key: value.replace("<ROOT>", str(root)).replace("<SERVER>", LOCAL.url) for key, value in (env or {}).items()}
    path = os.pathsep.join([str(root / "bin"), str(scratch.tools), str(Path(sys.executable).parent), "/usr/bin", "/bin"])
    environment = {"PATH": path, "HOME": str(root), "LANG": "C.UTF-8", "PYTHONHASHSEED": "0", "FAKE_ELEVENLABS": ELEVEN.url, **given}
    REQUESTS.clear()
    ELEVEN.replies = [dict(reply) for reply in (replies or {}).get("elevenlabs", [])]
    LOCAL.replies = [dict(reply) for reply in (replies or {}).get("server", [])]
    program = [sys.executable, str(scratch.runner), *argv[1:]] if argv[0] == "voice" else [sys.executable, "-m", "reelforge", *argv]
    done = subprocess.run(program, cwd=root / cwd, capture_output=True, text=True, env=environment)
    after = snapshot(root)
    written = {path: content(data, path) for path, data in after.items() if before.get(path) != data}
    gone = sorted(set(before) - set(after))

    def stable(text: str) -> str:
        text = text.replace(str(SCRIPTS.parent), "<VOICE>")
        return text.replace(str(root), "<ROOT>").replace(LOCAL.url, "<SERVER>").replace(ELEVEN.url, "<ELEVENLABS>")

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
            "requests": [recorded(request, root) for request in REQUESTS],
        },
    }
    if env:
        found["env"] = env
    if replies:
        found["replies"] = {server: [served(reply) for reply in queue] for server, queue in replies.items()}
    if gone:
        found["expected"]["removed"] = gone
    return found


def project(presenter: bool = True, providers: str = "", knowledge: str = "", brand_extra: str = "", config_extra: str = "") -> dict:
    files = {
        "reelforge.toml": BASE_CONFIG + providers + config_extra,
        "brand/brand.toml": BASE_BRAND + (PRESENTER if presenter else "") + brand_extra + knowledge,
        "brand/voce.md": "Tono semplice.\n",
    }
    if presenter:
        base = "brand/presenter/base"
        for pose in ("ciao", "spiega", "indica", "pensa", "festeggia"):
            files[f"{base}/{pose}.png"] = POSE
        for pose in TALKING:
            fit = {"pose": pose, "mouths": {v: {"file": f"mouths/{pose}/{v}.png", "x": 1, "y": 1, "w": 2, "h": 1} for v in VISEMES}}
            if pose == "spiega":
                fit["eyelids"] = {"file": "eyelids/spiega.png", "x": 1, "y": 0, "w": 2, "h": 1}
                files[f"{base}/eyelids/spiega.png"] = PATCH
            files[f"{base}/mouth-fit-{pose}.json"] = json.dumps(fit)
            for v in VISEMES:
                files[f"{base}/mouths/{pose}/{v}.png"] = PATCH
        files[f"{base}/foglio.webp"] = SHEET
    return files


def post(files: dict, copy: dict = EXPLAINER, cf: str = "faro", **voices) -> dict:
    folder = f"content/drafts/{cf}"
    found = {**files, f"{folder}/copy.json": json.dumps(copy, ensure_ascii=False)}
    for name, data in voices.items():
        found[f"{folder}/voices/{name.replace('_', '.')}"] = data
    return found


def presenter_track_cases(scratch: Scratch) -> list:
    starts, length = [0, 1.0, 9.0], 14.0
    words = [[], [1.2, 1.9, 2.6, 3.1, 3.7, 4.4, 5.0, 5.8, 6.3, 7.1, 7.9, 8.6], [9.2, 9.9, 10.8, 11.4, 12.1, 12.9, 13.5]]
    voice = wav_bytes(speech_like(length))
    timed = timings(starts, length, words)
    untimed = timings(starts, length, None)
    cases = [
        ("speech with word timings", post(project(), voice_wav=voice, timings_json=timed), ["presenter-track", "faro"]),
        ("speech without word timings", post(project(), voice_wav=voice, timings_json=untimed), ["presenter-track", "faro"]),
        ("a 22.05 kHz stereo voice", post(project(), voice_wav=wav_bytes(speech_like(7.0, 22050, 2, seed=3), 22050), timings_json=timings([0, 1.0, 4.5], 7.0, [[], [1.2, 1.9, 2.6, 3.1, 3.7, 4.2], [4.6, 5.3, 6.1]])), ["presenter-track", "faro"]),
        ("an 8 kHz voice", post(project(), voice_wav=wav_bytes(speech_like(length, 8000, seed=5), 8000), timings_json=timed), ["presenter-track", "faro"]),
        ("a silent voice", post(project(), voice_wav=wav_bytes(speech_like(5.0, silent=True)), timings_json=timings([0, 1.0, 3.0], 5.0, None)), ["presenter-track", "faro"]),
        ("a short voice without a presenter", post(project(presenter=False), voice_wav=wav_bytes(speech_like(3.2, seed=11))), ["presenter-track", "faro"]),
        ("shorter than a frame", post(project(presenter=False), voice_wav=wav_bytes(speech_like(0.05))), ["presenter-track", "faro"]),
        ("a meme post", post(project(), {"format": "meme", "name": "m", "setup": "s", "hook": "h", "image": "m.png", "caption": "c"}, voice_wav=wav_bytes(speech_like(4.0, seed=2)), timings_json=timings([0, 2.0], 4.0, None)) | {"content/drafts/faro/m.png": png(8, 8)}, ["presenter-track", "faro"]),
        ("the post in --content", {**project(presenter=False), **{f"other/drafts/faro/{k}": v for k, v in {"copy.json": json.dumps(EXPLAINER), "voices/voice.wav": wav_bytes(speech_like(2.0, seed=9))}.items()}}, ["presenter-track", "faro", "--content=other"]),
        ("no voice.wav", post(project()), ["presenter-track", "faro"]),
        ("8-bit samples", post(project(), voice_wav=wav_bytes(speech_like(1.0), width=1), timings_json=timings([0], 1.0, None)), ["presenter-track", "faro"]),
        ("not a WAV", post(project(), voice_wav=b"RIFF\x04\x00\x00\x00JUNK", timings_json=timings([0], 1.0, None)), ["presenter-track", "faro"]),
        ("not RIFF", post(project(), voice_wav=b"hello, this is no wave file", timings_json=timings([0], 1.0, None)), ["presenter-track", "faro"]),
        ("timings not JSON", post(project(), voice_wav=voice, timings_json="[{"), ["presenter-track", "faro"]),
        ("timings out of order", post(project(), voice_wav=voice, timings_json=timings([0, 5.0, 3.0], length, None)), ["presenter-track", "faro"]),
        ("more blocks than scenes", post(project(), voice_wav=voice, timings_json=timings([0, 1, 2, 3, 4, 5], length, None)), ["presenter-track", "faro"]),
        ("a provider on presenter-track", post(project(), voice_wav=voice, timings_json=timed), ["presenter-track", "faro", "--provider=codex"]),
    ]
    return [command(scratch, name, files, argv) for name, files, argv in cases]


IMAGES_OPENAI = """
[providers]
images = "openai-compatible"

[images.openai-compatible]
url = "<SERVER>"
model = "gpt-image-1"
key_env = "IMAGES_API_KEY"
size = "1024x1024"
"""
IMAGES_BOTH = """
[providers]
images = ["codex", "agy"]
"""


def image_cases(scratch: Scratch) -> list:
    drawn = png(8, 8, (10, 200, 30))
    log = {"FAKE_LOG": "<ROOT>/codex.log", "FAKE_AGY_LOG": "<ROOT>/agy.log", "FAKE_MAGICK_LOG": "<ROOT>/magick.log", "FAKE_IMAGE": "<ROOT>/drawn.png"}
    base = {**project(), "drawn.png": drawn, "prompt.txt": "A lighthouse at night, flat colors.\n", "ref/one.png": png(3, 3), "ref/two.webp": webp()}
    openai = {**project(providers=IMAGES_OPENAI), "prompt.txt": "A lighthouse.\n", "ref/one.png": png(3, 3)}
    b64 = json.dumps({"data": [{"b64_json": __import__("base64").b64encode(drawn).decode()}]})
    linked = json.dumps({"data": [{"url": "<SERVER>/files/image.png"}]})
    key = {"IMAGES_API_KEY": "sk-test-not-a-key"}
    cases = [
        ("illustration with codex", base, ["illustration", "lighthouse", "a lighthouse turning"], log, None),
        ("illustration, older name", base, ["illustrazione", "lighthouse", "a lighthouse"], log, None),
        ("illustration, magick fails", base, ["illustration", "lighthouse", "a lighthouse"], {**log, "FAKE_MAGICK_EXIT": "1"}, None),
        ("illustration without a presenter", {**project(presenter=False), "drawn.png": drawn}, ["illustration", "lighthouse", "x"], log, None),
        ("illustration, codex not logged in", base, ["illustration", "lighthouse", "x"], {**log, "FAKE_LOGIN": "Not logged in"}, None),
        ("illustration, codex with an API key login", base, ["illustration", "lighthouse", "x"], {**log, "FAKE_LOGIN": "Logged in using an API key - sk-***"}, None),
        ("illustration with agy chosen", {**base, "reelforge.toml": BASE_CONFIG + IMAGES_BOTH}, ["illustration", "lighthouse", "x", "--provider=agy"], log, None),
        ("illustration, an undeclared provider", base, ["illustration", "lighthouse", "x", "--provider=agy"], log, None),
        ("illustration, the provider twice", base, ["illustration", "lighthouse", "x", "--provider=agy", "--provider=codex"], log, None),
        ("illustration, a bad name", base, ["illustration", "Light House", "x"], log, None),
        ("a sheet with references", base, ["image", "sheets", "base-sheet", "prompt.txt", "ref/one.png", "ref/two.webp"], log, None),
        ("a meme, older kind", base, ["immagine", "meme", "joke-1", "prompt.txt"], log, None),
        ("codex draws nothing", base, ["image", "memes", "joke", "prompt.txt"], {**log, "FAKE_NOTHING": "1"}, None),
        ("codex out of quota", base, ["image", "memes", "joke", "prompt.txt"], {**log, "FAKE_REFUSE": "1"}, None),
        ("codex with API keys in the environment", base, ["image", "memes", "joke", "prompt.txt"], {**log, "OPENAI_API_KEY": "sk-x", "CODEX_API_KEY": "sk-y"}, None),
        ("agy with references", {**base, "reelforge.toml": BASE_CONFIG + IMAGES_BOTH}, ["image", "illustrations", "lamp", "prompt.txt", "ref/one.png", "--provider=agy"], log, None),
        ("agy out of quota", {**base, "reelforge.toml": BASE_CONFIG + IMAGES_BOTH}, ["image", "illustrations", "lamp", "prompt.txt", "--provider=agy"], {**log, "FAKE_AGY_ERROR": "RESOURCE_EXHAUSTED: quota"}, None),
        ("agy with an error", {**base, "reelforge.toml": BASE_CONFIG + IMAGES_BOTH}, ["image", "illustrations", "lamp", "prompt.txt", "--provider=agy"], {**log, "FAKE_AGY_ERROR": "the model is busy"}, None),
        ("openai-compatible generation", openai, ["image", "memes", "joke", "prompt.txt"], key, {"server": [{"status": 200, "body": b64}]}),
        ("openai-compatible edit with references", openai, ["image", "sheets", "sheet", "prompt.txt", "ref/one.png"], key, {"server": [{"status": 200, "body": b64}]}),
        ("openai-compatible answers with a link", openai, ["image", "memes", "joke", "prompt.txt"], key, {"server": [{"status": 200, "body": linked}, {"status": 200, "body": drawn, "type": "image/png", "name": "image.png"}]}),
        ("openai-compatible HTTP 500", openai, ["image", "memes", "joke", "prompt.txt"], key, {"server": [{"status": 500, "body": "{\n  \"error\":   \"the server\n is down\"\n}"}]}),
        ("openai-compatible without an image", openai, ["image", "memes", "joke", "prompt.txt"], key, {"server": [{"status": 200, "body": "{\"data\": []}"}]}),
        ("openai-compatible key from .env.local", {**openai, ".env.local": "OTHER=1\nIMAGES_API_KEY=\"sk-from-file\"\n"}, ["image", "memes", "joke", "prompt.txt"], None, {"server": [{"status": 200, "body": b64}]}),
        ("openai-compatible without a key", openai, ["image", "memes", "joke", "prompt.txt"], None, None),
        ("openai-compatible unreachable", {**openai, "reelforge.toml": openai["reelforge.toml"].replace("<SERVER>", "http://127.0.0.1:47999")}, ["image", "memes", "joke", "prompt.txt"], key, None),
    ]
    found = []
    for name, files, argv, env, replies in cases:
        files = {path: (data.replace("<SERVER>", LOCAL.url) if isinstance(data, str) else data) for path, data in files.items()}
        case = command(scratch, name, files, argv, env, replies)
        case["files"] = {path: (data.replace(LOCAL.url, "<SERVER>") if isinstance(data, str) else data) for path, data in case["files"].items()}
        found.append(case)
    return found


ELEVEN_VOICE = """\
name = "Faro"
language = "it"
seeds = [7, 11]
pass_ratio = 0.9
synthetic = true
ai_disclosure = "Voce generata con l'AI."

[elevenlabs]
voice_id = "voice-123"
model = "eleven_v3"

[check.openai-compatible]
url = "<SERVER>"
key_env = "WHISPER_KEY"

[check.same]
"start-up" = "startup"
"""
OPENAI_VOICE = """\
name = "Faro"
design = "warm"

[openai-compatible]
url = "<SERVER>/"
model = "tts-1"
voice = "alloy"
key_env = "SPEECH_KEY"

[check]
words = false

[files]
voice = "voce"
timings = "tempi.json"
"""
KNOWLEDGE = '\n[knowledge]\nspeech_voice = "brand/voice.toml"\n'
SPEECH_OPENAI = '\n[providers]\nspeech = "openai-compatible"\n'


def voice_cases(scratch: Scratch) -> list:
    eleven = {**project(presenter=False, knowledge=KNOWLEDGE), "brand/voice.toml": ELEVEN_VOICE}
    openai = {**project(presenter=False, knowledge=KNOWLEDGE, providers=SPEECH_OPENAI), "brand/voice.toml": OPENAI_VOICE}
    key = {"ELEVENLABS_API_KEY": "el-not-a-key", "WHISPER_KEY": "wh-not-a-key"}
    mp3 = tone_mp3(0.6, 440)
    other = tone_mp3(0.5, 330)
    heard = lambda text: {"status": 200, "body": json.dumps({"text": text})}  # noqa: E731
    said = {"status": 200, "body": mp3, "type": "audio/mpeg", "name": "take.mp3"}
    words = {"status": 200, "body": json.dumps({"text": "x", "words": [{"word": " Il", "start": 0.21, "end": 0.4}, {"word": "faro", "start": 0.5, "end": 0.71}, {"word": " gira.", "start": 1.6, "end": 1.9}]})}
    script = json.dumps({"tags": ["[calm] Il faro gira.", "Ogni start-up ha il suo [short pause] ritmo."], "pauses": [0.4, 0]})
    lines = {**eleven, "content/drafts/faro/voices/script.json": script}
    picked = {
        **eleven,
        "content/drafts/faro/voices/script.json": script,
        "content/drafts/faro/voices/line-1.wav": tone_wav(0.5, 300),
        "content/drafts/faro/voices/line-2.wav": tone_wav(0.7, 500),
        "take.mp3": other,
    }
    phrased = dict(eleven)
    with tempfile.TemporaryDirectory() as tmp:
        spans = Path(tmp) / "voice.wav"
        ffmpeg("-f", "lavfi", "-i", "sine=frequency=300:duration=0.5:sample_rate=44100", "-f", "lavfi", "-i", "sine=frequency=500:duration=0.6:sample_rate=44100", "-filter_complex", "[0]apad=pad_dur=0.5[a];[a][1]concat=n=2:v=0:a=1,apad=pad_dur=0.3", "-ac", "1", str(spans))
        phrased["v/voice.wav"] = spans.read_bytes()
    cases = [
        ("show elevenlabs", eleven, ["voice", "show"], key, None),
        ("show openai-compatible", openai, ["voice", "show"], None, None),
        ("guide of eleven_v3", eleven, ["voice", "guide"], None, None),
        ("guide of the brand pack", {**openai, "brand/voice.toml": OPENAI_VOICE.replace('voice = "alloy"', 'voice = "alloy"\nscript_guide = "guide.md"'), "brand/guide.md": "---\ntags: none\n---\nWrite short sentences.\n"}, ["voice", "guide"], None, None),
        ("guide without tags", {**openai, "brand/voice.toml": OPENAI_VOICE.replace('voice = "alloy"', 'voice = "alloy"\nscript_guide = "guide.md"'), "brand/guide.md": "# no front matter\n"}, ["voice", "show"], None, None),
        ("disclosure said", {**eleven, "caption.txt": "Il faro.\n\nVoce generata con l'AI.\n"}, ["voice", "disclosure", "caption.txt"], None, None),
        ("disclosure missing", {**eleven, "caption.txt": "Il faro.\n"}, ["voice", "disclosure", "caption.txt"], None, None),
        ("disclosure not declared", {**openai, "caption.txt": "Il faro.\n"}, ["voice", "disclosure", "caption.txt"], None, None),
        ("no voice declared", project(presenter=False), ["voice", "show"], None, None),
        ("the voice file missing", project(presenter=False, knowledge=KNOWLEDGE), ["voice", "show"], None, None),
        ("the voice file not TOML", {**eleven, "brand/voice.toml": "name = \n"}, ["voice", "show"], None, None),
        ("settings at the top level", {**eleven, "brand/voice.toml": 'name = "F"\nvoice_id = "v"\nurl = "u"\n' + ELEVEN_VOICE.split("\n", 1)[1]}, ["voice", "show"], None, None),
        ("check settings directly in [check]", {**eleven, "brand/voice.toml": ELEVEN_VOICE.replace("[check.same]", "[check]\nurl = \"x\"\nmodel = \"m\"\n\n[check.same]")}, ["voice", "show"], None, None),
        ("no section of the provider", {**openai, "brand/voice.toml": 'name = "F"\n'}, ["voice", "show"], None, None),
        ("a placeholder", {**eleven, "brand/voice.toml": ELEVEN_VOICE.replace('voice_id = "voice-123"', 'voice_id = "<the id>"')}, ["voice", "show"], None, None),
        ("a required setting missing", {**eleven, "brand/voice.toml": ELEVEN_VOICE.replace('voice_id = "voice-123"', '')}, ["voice", "show"], None, None),
        ("unknown file names", {**eleven, "brand/voice.toml": ELEVEN_VOICE + '\n[files]\nvoce = "x"\nzeta = "y"\n'}, ["voice", "show"], None, None),
        ("seeds not integers", {**eleven, "brand/voice.toml": ELEVEN_VOICE.replace("seeds = [7, 11]", 'seeds = ["7"]')}, ["voice", "show"], None, None),
        ("words not a bool", {**openai, "brand/voice.toml": OPENAI_VOICE.replace("words = false", 'words = "no"')}, ["voice", "show"], None, None),
        ("an unknown speech provider", {**eleven, "reelforge.toml": BASE_CONFIG + '\n[providers]\nspeech = "openai-compatible"\n', "brand/voice.toml": ELEVEN_VOICE}, ["voice", "show"], None, None),
        ("take with the check", eleven, ["voice", "take", "content/drafts/faro/voices", "Il faro gira.", "7", "11"], key, {"elevenlabs": [said, said], "server": [heard("Il faro gira."), heard("Il faro.")]}),
        ("take with the default seeds", openai, ["voice", "take", "tmp", "Ogni faro ha il suo ritmo."], {"SPEECH_KEY": "sp-not-a-key"}, {"server": [said, said, said]}),
        ("take without the ElevenLabs key", eleven, ["voice", "take", "tmp", "Il faro."], None, None),
        ("take, speech refused", eleven, ["voice", "take", "tmp", "Il faro.", "3"], key, {"elevenlabs": [{"status": 401, "body": "{\"detail\": \"invalid api key\"}"}]}),
        ("take, transcription down", eleven, ["voice", "take", "tmp", "Il faro.", "3"], key, {"elevenlabs": [said], "server": [{"status": 503, "body": "busy"}]}),
        ("lines with the check and the words", lines, ["voice", "lines", "content/drafts/faro/voices/script.json", "content/drafts/faro/voices"], key, {"elevenlabs": [said, said, {"status": 503, "body": "overloaded"}, said], "server": [heard("Il mare."), heard("Il faro gira."), heard("Ogni startup ha il suo ritmo."), words]}),
        ("lines without the check", {**openai, "content/drafts/faro/voices/script.json": script}, ["voice", "lines", "content/drafts/faro/voices/script.json", "content/drafts/faro/voices"], {"SPEECH_KEY": "sp"}, {"server": [said, said]}),
        ("pick a take", picked, ["voice", "pick", "content/drafts/faro/voices", "2", "take.mp3"], key, {"server": [words]}),
        ("phrases", phrased, ["voice", "phrases", "v"], None, None),
        ("phrases with an offset", phrased, ["voice", "phrases", "v", "1.5"], None, None),
    ]
    found = []
    for name, files, argv, env, replies in cases:
        files = {path: (data.replace("<SERVER>", LOCAL.url) if isinstance(data, str) else data) for path, data in files.items()}
        case = command(scratch, name, files, argv, env, replies)
        case["files"] = {path: (data.replace(LOCAL.url, "<SERVER>") if isinstance(data, str) else data) for path, data in case["files"].items()}
        found.append(case)
    return found


# --- the library cases ---------------------------------------------------------------------


def library_cases() -> dict:
    texts = ["", "faro", "Il faro gira.", "è una prova", "Ogni start-up ha il suo [short pause] ritmo.", "日本語のテキスト", "emoji 💡 here", "a" * 40, "x\x00y", "ÿ"]
    rng = random.Random(4)
    vocabulary = ["il", "faro", "gira", "la", "luce", "mare", "notte", "start-up", "e"]
    pairs = [(["il", "faro", "gira"], ["il", "faro", "gira"]), ([], []), (["a"], []), (["il", "mare"], ["il", "faro", "gira"])]
    for size in (5, 30, 250, 400):
        pairs.append(([rng.choice(vocabulary) for _ in range(size)], [rng.choice(vocabulary) for _ in range(size + rng.randint(-3, 3))]))
    spoken_texts = ["[calm] Il faro gira.", "Ogni [short pause]  faro\n ha [x] il suo ritmo.", "senza tag", "[solo]"]
    same = {"start-up": "startup", "È": "e"}
    words_texts = ["Il Faro, gira!", "Èlite à la carte", "start-up e startup", "  ", "n°1 – co-op"]
    choice = random.Random(9)
    scenes = []
    for _ in range(40):
        start = round(choice.uniform(0, 20), 2)
        end = round(start + choice.uniform(0.5, 16), 2)
        cues = sorted({round(choice.uniform(start, end), 2) for _ in range(choice.randint(0, 25))})
        cues = [at for at in cues if start < at < end]
        seed = f"post:{len(scenes)}"
        drawn = random.Random(seed)
        scenes.append({"start": start, "end": end, "cues": cues, "seed": seed, "on_words": pose_track.on_words(start, end, cues, drawn) if cues else None, "evenly": pose_track.evenly(start, end)})
    waves = {
        "16-bit mono": wav_bytes(speech_like(0.2)),
        "8-bit": wav_bytes(speech_like(0.1), width=1),
        "stereo 44.1 kHz": wav_bytes(speech_like(0.1, 44100, 2), 44100),
        "not RIFF": b"RIFX\x00\x00\x00\x00WAVE",
        "not WAVE": b"RIFF\x04\x00\x00\x00AVI ",
        "empty": b"",
        "only RIFF": b"RIFF",
        "no fmt": b"RIFF\x0c\x00\x00\x00WAVEdata\x00\x00\x00\x00",
        "a float format": b"RIFF\x24\x00\x00\x00WAVEfmt \x10\x00\x00\x00\x03\x00\x01\x00\x80\x3e\x00\x00\x00\xfa\x00\x00\x04\x00\x20\x00data\x00\x00\x00\x00",
        "zero channels": b"RIFF\x24\x00\x00\x00WAVEfmt \x10\x00\x00\x00\x01\x00\x00\x00\x80\x3e\x00\x00\x00\x7d\x00\x00\x02\x00\x10\x00data\x00\x00\x00\x00",
        "zero bits": b"RIFF\x24\x00\x00\x00WAVEfmt \x10\x00\x00\x00\x01\x00\x01\x00\x80\x3e\x00\x00\x00\x7d\x00\x00\x02\x00\x00\x00data\x00\x00\x00\x00",
        "an odd chunk before fmt": b"RIFF\x2a\x00\x00\x00WAVEJUNK\x03\x00\x00\x00abc\x00fmt \x10\x00\x00\x00\x01\x00\x01\x00\x80\x3e\x00\x00\x00\x7d\x00\x00\x02\x00\x10\x00data\x02\x00\x00\x00\x01\x02",
        "a short fmt": b"RIFF\x14\x00\x00\x00WAVEfmt \x08\x00\x00\x00\x01\x00\x01\x00\x80\x3e\x00\x00",
        "data before fmt": b"RIFF\x14\x00\x00\x00WAVEdata\x02\x00\x00\x00\x00\x00fmt ",
    }
    decoded = []
    for name, data in waves.items():
        try:
            with wave.open(io.BytesIO(data)) as audio:
                result = {"channels": audio.getnchannels(), "width": audio.getsampwidth(), "rate": audio.getframerate(), "frames": audio.getnframes()}
        except (wave.Error, EOFError) as error:
            result = {"error": str(error)}
        decoded.append({"name": name, "file": stored(data, "w.wav"), "expected": result})
    signals = []
    for name, x in (("speech", speech_like(3.0)[:, 0]), ("loud noise", np.random.default_rng(1).normal(0, 0.8, 16000).clip(-1, 1)), ("one frame", speech_like(0.07)[:, 0])):
        data = x.astype("<f8").tobytes()
        signals.append({"name": name, "samples": stored(data, "x.f64"), "envelope": visemes.envelope(x), "visemes": visemes.visemes(x)})
    return {
        "hash": [{"text": text, "hash": str(hash(text))} for text in texts],
        "ratio": [{"a": a, "b": b, "ratio": voice_script.difflib.SequenceMatcher(None, a, b).ratio()} for a, b in pairs],
        "spoken": [{"text": text, "spoken": speech_providers.spoken(text)} for text in spoken_texts],
        "words": [{"text": text, "same": same, "words": voice_script.words(text, same)} for text in words_texts],
        "scenes": scenes,
        "waves": decoded,
        "signals": signals,
        "across": [{"last": last, "fits": fits, "end": end, "at": pose_track.across(last, fits, end)} for last, fits, end in ((0.0, [], 9.0), (1.0, [7.5], 12.0), (2.33, [], 6.0), (0.0, [], 16.01))],
    }


def main() -> None:
    found = importlib.metadata.version("instagram-reel-forge")
    if found != EXPECTED:
        sys.exit(f"generate.py needs ReelForge {EXPECTED}, found {found}")
    if os.environ.get("PYTHONHASHSEED") != "0":
        os.execve(sys.executable, [sys.executable, *sys.argv], {**os.environ, "PYTHONHASHSEED": "0"})
    shutil.rmtree(FILES, ignore_errors=True)
    version = subprocess.run(["ffmpeg", "-version"], capture_output=True, text=True, check=True).stdout.split("\n")[0]
    global POSE, PATCH, SHEET
    POSE, PATCH, SHEET = png(4, 6), png(2, 1, (250, 200, 180)), webp()
    with tempfile.TemporaryDirectory() as top:
        scratch = Scratch(Path(top).resolve())
        write = {
            "commands.json": presenter_track_cases(scratch) + image_cases(scratch) + voice_cases(scratch),
            "library.json": {"ffmpeg": version, "fakes": FAKES, **library_cases()},
        }
    for name, data in write.items():
        (HERE / name).write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n")


POSE = PATCH = SHEET = b""

if __name__ == "__main__":
    main()
