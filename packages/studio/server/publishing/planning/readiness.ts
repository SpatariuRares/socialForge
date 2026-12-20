import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { entry, stateRoot, type EditTarget, type EditorialState, type PlanningConfig } from './targets'

/** Keep the delivery's recorded editorial state in sync with its content folder. */
async function prepareMetadata(target: EditTarget, next: 'approved' | 'drafts') {
  const { delivery } = target
  if (!delivery) return
  const root = delivery.folder.dir
  const folder = join(root, delivery.name)
  if (!(await entry(root))?.isDirectory() || !(await entry(folder))?.isDirectory()) throw new Error('Invalid delivery')
  const file = join(folder, 'delivery.json')
  const info = await entry(file)
  if (!info) return
  if (!info.isFile()) throw new Error('Invalid delivery metadata')
  const data = JSON.parse(await readFile(file, 'utf8'))
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid delivery metadata')
  if (!Object.hasOwn(data, 'state')) return
  if (data.state !== 'drafts' && data.state !== 'approved') throw new Error('Unknown delivery state')
  if (data.state === next) return
  data.state = next
  const temporary = join(folder, '.delivery-' + randomUUID() + '.tmp')
  await writeFile(temporary, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: info.mode & 0o777 })
  return { temporary, file }
}

export async function changeReadiness(config: PlanningConfig, target: EditTarget, readiness: EditorialState) {
  if (readiness === target.state) return
  const next = readiness === 'draft' ? 'drafts' : 'approved'
  const source = join(stateRoot(config.project, next === 'drafts' ? 'approved' : 'drafts'), target.contentId)
  const root = stateRoot(config.project, next)
  if (!(await entry(root))) await mkdir(root)
  const destination = join(root, target.contentId)
  if (!(await entry(root))?.isDirectory() || (await entry(destination))) throw new Error('State conflict')

  const metadata = await prepareMetadata(target, next)
  try {
    await rename(source, destination)
    if (metadata) {
      try {
        await rename(metadata.temporary, metadata.file)
      } catch (error) {
        if (!(await entry(source))) await rename(destination, source)
        throw error
      }
    }
  } catch (error) {
    if (metadata) await unlink(metadata.temporary).catch(() => undefined)
    throw error
  }
}
