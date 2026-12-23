import { mkdirSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { listDrafts } from '../../src/store/index.ts'
import { folder, write } from './support.ts'

const DAY = 86_400

/** A post whose copy.json was last written `day` days after the epoch. */
function post(parent: string, name: string, copy: string | object, day = 1): void {
  const file = write(join(parent, name, 'copy.json'), copy)
  utimesSync(file, day * DAY, day * DAY)
}

test('the drafts of a content with states, the last written first', () => {
  const content = folder()
  post(join(content, 'drafts'), 'tides', { title: 'Le maree', name: 'Tides' }, 1)
  post(join(content, 'drafts'), 'moss', { name: 'Il muschio' }, 3)
  post(join(content, 'drafts'), 'stones', { hook: 'no title' }, 2)
  post(join(content, 'approved'), 'done', { title: 'Approved' }, 4)
  expect(listDrafts(content, null)).toEqual({ folder: join(content, 'drafts'), drafts: [
    { id: 'moss', title: 'Il muschio', folder: join(content, 'drafts', 'moss') },
    { id: 'stones', title: 'stones', folder: join(content, 'drafts', 'stones') },
    { id: 'tides', title: 'Le maree', folder: join(content, 'drafts', 'tides') },
  ] })
})

test('without state folders the posts are directly under the content', () => {
  const content = folder()
  post(content, 'tides', { title: 'Le maree' })
  expect(listDrafts(content, null).drafts.map((draft) => draft.folder)).toEqual([join(content, 'tides')])
})

test('a content with other states and no drafts folder has no drafts, and says where they would be', () => {
  const content = folder()
  post(join(content, 'published'), 'done', { title: 'Out' })
  expect(listDrafts(content, null)).toEqual({ folder: join(content, 'drafts'), drafts: [] })
})

test('the state folders have the names the project gives them', () => {
  const project = folder()
  const content = join(project, 'content')
  post(join(content, 'bozze'), 'tides', { title: 'Le maree' })
  post(join(content, 'approved'), 'done', { title: 'Approved' })
  expect(listDrafts(content, project)).toEqual({ folder: join(content, 'drafts'), drafts: [] })
  write(join(project, 'reelforge.toml'), '[states]\r\ndrafts = "bozze" # in Italian\r\n')
  expect(listDrafts(content, project)).toEqual({ folder: join(content, 'bozze'), drafts: [{ id: 'tides', title: 'Le maree', folder: join(content, 'bozze', 'tides') }] })
  write(join(project, 'reelforge.toml'), '[states\n')
  expect(() => listDrafts(content, project)).toThrow(`${join(project, 'reelforge.toml')} cannot be read (`)
})

test('a folder without a copy.json is not a post, and a broken copy.json is listed by its folder', () => {
  const content = folder()
  mkdirSync(join(content, 'drafts', 'images'), { recursive: true })
  write(join(content, 'drafts', 'notes.md'), 'a file')
  post(join(content, 'drafts'), 'broken', '{ "title": ', 3)
  post(join(content, 'drafts'), 'a-list', '[]', 2)
  post(join(content, 'drafts'), 'blank', { title: '  ', name: 7 }, 1)
  expect(listDrafts(content, null).drafts.map((draft) => draft.title)).toEqual(['broken', 'a-list', 'blank'])
})

test('a content folder that does not exist is reported', () => {
  const content = join(folder(), 'nowhere')
  expect(() => listDrafts(content, null)).toThrow(`no content folder at ${content}`)
})
