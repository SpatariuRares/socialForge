/**
 * Every command of ReelForge 0.16.0's command line (cli.py) and the package of this repository
 * that runs it, or why it is not ported. test/commands.test.ts reads the commands, the aliases and
 * every `case` of cli.run from contracts/reelforge/golden/cases.json and fails on anything this
 * file does not name.
 */

/** The packages the shim dispatches to. */
export type Target = 'project' | 'media' | 'presenter' | 'media-gen' | 'reader-test' | 'content' | 'compose' | 'render'

/** Each command and where it goes; `via` is the main that runs it when it is not the package's
 * own (render's main plugs the Renderer into content and compose). */
export const COMMANDS: Readonly<Record<string, { target: Target; via?: Target; bin: string }>> = {
  init: { target: 'project', bin: 'forge-project init' },
  info: { target: 'project', bin: 'forge-project info' },
  provider: { target: 'project', bin: 'forge-project provider' },
  motion: { target: 'media', bin: 'forge-media motion' },
  loudness: { target: 'media', bin: 'forge-media loudness' },
  outfit: { target: 'presenter', bin: 'forge-presenter outfit' },
  expressions: { target: 'presenter', bin: 'forge-presenter expressions' },
  mouths: { target: 'presenter', bin: 'forge-presenter mouths' },
  eyelids: { target: 'presenter', bin: 'forge-presenter eyelids' },
  'import-mascot': { target: 'presenter', bin: 'forge-presenter import-mascot' },
  image: { target: 'media-gen', bin: 'forge-media-gen image' },
  illustration: { target: 'media-gen', bin: 'forge-media-gen illustration' },
  'presenter-track': { target: 'media-gen', bin: 'forge-media-gen presenter-track' },
  montage: { target: 'render', bin: 'forge-render montage' },
  variants: { target: 'reader-test', bin: 'forge-reader-test variants' },
  check: { target: 'content', bin: 'forge-content check' },
  facts: { target: 'content', bin: 'forge-content facts' },
  handoff: { target: 'content', bin: 'forge-content handoff' },
  deliver: { target: 'content', via: 'render', bin: 'forge-render deliver' },
  approve: { target: 'content', bin: 'forge-content approve' },
  'mark-published': { target: 'content', bin: 'forge-content mark-published' },
  'hook-check': { target: 'content', bin: 'forge-content hook-check' },
  sync: { target: 'compose', via: 'render', bin: 'forge-render sync' },
  reference: { target: 'compose', via: 'render', bin: 'forge-render reference' },
  three: { target: 'compose', via: 'render', bin: 'forge-render three' },
  fill: { target: 'render', bin: 'forge-render fill' },
  render: { target: 'render', bin: 'forge-render render' },
}

/** The commands of cli.py v0.16.0 not ported, each with the reason. */
export const NOT_PORTED: Readonly<Record<string, string>> = {
  record:
    'the local record of a post published by hand (publication.json and the move to the published) is Studio\'s: Studio is the one writer of publication.json in this repository (contracts/content, "The publication record")',
}

/** The names of the first release, as cli.ALIASES maps them. */
export const ALIASES: Readonly<Record<string, string>> = {
  riferimento: 'reference',
  livello: 'loudness',
  illustrazione: 'illustration',
  immagine: 'image',
  espressioni: 'expressions',
}

/** The other Italian names cli.py takes, and where: the kinds of `image` (images.KINDS), the
 * pieces of `render` (render.PARTS) and the engine option `--esempio`. They are passed as given
 * to the package, which knows them. */
export const OTHER_ALIASES: Readonly<Record<string, string>> = {
  'image fogli': 'image sheets (media-gen)',
  'image meme': 'image memes (media-gen)',
  'image illustrazioni': 'image illustrations (media-gen)',
  'render <name> carosello': 'render <name> carousel (render)',
  'render <name> immagine': 'render <name> image (render)',
  'render <name> didascalia': 'render <name> caption (render)',
  '--esempio': '--example (every package)',
}

/** A line of the not-ported command: one line on stderr, exit 1. */
export const notPorted = (command: string): string => `reelforge ${command}: not in this engine: ${NOT_PORTED[command]}`

/** The modules of ReelForge 0.16.0 outside cli.py that a project imports, not ported. */
export const NOT_PORTED_MODULES: Readonly<Record<string, string>> = {
  'reelforge.cli_extension':
    "checked, options, ready and run for a project's own command wrapper in Python; no brand pack uses it, only auxio's Python pipeline (social/build.py) does. A TypeScript wrapper calls this package's `main` (and `matched` to know an engine command line); a TypeScript cli_extension waits on the decision about auxio's pipeline",
}
