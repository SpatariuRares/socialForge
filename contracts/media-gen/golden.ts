// The golden cases of golden/, written by ReelForge (golden/generate.py) and read by the tests of
// packages/forge (test/images, test/reel). Plain TypeScript, no imports outside this folder.

/** A file of a case: its text, or a binary file (an image, audio, a request body) kept once in
 * golden/files/. */
export type FileContent = string | { file: string }

/** A reply a fake server gives, in order: its status, content type and body (`<SERVER>` in a
 * text body stands for the address of the local server). */
export interface Reply {
  status: number
  type?: string
  name?: string
  body: FileContent
}

/** A request a fake server got: which one (the stand-in of ElevenLabs or the local server), the
 * method, the path with its query, the headers the adapters set (lowercase: content-type,
 * authorization, xi-api-key) and the body, its multipart boundary as `<BOUNDARY>`. */
export interface Request {
  to: 'elevenlabs' | 'server'
  method: string
  path: string
  headers: Record<string, string>
  body: FileContent
}

/** One case of golden/commands.json: a project (its files; the fakes of library.json `fakes` go
 * in bin/), the folder the command runs in, its argv and its environment (`<ROOT>` for the
 * project folder), the replies of the fake servers; stdout, stderr, the exit code, every file
 * written or changed, the files removed, the requests. `<SERVER>` is the address of the local
 * server, `<ELEVENLABS>` the stand-in of ElevenLabs, `<VOICE>` the folder of the voice skill
 * (speech-voice.toml and guides/: the package root here). */
export interface CommandCase {
  case: string
  files: Record<string, FileContent>
  cwd: string
  argv: string[]
  env?: Record<string, string>
  replies?: { elevenlabs?: Reply[]; server?: Reply[] }
  expected: {
    stdout: string
    stderr: string
    exit: number
    written: Record<string, FileContent>
    removed?: string[]
    requests: Request[]
  }
}

/** Python's wave on a file: its format, or the str() of its wave.Error / EOFError. */
export interface WaveCase {
  name: string
  file: { file: string }
  expected: { channels: number; width: number; rate: number; frames: number } | { error: string }
}

/** visemes.envelope and visemes.visemes of samples kept as little-endian float64. */
export interface SignalCase {
  name: string
  samples: { file: string }
  envelope: number[]
  visemes: string[]
}

/** pose_track.on_words (null without cues) and pose_track.evenly of one scene, the choices
 * drawn from random.Random(seed). */
export interface SceneCase {
  start: number
  end: number
  cues: number[]
  seed: string
  on_words: number[] | null
  evenly: number[]
}

/** golden/library.json */
export interface LibraryCases {
  /** The first line of `ffmpeg -version` of the run: the audio ffmpeg writes is compared byte
   * for byte only with the same one. */
  ffmpeg: string
  /** bin/codex, bin/agy and bin/magick of every command case. */
  fakes: Record<string, string>
  /** hash(text) with PYTHONHASHSEED=0, as decimal text (it does not fit a double). */
  hash: Array<{ text: string; hash: string }>
  ratio: Array<{ a: string[]; b: string[]; ratio: number }>
  spoken: Array<{ text: string; spoken: string }>
  words: Array<{ text: string; same: Record<string, string>; words: string[] }>
  scenes: SceneCase[]
  waves: WaveCase[]
  signals: SignalCase[]
  across: Array<{ last: number; fits: number[]; end: number; at: number }>
}
