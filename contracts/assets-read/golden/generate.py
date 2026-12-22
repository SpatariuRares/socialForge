"""Writes the golden cases of contracts/assets-read from ReelForge, the oracle of the port.

Run it from a ReelForge checkout at the commit named in contracts/assets-read/README.md:

    uv run python <socialForge>/contracts/assets-read/golden/generate.py

Each case is a small project written into a temporary folder (the post `faro` among the drafts,
a brand pack with a presenter) and one call of a reader, run in a fresh Python process from that
folder: `voiceover.found`, `voiceover.word_starts`, `presenter_track.read`, `presenter.pose` or
`presenter.wardrobe`. A case keeps what the reader returned, or the one line it stopped with
(sys.exit) or the type and text of the exception it raised. The temporary root becomes `<ROOT>`.
`mtimes` sets the modification times of files, in seconds, after they are written. The cases are
data: the TypeScript tests read them and never run this.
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

DRIVER = r"""
import json, sys
from pathlib import Path
from reelforge import brand, paths, presenter, presenter_track, voiceover

call = json.loads(sys.argv[1])
fn, args = call["fn"], call["args"]


def number(x):
    return {"int": x} if isinstance(x, int) else x


try:
    if fn == "found":
        got = voiceover.found("faro", paths.project().content, args["scenes"])
        result = None if got is None else {"wav": str(got.wav), "seconds": got.seconds, "starts": list(got.starts), "ends": list(got.scene_ends())}
    elif fn == "word_starts":
        result = list(voiceover.word_starts(Path(args["timings"])))
    elif fn == "read":
        got = presenter_track.read("faro", Path(args["folder"]))
        result = None if got is None else {
            "mouthRate": number(got.mouth_rate), "lead": got.lead, "visemes": list(got.visemes),
            "bobRate": number(got.bob_rate), "bob": list(got.bob), "blinkDuration": got.blink_duration,
            "blinks": list(got.blinks), "poses": [list(change) for change in got.poses],
        }
    elif fn == "pose":
        result = presenter.pose(brand.current().presenter, args["role"])
    elif fn == "wardrobe":
        got = presenter.wardrobe(brand.current().presenter, args["outfit"], tuple(args["poses"]))
        result = {"folder": str(got.folder), "poses": list(got.poses)}
    print(json.dumps({"result": result}))
except SystemExit as stop:
    print(json.dumps({"stop": str(stop.code)}))
except Exception as error:
    print(json.dumps({"raised": type(error).__name__, "text": str(error)}))
