import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { profileId, readProfileFile, settingsOf, validateProfile, writeProfileFile } from '../server/setup/profileFile'
import { DEFAULT_PUBLISH_TIMES, type ProfileInput } from '../shared/setup'

let scratch: string
let page: string

const input = (extra: Partial<ProfileInput> = {}): ProfileInput => ({
  handle: '@spat.i00',
  timeZone: 'Europe/Rome',
  project: page,
  folders: { content: join(page, 'content'), reelDrafts: join(page, 'out/reel/bozze'), carouselScheduled: join(page, 'out/caroselli/programmati') },
  ...extra,
})
const QUEUE = { accountId: 'a'.repeat(32), privateBucket: 'social-forge-queue', publicBucket: 'social-forge-media', publicUrl: 'https://media.example.com' }

beforeEach(async () => {
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'studio-profile-file-')))
  page = join(scratch, 'spAttI')
  for (const folder of ['content', 'out/reel/bozze', 'out/caroselli/programmati']) await mkdir(join(page, folder), { recursive: true })
})
afterEach(async () => {
  await rm(scratch, { recursive: true, force: true })
})

describe('a profile set up in Studio', () => {
  it('keeps the handle without @ and the folders given', async () => {
    const profile = await validateProfile(input())
    expect(profile).toEqual({ ...input(), handle: 'spat.i00', publishTimes: ['12:30', '18:30'], readingSchedule: '2-7-28' })
  })

  it('keeps its publish times, sorted and once each, 12:30 and 18:30 when none is given', async () => {
    expect(DEFAULT_PUBLISH_TIMES).toEqual(['12:30', '18:30'])
    expect((await validateProfile(input())).publishTimes).toEqual(['12:30', '18:30'])
    expect((await validateProfile(input({ publishTimes: ['19:00', ' 08:15', '19:00'] }))).publishTimes).toEqual(['08:15', '19:00'])
    await expect(validateProfile(input({ publishTimes: ['9:00'] }))).rejects.toThrow('Publish times: "9:00" is not a time HH:MM')
    await expect(validateProfile(input({ publishTimes: ['24:00'] }))).rejects.toThrow('Publish times: "24:00" is not a time HH:MM')
    await expect(validateProfile(input({ publishTimes: [] }))).rejects.toThrow('Publish times: give at least one time HH:MM')
  })

  it("refuses R2's S3 API address as the public media address", async () => {
    const api = { ...QUEUE, publicUrl: `https://${'a'.repeat(32)}.r2.cloudflarestorage.com` }
    await expect(validateProfile(input({ queue: api }))).rejects.toThrow("The public media address is R2's S3 API address (r2.cloudflarestorage.com), which needs keys: Instagram cannot download from it. Use the media bucket's public address: its custom domain or its r2.dev address, under Settings, Public access of the bucket in R2.")
    await expect(validateProfile(input({ queue: { ...api, publicUrl: 'https://social-forge-media.' + 'a'.repeat(32) + '.eu.r2.cloudflarestorage.com/' } }))).rejects.toThrow('S3 API address')
    expect((await validateProfile(input({ queue: { ...QUEUE, publicUrl: 'https://pub-0123.r2.dev' } }))).queue?.publicUrl).toBe('https://pub-0123.r2.dev')
  })

  it('refuses what Studio cannot use, naming the field', async () => {
    await expect(validateProfile(input({ handle: 'not a handle' }))).rejects.toThrow('Instagram handle')
    await expect(validateProfile(input({ timeZone: 'Mars/Olympus' }))).rejects.toThrow('time zone')
    await expect(validateProfile(input({ project: join(scratch, 'gone') }))).rejects.toThrow('Project folder not found')
    await expect(validateProfile(input({ folders: { content: join(scratch, 'gone') } }))).rejects.toThrow('Posts folder not found')
    await expect(validateProfile(input({ folders: { content: 'content' } }))).rejects.toThrow('absolute')
    await expect(validateProfile(input({ folders: {} }))).rejects.toThrow('Posts folder')
  })

  it('takes a queue only whole, with an account id and an https address', async () => {
    expect((await validateProfile(input({ queue: QUEUE }))).queue).toEqual(QUEUE)
    await expect(validateProfile(input({ queue: { ...QUEUE, privateBucket: '' } }))).rejects.toThrow('queue bucket')
    await expect(validateProfile(input({ queue: { ...QUEUE, accountId: 'nope' } }))).rejects.toThrow('account ID')
    await expect(validateProfile(input({ queue: { ...QUEUE, publicUrl: 'http://media.example.com' } }))).rejects.toThrow('https')
  })

  it('becomes the Studio settings of a profile, keys never among them', async () => {
    const profile = await validateProfile(input({ queue: QUEUE, folders: { ...input().folders, reelPublished: join(page, 'out/reel/bozze') } }))
    const env = settingsOf(profile)
    expect(env).toEqual({
      STUDIO_INSTAGRAM_ACCOUNT: 'spat.i00',
      STUDIO_TIMEZONE: 'Europe/Rome',
      STUDIO_CONTENT: join(page, 'content'),
      STUDIO_DATED_FOLDERS: `carousel=${join(page, 'out/caroselli/programmati')},reel:published=${join(page, 'out/reel/bozze')}`,
      STUDIO_DRAFT_FOLDERS: `reel=${join(page, 'out/reel/bozze')}`,
      STUDIO_MEDIA_ROOTS: [join(page, 'out/reel/bozze')].join(delimiter),
      STUDIO_R2_ACCOUNT_ID: QUEUE.accountId,
      STUDIO_R2_PRIVATE_BUCKET: QUEUE.privateBucket,
      STUDIO_R2_PUBLIC_BUCKET: QUEUE.publicBucket,
      STUDIO_R2_PUBLIC_URL: QUEUE.publicUrl,
      STUDIO_SCHEDULE_TIMES: '12:30,18:30',
      STUDIO_READING_SCHEDULE: '2-7-28',
    })
  })

  it('is named by an id made from its handle, unique among the others', () => {
    expect(profileId('spat.i00', [])).toBe('spat-i00')
    expect(profileId('Auxio.IT', ['auxio-it'])).toBe('auxio-it-2')
    expect(profileId('_x', [])).toBe('p-x')
  })
})

describe('the profiles file', () => {
  it('is empty before the first profile, and keeps what was written', async () => {
    const file = join(scratch, 'app-data', 'profiles.json')
    expect(await readProfileFile(file)).toEqual([])

    const profile = { id: 'spat-i00', ...(await validateProfile(input())) }
    await writeProfileFile(file, [profile])

    expect(await readProfileFile(file)).toEqual([profile])
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ version: 1, profiles: [profile] })
  })

  it('gives a profile written before publish times existed the default ones', async () => {
    const file = join(scratch, 'profiles.json')
    const { publishTimes: _dropped, ...old } = { id: 'spat-i00', ...(await validateProfile(input())) }
    await writeProfileFile(file, [old])
    const [read] = await readProfileFile(file)
    expect(read.publishTimes).toEqual(['12:30', '18:30'])
    expect(settingsOf(read).STUDIO_SCHEDULE_TIMES).toBe('12:30,18:30')
  })

  it('stops on a file it cannot read, instead of starting with no profile', async () => {
    const file = join(scratch, 'profiles.json')
    await writeProfileFile(file, [])
    await import('node:fs/promises').then(({ writeFile }) => writeFile(file, '{ nope'))
    await expect(readProfileFile(file)).rejects.toThrow(file)
  })
})
