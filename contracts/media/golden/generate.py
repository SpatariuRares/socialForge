"""Writes the golden cases of contracts/media from ReelForge, the oracle of the port.

Run it with ReelForge at the commit named in contracts/media/README.md importable, and ffmpeg on
PATH, from the ReelForge checkout:

    uv run python <socialForge>/contracts/media/golden/generate.py

It rewrites golden/motion.json, golden/loudness.json, golden/format.json and the ffmpeg logs in
golden/loudness/logs/. The cases are data: the TypeScript tests read them and never run this.
"""

import base64
import importlib.metadata
import json
import math
import subprocess
import sys
from pathlib import Path

from reelforge import loudness, media_probe, motion

EXPECTED = "0.16.0"
HERE = Path(__file__).resolve().parent
LOGS = HERE / "loudness" / "logs"


def number(value: float) -> float | str:
    """A float as JSON: -inf and inf, which JSON lacks, as strings."""
    return value if math.isfinite(value) else ("-inf" if value < 0 else "inf")


# Motion ---------------------------------------------------------------------------------------

STILL, SMALL, BEAT = 0.0, 0.002, 0.05


def seconds(share: float, length: float) -> list[float]:
    return [share] * round(length * motion.FPS)


def motion_cases() -> list[dict]:
    """The cases of `measure` (from shares of pixels changed) and of `changes` (from grey
    frames), each with the measures, the problems and the report."""
    shares = {
        # The two cases of ReelForge's tests/test_motion.py.
        "slow reel misses every threshold": (
            seconds(BEAT, 0.5) + seconds(STILL, 2.5) + seconds(BEAT, 0.5) + seconds(SMALL, 5)
            + seconds(BEAT, 0.5) + seconds(STILL, 1.8) + seconds(BEAT, 0.5) + seconds(STILL, 2.2)
        ),
        "lively reel passes": (seconds(BEAT, 0.4) + seconds(SMALL, 1.6)) * 6 + seconds(STILL, 1),
        "still in the opening": seconds(BEAT, 0.5) + seconds(STILL, 1.5) + seconds(BEAT, 0.5)
        + (seconds(SMALL, 1) + seconds(BEAT, 0.5)) * 4,
        "closing still of 2 s passes": (seconds(BEAT, 0.5) + seconds(SMALL, 1.5)) * 4
        + seconds(STILL, 2),
        "closing still of 2.5 s fails": (seconds(BEAT, 0.5) + seconds(SMALL, 1.5)) * 4
        + seconds(STILL, 2.5),
        "more than 3 s without a beat": seconds(BEAT, 0.5) + seconds(SMALL, 3.5)
        + seconds(BEAT, 0.5) + seconds(SMALL, 1),
        "no beat at all": seconds(SMALL, 4),
        # A first frame over BEAT counts as a beat only when the last one is not (Python reads
        # changed[-1] for the frame before the first).
        "first frame is a beat, last is not": seconds(BEAT, 0.3) + seconds(SMALL, 2),
        "first and last frames are beats": seconds(BEAT, 0.3) + seconds(SMALL, 2)
        + seconds(BEAT, 0.3),
        # Shares on the thresholds: STILL and BEAT are strict.
        "shares on the thresholds": [motion.STILL] * 12 + [motion.BEAT] * 3 + [0.0101] * 2
        + [0.0] * 15,
        # Python's f"{x:.1f}" rounds an exact tie to even, JavaScript's toFixed away from zero:
        # the still from 11.0 s to 12.25 s lasts 1.25 s, "1.2" in Python.
        "tie in the one-decimal rounding": seconds(BEAT, 0.5) + seconds(SMALL, 10.5)
        + seconds(STILL, 1.3),
        # frozen / duration = 0.125: "12%" in Python, half to even.
        "tie in the percentage": (seconds(BEAT, 0.5) + seconds(SMALL, 1.5)) * 3
        + seconds(STILL, 1) + seconds(BEAT, 0.5) + seconds(SMALL, 0.5),
    }
    durations = {"tie in the one-decimal rounding": 12.25, "tie in the percentage": 8.0}
    cases = []
    for name, changed in shares.items():
        duration = durations.get(name, len(changed) / motion.FPS)
        cases.append({"case": name, "input": {"changed": changed, "duration": duration}})

    size = motion.WIDTH * motion.HEIGHT
    flat = bytes([100]) * size

    def frame(changed_pixels: int, delta: int) -> bytes:
        return bytes([100 + delta]) * changed_pixels + bytes([100]) * (size - changed_pixels)

    grays = {
        "identical frames change nothing": flat * 12,
        "a change of 25 does not count, 26 does": flat + frame(size, 25) + flat + frame(size, 26),
        "a frame cut short is dropped": flat + frame(500, 40) + flat[: size // 2],
        "a beat then still frames": flat + frame(400, 60) + frame(400, 60) * 15,
    }
    for name, gray in grays.items():
        cases.append(
            {
                "case": name,
                "input": {"gray_base64": base64.b64encode(gray).decode(), "duration": 1.6},
            }
        )

    for case in cases:
        given = case["input"]
        expected: dict = {}
        if "gray_base64" in given:
            changed = motion.changes(base64.b64decode(given["gray_base64"]))
            expected["changes"] = changed
        else:
            changed = given["changed"]
        measured = motion.measure(changed, given["duration"])
        expected["motion"] = {
            "duration": measured.duration,
            "stills": [list(still) for still in measured.stills],
            "beats": measured.beats,
            "quiet": measured.quiet,
            "frozen": measured.frozen,
        }
        expected["problems"] = motion.problems(measured)
        expected["report"] = motion.report(measured)
        case["expected"] = expected
    return cases


# Loudness -------------------------------------------------------------------------------------

# The tail of `ffmpeg -af ebur128=peak=true` on a reel rendered by HyperFrames (ReelForge's
# tests/test_loudness.py).
HYPERFRAMES_LOG = """
[Parsed_ebur128_0 @ 0x5f] Summary:

  Integrated loudness:
    I:         -18.3 LUFS
    Threshold: -28.6 LUFS

  Loudness range:
    LRA:         5.1 LU

  True peak:
    Peak:       -4.6 dBFS
"""

# The sources of the real ffmpeg logs: a lavfi audio source and its filter.
SOURCES = {
    "sine-quiet": "sine=frequency=440:sample_rate=48000:duration=3,volume=-24dB",
    "sine-level": "sine=frequency=440:sample_rate=48000:duration=3,volume=-11.9dB",
    "sine-loud": "sine=frequency=440:sample_rate=48000:duration=3,volume=-2dB",
    "silence": "anullsrc=r=48000:cl=stereo,atrim=duration=3",
}


def ffmpeg_log(source: str) -> str:
    done = subprocess.run(
        ["ffmpeg", "-hide_banner", "-nostats", "-f", "lavfi", "-i", source]
        + ["-af", "ebur128=peak=true", "-f", "null", "-"],
        capture_output=True,
        text=True,
        check=True,
    )
    # The lines before the summary hold the address of the filter and change on every run.
    return done.stderr[done.stderr.index("[Parsed_ebur128_0") :]


def loudness_cases() -> list[dict]:
    LOGS.mkdir(parents=True, exist_ok=True)
    logs = {"hyperframes-reel": HYPERFRAMES_LOG}
    logs |= {name: ffmpeg_log(source) for name, source in SOURCES.items()}
    logs["no-summary"] = "[aist#0:0/pcm_s16le @ 0x1] Decoding error\n"
    cases = []
    for name, log in logs.items():
        (LOGS / f"{name}.txt").write_text(log)
        cases.append({"case": f"log {name}", "input": {"log": f"logs/{name}.txt"}})
    measured = {
        # gain() keeps 0 under MIN_GAIN and rounds the rest to one decimal, half to even.
        "gain under the minimum": (-15.29, -3.0),
        "gain exactly on the minimum": (-15.3, -3.0),
        # missing = 1.25, an exact tie: 1.2 in Python, 1.3 with toFixed.
        "gain tie rounds to even": (-16.25, -3.0),
        "gain tie rounds up to even": (-15.75, -3.0),
        "louder than the level": (-12.0, -0.5),
        "peak on the maximum": (-15.0, -1.0),
        "peak over the maximum": (-15.0, -0.9),
        "silent peak": (-70.0, float("-inf")),
    }
    for name, (integrated, peak) in measured.items():
        cases.append(
            {"case": name, "input": {"measured": {"integrated": integrated, "peak": number(peak)}}}
        )

    for case in cases:
        given = case["input"]
        if "log" in given:
            try:
                found = loudness.parse((HERE / "loudness" / given["log"]).read_text())
            except ValueError as error:
                case["expected"] = {"error": str(error)}
                continue
        else:
            peak = given["measured"]["peak"]
            found = loudness.Loudness(
                given["measured"]["integrated"], float(peak) if isinstance(peak, str) else peak
            )
        case["expected"] = {
            "loudness": {"integrated": number(found.integrated), "peak": number(found.peak)},
            "gain": loudness.gain(found),
            "problems": {
                "music": loudness.problems(found, music=True),
                "no_music": loudness.problems(found, music=False),
            },
            "report": loudness.report(found),
        }
    return cases


# Number formatting ----------------------------------------------------------------------------

VALUES = [
    0.0, -0.0, 0.05, 0.15, 0.25, 0.35, 1.25, 2.5, 2.675, -1.25, -0.04, 12.25, 0.125, 0.375,
    1e-05, 0.0001, 123.456, 1e16, 1e15, 9999999999999998.0, -18.3, -15.0, 1.0, 0.1 + 0.2,
    float("inf"), float("-inf"), 3.0, 1.5, 100.0, 1234567.0, 0.000123,
]


def format_cases() -> dict:
    """How Python writes the numbers the media reports use: repr, .1f, .3f, .0%, :g, round."""
    return {
        "repr": [[number(v), repr(v)] for v in VALUES],
        "fixed1": [[number(v), f"{v:.1f}"] for v in VALUES],
        "fixed3": [[number(v), f"{v:.3f}"] for v in VALUES],
        "percent0": [[number(v), f"{v:.0%}"] for v in VALUES if math.isfinite(v)],
        "general": [[number(v), f"{v:g}"] for v in VALUES],
        "round1": [[v, round(v, 1)] for v in VALUES if math.isfinite(v)],
        "sum": [
            [values, sum(values)]
            for values in ([0.1] * 10, [1e16, 1.0, -1e16], [0.1, 0.2, 0.3], [1.25, 0.7, 2.2, 0.3])
        ],
        "loop_seconds": [
            [length, media_probe.loop_seconds(length)]
            for length in (0.0, -1.0, 0.5, 1.0, 1.7, 2.0, 3.0, 5.9, 6.0, 7.5, 20.0)
        ],
    }


def main() -> None:
    found = importlib.metadata.version("instagram-reel-forge")
    if found != EXPECTED:
        sys.exit(f"generate.py needs ReelForge {EXPECTED}, found {found}")
    version = subprocess.run(["ffmpeg", "-version"], capture_output=True, text=True, check=True)
    write = {
        "motion.json": motion_cases(),
        "loudness.json": loudness_cases(),
        "format.json": format_cases(),
    }
    for name, data in write.items():
        (HERE / name).write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    (LOGS / "FFMPEG_VERSION").write_text(version.stdout.splitlines()[0] + "\n")


if __name__ == "__main__":
    main()
