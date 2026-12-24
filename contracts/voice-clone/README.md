# Local voice worker

[Studio](../../packages/studio/server/voice/engine.ts) produces a single job.
[Voice Clone](../../packages/voice-clone/src/worker.ts) consumes it and produces
a WAV. Each package can run its own tests without installing the other.

The host creates a private temporary directory and runs
`node --import tsx src/worker.ts /absolute/job/directory` from the Voice Clone
package. The worker reads one JSON object from standard input. The host chooses
all paths. A nonzero exit means failure. Diagnostics can include local data
and stay out of responses. The host removes the directory on success or error.

| Job | Inputs in the directory | Output on exit 0 |
| --- | --- | --- |
| `{"operation":"prepare","clips":[{"start":0,"end":4,"transcript":"Buongiorno."}],"clean":false}` | Files named `0`, `1`, … in clip order | `result/reference.wav` (16 kHz mono PCM16) and `result/transcript.txt` |
| `{"operation":"speak","text":"Ciao.","transcript":"Buongiorno.","seed":42}` | `reference.wav` | `take.wav` (48 kHz mono PCM16) |

Times are seconds. The selected speech totals 3–30 seconds. Join the trimmed
transcripts in order with one space. An intact exported reference can set
`prepared: true` on its clip to skip repeat filtering and normalization with
`clean: false`. Decoding, duration and silence checks still run.

The [channel service](../../packages/studio/server/voice/service.ts) owns the
association between a project, account and saved reference. Only the host
resolves the selected channel. No channel name, profile directory or fallback
voice enters the worker. A future desktop main process can call this service
with a packaged implementation of `VoiceEngine` and expose the four operations
(read, save, remove, speak) through its own transport. The renderer never needs
a Python interpreter, filesystem paths or model weights.