"""

POSES = ["presenta", "ciao", "spiega", "indica", "festeggia"]
PIXEL = bytes.fromhex("89504e470d0a1a0a0000000d4948445200000004000000060806000000")
EXPLAINER = {"format": "explainer", "name": "Il faro", "hook": "Perché il faro gira?", "slides": [{"tag": "Luce", "title": "Si vede", "text": "Un fascio.", "pose": "spiega"}]}


def wav(seconds: float, rate: int = 8000) -> bytes:
    frames = round(seconds * rate)
    head = b"RIFF" + (36 + frames * 2).to_bytes(4, "little") + b"WAVEfmt " + (16).to_bytes(4, "little")
    head += (1).to_bytes(2, "little") + (1).to_bytes(2, "little") + rate.to_bytes(4, "little") + (rate * 2).to_bytes(4, "little")
    head += (2).to_bytes(2, "little") + (16).to_bytes(2, "little") + b"data" + (frames * 2).to_bytes(4, "little")
    return head + bytes(frames * 2)


def timings(starts: list, words: list | None = None) -> str:
    return json.dumps([{"n": i + 1, "start": s, **({"words": [{"word": "w", "start": w} for w in words[i]]} if words else {})} for i, s in enumerate(starts)])


def project(knowledge: str = "", roles: str = 'greet = "ciao"\ncelebrate = "festeggia"\n') -> dict:
    config = '[folders]\ncontent = "content"\nrenders = "out"\nexamples = "examples"\nbrand = "brand"\n\n[states]\ndrafts = "drafts"\napproved = "approved"\npublished = "published"\n\n[page]\ntype = "educational"\nlanguage = "it"\n'
    pack = '[identity]\nname = "Base"\n\n[style]\ntokens = "brand/tokens.css"\n\n[style.fonts.display]\nfamily = "D"\nfile = "brand/d.woff2"\nweight = "700"\n\n[style.fonts.body]\nfamily = "B"\nfile = "brand/b.woff2"\nweight = "400"\n'
    pack += knowledge
    pack += f'\n[presenter]\nfolder = "brand/presenter"\nbase_outfit = "base"\nposes = {json.dumps(POSES)}\nexpressions = [["sorpresa", "sorride", "perplessa", "decisa", "ride", "boh"]]\n\n[presenter.roles]\n{roles}'
    files = {"reelforge.toml": config, "brand/brand.toml": pack, "content/drafts/faro/copy.json": json.dumps(EXPLAINER)}
    for pose in POSES:
        files[f"brand/presenter/base/{pose}.png"] = PIXEL
    return files


VOICES = "content/drafts/faro/voices"
TRACK = {"version": 1, "mouth": {"rate": 15, "lead": 0.03, "visemes": ["rest", "closed", "open", "wide"]}, "bob": {"rate": 15, "envelope": [0.0, 0.5, 1]}, "poses": [[1.004, "indica"]], "blink": {"duration": 0.11, "times": [1.9, 5.32]}}


def voiced(starts=(0, 1.0, 3.0), seconds=4.0, **extra) -> dict:
    return {**project(), f"{VOICES}/voice.wav": wav(seconds), f"{VOICES}/timings.json": timings(list(starts)), **extra}


def tracked(track, **extra) -> dict:
    return voiced(**{f"{VOICES}/presenter-track.json": track if isinstance(track, str) else json.dumps(track)}, **extra)


LATER = {f"{VOICES}/voice.wav": 1000, f"{VOICES}/timings.json": 1000, f"{VOICES}/presenter-track.json": 2000}
FOLDER = {"folder": f"<ROOT>/{VOICES}"}

CASES = [
    ("no voiceover", project(), "found", {"scenes": 3}, {}),
    ("a voiceover", voiced(), "found", {"scenes": 3}, {}),
    ("fewer blocks than scenes", voiced(starts=(0, 2.5)), "found", {"scenes": 4}, {}),
    ("voice.wav without timings.json", {**project(), f"{VOICES}/voice.wav": wav(1.0)}, "found", {"scenes": 3}, {}),
    ("timings.json without voice.wav", {**project(), f"{VOICES}/timings.json": timings([0])}, "found", {"scenes": 3}, {}),
    ("more blocks than scenes", voiced(), "found", {"scenes": 2}, {}),
    ("not a WAV", voiced(**{f"{VOICES}/voice.wav": b"hello, this is no wave file"}), "found", {"scenes": 3}, {}),
    ("timings not JSON", voiced(**{f"{VOICES}/timings.json": "[{"}), "found", {"scenes": 3}, {}),
    ("timings not a list", voiced(**{f"{VOICES}/timings.json": '{"start": 0}'}), "found", {"scenes": 3}, {}),
    ("no block", voiced(**{f"{VOICES}/timings.json": "[]"}), "found", {"scenes": 3}, {}),
    ("a block without a start", voiced(**{f"{VOICES}/timings.json": '[{"start": 0}, {"start": true}]'}), "found", {"scenes": 3}, {}),
    ("blocks out of order", voiced(starts=(0, 2.0, 1.5)), "found", {"scenes": 3}, {}),
    ("the same start on the grid", voiced(starts=(0, 1.001, 1.004)), "found", {"scenes": 3}, {}),
    ("a block at the end", voiced(starts=(0, 3.999)), "found", {"scenes": 3}, {}),
    ("renamed by the voice settings", {**project(knowledge='\n[knowledge]\nspeech_voice = "brand/voice.toml"\n'), "brand/voice.toml": '[files]\nvoice = "voce"\ntimings = "tempi.json"\n', f"{VOICES}/voce.wav": wav(2.0), f"{VOICES}/tempi.json": timings([0, 1])}, "found", {"scenes": 3}, {}),
    ("voice settings not TOML", {**voiced(), **project(knowledge='\n[knowledge]\nspeech_voice = "brand/voice.toml"\n'), "brand/voice.toml": "[files"}, "found", {"scenes": 3}, {}),
    ("word starts", voiced(**{f"{VOICES}/timings.json": timings([0, 1.0], [[0.2, 0.6], [1.5, 1.1]])}), "word_starts", {"timings": f"<ROOT>/{VOICES}/timings.json"}, {}),
    ("a word without a start", voiced(**{f"{VOICES}/timings.json": '[{"start": 0, "words": [{"word": "a"}]}]'}), "word_starts", {"timings": f"<ROOT>/{VOICES}/timings.json"}, {}),
    ("no presenter track", voiced(), "read", FOLDER, {}),
    ("a presenter track", tracked(TRACK), "read", FOLDER, LATER),
    ("a track without blinks and poses", tracked({k: v for k, v in TRACK.items() if k not in ("blink", "poses")}), "read", FOLDER, LATER),
    ("a track older than voice.wav", tracked(TRACK), "read", FOLDER, {**LATER, f"{VOICES}/presenter-track.json": 500}),
    ("a track of another version", tracked({**TRACK, "version": 2}), "read", FOLDER, LATER),
    ("a track without mouth", tracked({k: v for k, v in TRACK.items() if k != "mouth"}), "read", FOLDER, LATER),
    ("a track not JSON", tracked("{"), "read", FOLDER, LATER),
    ("an unknown viseme", tracked({**TRACK, "mouth": {**TRACK["mouth"], "visemes": ["rest", "shout"]}}), "read", FOLDER, LATER),
    ("a zero rate", tracked({**TRACK, "bob": {"rate": 0, "envelope": []}}), "read", FOLDER, LATER),
    ("pose changes out of order", tracked({**TRACK, "poses": [[2, "indica"], [1, "spiega"]]}), "read", FOLDER, LATER),
    ("a bad blink", tracked({**TRACK, "blink": {"duration": 0, "times": []}}), "read", FOLDER, LATER),
    ("the pose of a role", project(), "pose", {"role": "greet"}, {}),
    ("a role without a pose", project(), "pose", {"role": "point"}, {}),
    ("a wardrobe", project(), "wardrobe", {"outfit": "base", "poses": ["ciao", "spiega"]}, {}),
    ("poses missing from the outfit", project(), "wardrobe", {"outfit": "base", "poses": ["ciao", "salta", "vola"]}, {}),
    ("an outfit that is not there", project(), "wardrobe", {"outfit": "mare", "poses": ["ciao"]}, {}),
]


def encoded(data) -> dict | str:
    return data if isinstance(data, str) else {"base64": base64.b64encode(data).decode()}


def run(name: str, files: dict, fn: str, args: dict, mtimes: dict, top: Path) -> dict:
    root = top / name.replace(" ", "-")
    for path, data in files.items():
        target = root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data if isinstance(data, bytes) else data.encode())
    for path, seconds in mtimes.items():
        os.utime(root / path, (seconds, seconds))
    call = json.dumps({"fn": fn, "args": json.loads(json.dumps(args).replace("<ROOT>", str(root)))})
    done = subprocess.run([sys.executable, "-c", DRIVER, call], cwd=root, capture_output=True, text=True, check=True)
    expected = json.loads(done.stdout.replace(str(root), "<ROOT>"))
    return {"case": name, "files": {path: encoded(data) for path, data in files.items()}, "mtimes": mtimes, "fn": fn, "args": args, "expected": expected}


def main() -> None:
    found = importlib.metadata.version("instagram-reel-forge")
    if found != EXPECTED:
        sys.exit(f"generate.py needs ReelForge {EXPECTED}, found {found}")
    with tempfile.TemporaryDirectory() as top:
        cases = [run(*case, Path(top).resolve()) for case in CASES]
    (HERE / "cases.json").write_text(json.dumps(cases, ensure_ascii=False, indent=1) + "\n")


if __name__ == "__main__":
    main()
