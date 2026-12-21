import { computed, reactive, ref, type InjectionKey } from 'vue'
import type { CalendarPost, Candidate, DayCandidates } from '../../../shared/calendar'
import { contentId } from '../../../shared/postIdentity'
import { activeProfile } from '../../shell/profile'

type Entry = CalendarPost | Candidate
type Calendar = {
  seriesCatalog?: string[]
  posts: CalendarPost[]
  candidatePool?: Candidate[]
  candidates?: DayCandidates[]
}

// A profile can supply its complete list, even before the first post of a series.
const catalogs = import.meta.glob<string[]>('../../../catalogs/*.json', { eager: true, import: 'default' })
const descriptions = import.meta.glob<Record<string, string>>('../../../catalogs/descriptions/*.json', { eager: true, import: 'default' })

interface SeriesDefinition {
  label: string
  archived: boolean
  description?: string
}

/** A series follows editorial content across formats, date changes and publication. */
function identity(item: Entry) {
  if ('origin' in item) return `content:${item.id}`
  const folder = item.cf || item.alsoIn?.find((entry) => entry.cf)?.cf
  return folder ? `content:${contentId(folder)}` : `post:${item.id}`
}

export const seriesContext: InjectionKey<ReturnType<typeof useEditorialSeries> & {
  color: (item: Entry) => string | undefined
}> = Symbol('editorial series')

export function useEditorialSeries(
  calendar: Calendar,
  profile = activeProfile.id ?? activeProfile.apiBase,
  defaults = descriptions[`../../../catalogs/descriptions/${profile}.json`],
) {
  const key = `studio:editorial-series:${profile}`
  const catalogKey = `studio:series-catalog:${profile}`
  // Keep the source name as the identity. Renaming a series never rewrites post assignments.
  const definitions = ref(new Map<string, SeriesDefinition>())
  function description(name: string) {
    // An explicitly empty description hides the profile default.
    const text = definitions.value.get(name)?.description ?? defaults?.[name]
    return typeof text === 'string' ? text : ''
  }
  const label = (name: string) => definitions.value.get(name)?.label ?? name
  const archived = (name: string) => definitions.value.get(name)?.archived === true
  try {
    const stored = JSON.parse(localStorage.getItem(catalogKey) ?? '{}')
    for (const [name, entry] of Object.entries(stored)) {
      if (entry && typeof entry === 'object' && 'label' in entry && typeof entry.label === 'string' && entry.label.trim()) {
        definitions.value.set(name, {
          label: entry.label,
          archived: 'archived' in entry && entry.archived === true,
          description: 'description' in entry && typeof entry.description === 'string' ? entry.description : undefined,
        })
      }
    }
  } catch {
    // Keep using the built-in catalog if preferences are unavailable.
  }
  const configured = catalogs[`../../../catalogs/${profile}.json`]
  const overrides = reactive(new Map<string, string>())
  const saved = ref(true)
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? '{}')
    for (const [id, name] of Object.entries(stored)) {
      if (typeof name === 'string') overrides.set(id, name)
    }
  } catch {
    // The project remains readable when browser storage is unavailable.
  }

  const names = computed(() => {
    const catalog = calendar.seriesCatalog ?? configured
    const entries = new Set<string>(Array.isArray(catalog) ? catalog.filter((s) => typeof s === 'string' && s.trim()) : [])
    const discovered = new Set<string>()
    for (const post of calendar.posts) if (post.series) discovered.add(post.series)
    const candidates = calendar.candidatePool ?? calendar.candidates?.flatMap((day) => day.candidates) ?? []
    for (const candidate of candidates) if (candidate.series) discovered.add(candidate.series)
    // Assigning a locally created series must not change its position in the palette.
    for (const name of overrides.values()) if (name && !definitions.value.has(name)) discovered.add(name)
    for (const name of [...discovered].sort((a, b) => a.localeCompare(b))) entries.add(name)
    for (const name of definitions.value.keys()) entries.add(name)
    return [...entries]
  })

  const available = computed(() => names.value.filter((name) => !archived(name)))

  function update(name: string, entry: SeriesDefinition): string {
    const next = new Map(definitions.value)
    next.set(name, entry)
    try {
      localStorage.setItem(catalogKey, JSON.stringify(Object.fromEntries(next)))
      definitions.value = next
      return ''
    } catch {
      return 'Couldn’t save the series in this browser. Check your storage settings.'
    }
  }

  function saveSeries(value: string, text: string, original?: string): string {
    const title = value.trim().replace(/\s+/gu, ' ')
    if (!title) return 'Enter a series name.'
    const normalized = (text: string) => text.normalize().toLowerCase()
    if (names.value.some((name) => name !== original && [name, label(name)].some((s) => normalized(s) === normalized(title)))) {
      return 'This name is already in use. Check archived series too.'
    }
    const name = original ?? title
    const details = text.trim()
    return update(name, {
      label: title, archived: false,
      description: details === (defaults?.[name] ?? '') ? undefined : details,
    })
  }

  const toggleArchive = (name: string) => update(name, {
    ...definitions.value.get(name), label: label(name), archived: !archived(name),
  })

  const current = (item: Entry) => overrides.get(identity(item)) ?? item.series ?? ''
  const changed = (item: Entry) => overrides.has(identity(item))

  function choose(item: Entry, name?: string) {
    const id = identity(item)
    // An empty string explicitly removes the series. Reset follows the source again.
    if (name === undefined || name === (item.series ?? '')) overrides.delete(id)
    else overrides.set(id, name)
    try {
      if (overrides.size) localStorage.setItem(key, JSON.stringify(Object.fromEntries(overrides)))
      else localStorage.removeItem(key)
      saved.value = true
    } catch {
      saved.value = false
    }
  }

  return { names, available, label, description, archived, saveSeries, toggleArchive, current, changed, choose, saved }
}
