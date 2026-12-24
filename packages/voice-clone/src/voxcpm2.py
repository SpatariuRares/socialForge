"""The only process that loads the model. Read a single request on stdin."""

import json
import os
from pathlib import Path
import sys
import wave

from huggingface_hub import snapshot_download
from huggingface_hub.errors import LocalEntryNotFoundError


MODEL = "mlx-community/VoxCPM2-bf16"
REVISION = "a7fb80d9056983135a54ca3f71fcc5a637ccddf5"
FILES = (
    "config.json", "model-00001.safetensors", "model-00002.safetensors",
    "model.safetensors.index.json", "special_tokens_map.json",
    "tokenizer.json", "tokenizer_config.json",
)


def weights(download):
    path = Path(snapshot_download(
        MODEL, revision=REVISION, allow_patterns=list(FILES), token=False,
        local_files_only=not download,
    ))
    if not all((path / name).is_file() for name in FILES):
        raise RuntimeError("Incomplete VoxCPM2 cache. Run voice-clone setup first.")
    return path


def speak(request, path):
    import mlx.core as mx
    from mlx_audio.tts.utils import load
    import numpy as np

    model = load(str(path))
    reference = request["reference"]
    # Combined mode conditions both speaker identity and delivery on the same take.
    prompt = {}
    if request.get("prompt"):
        prompt = {"prompt_audio": reference, "prompt_text": request["prompt"] + " "}
    mx.random.seed(request["seed"])
    limit = 300
    result = next(model.generate(
        text=request["text"], ref_audio=reference, **prompt,
        inference_timesteps=10, cfg_value=2.0, max_tokens=limit,
    ))
    audio = np.asarray(result.audio, dtype=np.float32).reshape(-1)
    if not audio.size or not np.isfinite(audio).all() or np.max(np.abs(audio)) < 0.001:
        raise RuntimeError("VoxCPM2 returned silent or invalid audio.")
    if audio.size >= limit * model.patch_size * model.audio_vae.decode_chunk_size:
        raise RuntimeError("Generation hit the duration limit. Split the text into shorter takes.")

    audio = audio * (0.89 / np.max(np.abs(audio)))
    fade = min(round(result.sample_rate * 0.005), audio.size // 2)
    if fade:
        ramp = np.linspace(0, 1, fade)
        audio[:fade] *= ramp
        audio[-fade:] *= ramp[::-1]
    with open(request["output"], "xb") as file, wave.open(file, "wb") as wav:
        wav.setparams((1, 2, result.sample_rate, 0, "NONE", "NONE"))
        wav.writeframes(np.rint(audio * 32767).astype("<i2").tobytes())


if __name__ == "__main__":
    os.umask(0o077)
    data = json.load(sys.stdin)
    try:
        if data["command"] == "setup":
            weights(download=True)
        else:
            speak(data, weights(download=False))
    except LocalEntryNotFoundError:
        sys.exit("VoxCPM2 weights missing or incomplete. Run npm run voice-clone -- setup.")
    except Exception as exc:
        sys.exit(f"VoxCPM2: {exc}")
