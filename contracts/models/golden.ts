// The golden cases of golden/, written by ReelForge 0.16.0 (golden/generate.py) and read by the
// tests of packages/forge (test/models). Plain TypeScript, no imports outside this folder.
//
// Paths are stabilized: <ROOT> is the root of the case (a temporary folder, its real path),
// <BLOCKS> the folder of the built-in blocks. The values keep Python's int and float apart (7 and
// 7.0): read the files with a reader that does (packages/forge/src/project pyjson), not JSON.parse.

/** The content of a file of a case: its text, or its bytes when they are not UTF-8. */
export type FileContent = string | { base64: string }

/** Files by path from <ROOT>. */
export type Files = Record<string, FileContent>

/** A JSON value as ReelForge wrote it (json.dumps): objects in their order. */
export type Value = null | boolean | number | string | Value[] | { [key: string]: Value }

/** What a call gave: its value, or the error it stopped with. `type` is Python's class name:
 * SystemExit for a stop (`sys.exit(<message>)`, ModelsError here), else TypeError, KeyError,
 * AttributeError, ValueError, JSONDecodeError, FileNotFoundError, BrandError, … */
export type Outcome = { value: Value } | { error: { type: string; message: string } }

/** golden/compose.json: projects by name, and the posts composed in them. */
export interface ComposeFile {
  cases: ComposeCase[]
  projects: Record<string, Files>
}

/** A post `cf` in content/drafts/ (or content/) of the project `project`, with its own `files`
 * (copy.json, facts.json, images), composed by `content.composed(cf)`; then, when copy.json reads,
 * its model, and from the composed post (or copy.json, if it did not compose) the carousel, the
 * reel, the reel length, the image slide and the first scene of copy.json. */
export interface ComposeCase {
  case: string
  project: string
  files: Files
  cf: string
  expected: {
    composed: Outcome
    model?: Outcome
    carousel?: Outcome
    reel?: Outcome
    reel_seconds?: Outcome
    image_slide?: Outcome
    first_scene?: Outcome
    /** content.first_scene(None): the shortest first scene among the models of the project. */
    shortest_first_scene: Outcome
  }
}

/** golden/blocks.json: the built-in blocks on named projects. */
export interface BlocksFile {
  projects: Record<string, Files>
  /** Each block as its Block says: the fields, the variables, the sounds (Sound by field, Python
   * names), whether it has a check and a length, its formats for HyperFrames. */
  describe: Record<string, Value>[]
  /** Block.part(hyperframes, format, suffix): the template, localized, without the logo when the
   * brand pack has no mark. */
  parts: { project: string; block: string; format: string; suffix: string; expected: string }[]
  /** Block.problems_of(slide, Check("slide 2 (x)", by_source(research), photos, previous, names)). */
  check: { case: string; project: string; block: string; slide: Value; research: Value; photos: Value[]; previous: Value; names: Record<string, string>; expected: Outcome }[]
  /** Block.written(part(html), slide, Fill(format, <ROOT>/stage, post)): the HTML and the files
   * the fill put in stage/assets. */
  fill: { case: string; project: string; block: string; format: string; slide: Value; post: Value; files: Files; expected: Outcome }[]
  /** Block.seconds(slide, post). */
  seconds: { project: string; block: string; slide: Value; post: Value; expected: Outcome }[]
  /** Block.offsets(seconds) of the who block. */
  offsets: { block: string; seconds: number; expected: Record<string, number> }[]
}

/** golden/library.json: a shared function by its Python name, its arguments and what it gave,
 * on the engine's test project (the `fixture` project of blocks.json). */
export interface LibraryCase {
  function: string
  args: Value[]
  expected: Outcome
}

/** golden/loader.json: brand pack models and blocks loaded. Each case is a project (`project`)
 * with its modules in Python (what ReelForge loaded) and their twins in TypeScript or JavaScript
 * (what the tests load); `renamed` maps a Python file in the expected messages to its twin. */
export interface LoaderFile {
  cases: LoaderCase[]
  projects: Record<string, Files>
}

export interface LoaderCase {
  case: string
  project: string
  python: Files
  typescript: Files
  renamed: Record<string, string>
  expected: {
    /** The names of the catalog (blocks.catalog_of), or its error. */
    blocks: Outcome
    /** The names of all_models(): the brand pack's, then the explainer. */
    models: Outcome
  }
}
