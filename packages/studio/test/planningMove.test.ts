import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { lstat, mkdir, mkdtemp, readFile, readlink, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { moveDelivery } from '../server/publishing/planning/move'
import { needsSymlinks } from './symlinks'

let root = ''
const setup = async () => {
  root = await mkdtemp(join(tmpdir(), 'studio-planning-move-'))
  const sourceRoot = join(root, 'drafts')
  const targetRoot = join(root, 'approved')
  const rendersDir = join(root, 'renders')
  const sourceName = 'orbit'
  const targetName = '2026-12-24-orbit'
  await mkdir(join(sourceRoot, sourceName), { recursive: true })
  await mkdir(targetRoot)
  await mkdir(rendersDir)
  await writeFile(join(sourceRoot, sourceName, 'copy.json'), '{"caption":"keep"}')
  await writeFile(join(sourceRoot, sourceName, 'handoff.json'), JSON.stringify({ folder: join(sourceRoot, sourceName), note: 'keep' }))
  await writeFile(join(sourceRoot, sourceName, 'delivery.json'), JSON.stringify({ path: join(sourceRoot, sourceName) }))
  await symlink(join('..', 'drafts', 'orbit'), join(rendersDir, 'orbit'), 'dir')
  return { sourceRoot, targetRoot, rendersDir, sourceName, targetName }
}

afterEach(async () => { if (root) await rm(root, { recursive: true, force: true }); root = '' })

describe('moveDelivery', () => {
  beforeEach((context) => needsSymlinks(context))

  it('moves an undated delivery, repairs its matching render link and metadata paths, and preserves unrelated text', async () => {
    const input = await setup()
    await moveDelivery({ ...input, contentId: 'orbit' })
    expect(await lstat(join(input.targetRoot, input.targetName))).toMatchObject({ isDirectory: expect.any(Function) })
    await expect(lstat(join(input.sourceRoot, input.sourceName))).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await readlink(join(input.rendersDir, 'orbit'))).toBe(join('..', 'approved', '2026-12-24-orbit'))
    expect(await readFile(join(input.targetRoot, input.targetName, 'handoff.json'), 'utf8')).toContain(JSON.stringify(input.targetRoot).slice(1, -1))
    expect(await readFile(join(input.targetRoot, input.targetName, 'delivery.json'), 'utf8')).toContain(JSON.stringify(input.targetRoot).slice(1, -1))
    expect(await readFile(join(input.targetRoot, input.targetName, 'copy.json'), 'utf8')).toContain('keep')
    expect(JSON.parse(await readFile(join(input.targetRoot, input.targetName, 'handoff.json'), 'utf8'))).toMatchObject({ note: 'keep' })
  })

  it('rebases descendant path fields in arrays while preserving captions and paths outside the source', async () => {
    const input = await setup()
    const source = join(input.sourceRoot, input.sourceName)
    const outside = join(root, 'outside', 'image.jpg')
    await writeFile(join(source, 'handoff.json'), JSON.stringify({
      caption: `Keep mentioning ${source}/caption.txt`,
      caption_file: join(source, 'caption.txt'),
      carousel: { files: [join(source, 'slide-1.jpg'), outside] },
      reel: { file: join(source, 'reel.mp4') },
      preview: join(source, 'preview.jpg'),
      archive: join(source, 'archive.zip'),
    }))
    await moveDelivery({ ...input, contentId: 'orbit' })
    const result = JSON.parse(await readFile(join(input.targetRoot, input.targetName, 'handoff.json'), 'utf8'))
    const target = join(input.targetRoot, input.targetName)
    expect(result.caption_file).toBe(join(target, 'caption.txt'))
    expect(result.carousel.files).toEqual([join(target, 'slide-1.jpg'), outside])
    expect(result.reel.file).toBe(join(target, 'reel.mp4'))
    expect(result.preview).toBe(join(target, 'preview.jpg'))
    expect(result.archive).toBe(join(target, 'archive.zip'))
    expect(result.caption).toBe(`Keep mentioning ${source}/caption.txt`)
  })

  it('moves a delivery whose render link is absolute (a Windows junction) to the delivery', async () => {
    const input = await setup()
    await rm(join(input.rendersDir, 'orbit'))
    await symlink(join(input.sourceRoot, input.sourceName), join(input.rendersDir, 'orbit'), 'dir')
    await moveDelivery({ ...input, contentId: 'orbit' })
    expect(await readlink(join(input.rendersDir, 'orbit'))).toBe(join('..', 'approved', '2026-12-24-orbit'))
  })

  it('refuses an absolute render link that points elsewhere, and leaves the delivery in place', async () => {
    const other = await setup()
    await mkdir(join(root, 'outside'))
    await rm(join(other.rendersDir, 'orbit'))
    await symlink(join(root, 'outside'), join(other.rendersDir, 'orbit'), 'dir')
    await expect(moveDelivery({ ...other, contentId: 'orbit' })).rejects.toThrow('Render link does not match the delivery')
    expect((await lstat(join(other.sourceRoot, other.sourceName))).isDirectory()).toBe(true)
  })

  it('rejects invalid target dates and delivery IDs that do not match contentId', async () => {
    const input = await setup()
    await expect(moveDelivery({ ...input, targetName: '2026-02-30-orbit', contentId: 'orbit' })).rejects.toThrow()
    await expect(moveDelivery({ ...input, targetName: '2026-12-24-other', contentId: 'orbit' })).rejects.toThrow()
  })

  it('rejects symlinked metadata without changing its target', async () => {
    const input = await setup()
    const outside = join(root, 'external.json')
    await writeFile(outside, '{"folder":"unchanged"}')
    await rm(join(input.sourceRoot, input.sourceName, 'delivery.json'))
    await symlink(outside, join(input.sourceRoot, input.sourceName, 'delivery.json'))
    await expect(moveDelivery({ ...input, contentId: 'orbit' })).rejects.toThrow()
    expect(await readFile(outside, 'utf8')).toBe('{"folder":"unchanged"}')
  })

  it('leaves metadata bytes unchanged when it contains no delivery path references', async () => {
    const input = await setup()
    const original = '{ "caption": "This prose mentions drafts/orbit", "files": ["elsewhere.jpg"] }\n'
    await writeFile(join(input.sourceRoot, input.sourceName, 'handoff.json'), original)
    await moveDelivery({ ...input, contentId: 'orbit' })
    expect(await readFile(join(input.targetRoot, input.targetName, 'handoff.json'), 'utf8')).toBe(original)
  })

  it('refuses destination collisions and leaves the source intact', async () => {
    const input = await setup()
    await mkdir(join(input.targetRoot, input.targetName), { recursive: true })
    await expect(moveDelivery({ ...input, contentId: 'orbit' })).rejects.toThrow()
    expect((await lstat(join(input.sourceRoot, input.sourceName))).isDirectory()).toBe(true)
  })

  it('rejects a symlinked source delivery without moving its target', async () => {
    const input = await setup()
    const outside = join(root, 'outside')
    await mkdir(outside)
    await rm(join(input.sourceRoot, input.sourceName), { recursive: true })
    await symlink(outside, join(input.sourceRoot, input.sourceName), 'dir')
    await expect(moveDelivery({ ...input, contentId: 'orbit' })).rejects.toThrow()
    expect((await lstat(outside)).isDirectory()).toBe(true)
  })
})
