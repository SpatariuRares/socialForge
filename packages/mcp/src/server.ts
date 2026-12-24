/**
 * The MCP server of Social Forge. It serves skills (the MCP Skills
 * extension, SEP-2640) and tools. In the spirit of Freehand, the skills
 * describe the environment and its real constraints, not a procedure; the
 * tools are thin doors on the packages' own commands (`tools.ts`), the same
 * ones a model can run in its terminal.
 *
 * A skill served over MCP is never written to disk, so its text names the
 * commands by placeholders that this server fills at startup with the
 * commands of this checkout (`{{reelforge}}` is `node <root>/packages/forge/dist/cli/bin.js`):
 * the `reelforge` on the PATH may be the Python ReelForge, not this engine.
 */
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { McpServer } from '@modelcontextprotocol/server'
import { SkillsExtension, type SkillFiles } from '@modelcontextprotocol/server/ext/skills'
import { nodeSkillFiles } from '@modelcontextprotocol/server/ext/skills/node'
import { registerTools, type ToolContext } from './tools.ts'

/** The skills folder of this package: one folder per skill, each with its SKILL.md. */
export const SKILLS_DIR = fileURLToPath(new URL('../skills', import.meta.url))
/** The root of the Social Forge checkout this server runs from. */
export const ROOT = dirname(dirname(dirname(SKILLS_DIR)))

/** The commands a skill names, by placeholder, for the checkout at `root`. */
export function commands(root: string = ROOT): Record<string, string> {
  const bin = (path: string) => `node ${JSON.stringify(join(root, path))}`
  return {
    root,
    reelforge: bin('packages/forge/dist/cli/bin.js'),
    'forge-render': bin('packages/forge/dist/render/bin.js'),
    'forge-content': bin('packages/forge/dist/content/bin.js'),
    'forge-media': bin('packages/forge/dist/media/bin.js'),
    'forge-media-gen': bin('packages/forge/dist/reel/bin.js'),
    'forge-presenter': bin('packages/forge/dist/reel/presenter/bin.js'),
    'forge-reader-test': bin('packages/forge/dist/carousel/bin.js'),
    'forge-project': bin('packages/forge/dist/project/bin.js'),
    'forge-repository': bin('packages/forge/dist/repository/bin.js'),
    'forge-analytics': bin('packages/analytics/dist/bin.js'),
    studio: `npm --prefix ${JSON.stringify(root)} run studio`,
    prompter: `npm --prefix ${JSON.stringify(join(root, 'packages/prompter'))} start --`,
    'voice-clone': `npm --prefix ${JSON.stringify(join(root, 'packages/voice-clone'))} start --`,
    publisher: `npm --prefix ${JSON.stringify(join(root, 'packages/publisher'))} run`,
    'studio-url': process.env.STUDIO_URL ?? `http://127.0.0.1:${process.env.PORT ?? 4321}`,
  }
}

const PLACEHOLDER = /\{\{([a-z-]+)\}\}/g

/** Fills the placeholders of a markdown file; an unknown one is left as it is, and a test catches it. */
export function fill(text: string, values: Record<string, string>): string {
  return text.replace(PLACEHOLDER, (whole, name: string) => values[name] ?? whole)
}

/** The skill files of `dir`, with the placeholders of every `.md` filled. */
export function filledSkillFiles(dir: string, values: Record<string, string>): SkillFiles {
  const files = nodeSkillFiles(dir)
  return {
    list: (path) => files.list(path),
    async read(path) {
      const bytes = await files.read(path)
      return path.endsWith('.md') ? new TextEncoder().encode(fill(new TextDecoder().decode(bytes), values)) : bytes
    },
  }
}

export const INSTRUCTIONS = [
  'Social Forge makes and publishes Instagram posts (carousels, reels, images) for a page.',
  'Load the skill `social-forge` first: it says where the commands, the project and Studio are.',
  'Every other skill covers one kind of work. The tools run the same commands as the skills name (forge_*, studio_*, analytics_report, publisher_*, prompter_*, voice_clone_*);',
  'a tool marked live takes confirm: true only after the author said yes to that exact action.',
].join(' ')

export async function skillCatalog(dir: string = SKILLS_DIR, values: Record<string, string> = commands()) {
  return SkillsExtension.load(filledSkillFiles(dir, values), { strict: true })
}

export function createServer(
  skills: Awaited<ReturnType<typeof skillCatalog>>,
  version: string,
  tools: Partial<ToolContext> = {},
): McpServer {
  const server = new McpServer({ name: 'social-forge', version }, { instructions: INSTRUCTIONS, extensions: [skills] })
  registerTools(server, { root: ROOT, studioUrl: commands()['studio-url']!, ...tools })
  return server
}
