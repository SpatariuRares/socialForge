// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { useEditorialSeries } from '../src/publishing/calendar/editorialSeries'

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

it('preserves legacy names and archived records, isolates profiles and rejects collisions without writes', () => {
  const key = 'studio:series-catalog:north'
  const legacy = { Original: { label: 'Renamed', archived: false }, Old: { label: 'Retired', archived: true } }
  localStorage.setItem(key, JSON.stringify(legacy))
  const before = localStorage.getItem(key)
  const series = useEditorialSeries({ posts: [] }, 'north')
  expect(series.label('Original')).toBe('Renamed')
  expect(series.archived('Old')).toBe(true)
  expect(series.description('Original')).toBe('')
  expect(localStorage.getItem(key)).toBe(before)
  expect(series.saveSeries('Retired', 'bad', 'Original')).toBe('This name is already in use. Check archived series too.')
  expect(localStorage.getItem(key)).toBe(before)
  expect(series.saveSeries('Renamed', 'First line\nSecond line', 'Original')).toBe('')
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual({ Original: { label: 'Renamed', archived: false, description: 'First line\nSecond line' }, Old: legacy.Old })
  expect(useEditorialSeries({ posts: [] }, 'south').description('Original')).toBe('')
  expect(series.toggleArchive('Original')).toBe('')
  expect(series.available.value).not.toContain('Original')
  expect(useEditorialSeries({ posts: [] }, 'north').description('Original')).toBe('First line\nSecond line')
})

it('clearing bundled descriptions persists after reload, rename, archive and restore', () => {
  const defaults = { 'Under the hood': 'Explain how it works.' }
  const series = useEditorialSeries({ posts: [] }, 'science', defaults)
  expect(series.description('Under the hood')).toBe('Explain how it works.')
  expect(series.saveSeries('Mechanics', '', 'Under the hood')).toBe('')
  expect(series.toggleArchive('Under the hood')).toBe('')
  const reloaded = useEditorialSeries({ posts: [] }, 'science', defaults)
  expect(reloaded.label('Under the hood')).toBe('Mechanics')
  expect(reloaded.description('Under the hood')).toBe('')
  expect(reloaded.archived('Under the hood')).toBe(true)
  expect(reloaded.toggleArchive('Under the hood')).toBe('')
  expect(useEditorialSeries({ posts: [] }, 'science', defaults).description('Under the hood')).toBe('')
})

it('storage failure keeps original persisted data and visible description', () => {
  const series = useEditorialSeries({ posts: [] }, 'north')
  expect(series.saveSeries('Weekly', 'Original')).toBe('')
  const before = localStorage.getItem('studio:series-catalog:north')
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
  expect(series.saveSeries('Weekly', 'Replacement', 'Weekly')).toBe('Couldn’t save the series in this browser. Check your storage settings.')
  expect(series.description('Weekly')).toBe('Original')
  expect(localStorage.getItem('studio:series-catalog:north')).toBe(before)
})
