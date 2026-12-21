import { computed, reactive, ref, type Ref } from 'vue'
import { activeProfile } from '../../shell/profile'

export const seriesKey = (name: string) => `series:${name}`

export const presets = [
  { name: 'Blue', color: '#2862ce' }, { name: 'Green', color: '#07814c' },
  { name: 'Rose', color: '#d52e62' }, { name: 'Amber', color: '#db8b00' },
  { name: 'Purple', color: '#8640cd' }, { name: 'Cyan', color: '#008da9' },
  { name: 'Slate', color: '#5e697c' }, { name: 'Orange', color: '#dd5817' },
  { name: 'Olive', color: '#869611' }, { name: 'Brown', color: '#895338' },
]

/** Reserve existing choices first. Use every preset once before repeating any. */
function allocate(names: string[], choices: Map<string, string>) {
  const result = new Map<string, string>()
  for (let i = 0; i < names.length; i += presets.length) {
    const group = names.slice(i, i + presets.length)
    const free = new Set(presets.map(({ color }) => color))
    for (const name of group) {
      const color = choices.get(seriesKey(name))
      if (color && free.delete(color)) result.set(name, color)
    }
    const remaining = [...free]
    for (const name of group) if (!result.has(name)) result.set(name, remaining.shift()!)
  }
  return result
}

/** Publishing remounts the calendar when the profile changes. */
export function useCardColors(series: Ref<string[]>, profile = activeProfile.id ?? activeProfile.apiBase) {
  const key = `studio:card-colors:${profile}`
  const colors = reactive(new Map<string, string>())
  const saved = ref(true)

  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? '{}')
    for (const [name, color] of Object.entries(stored)) {
      if (typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)) colors.set(name, color)
    }
  } catch {
    // Missing storage or unreadable preferences leave Studio's defaults in place.
  }

  const assigned = computed(() => allocate(series.value, colors))

  function setColor(key: string, color?: string) {
    if (color && key.startsWith('series:')) {
      const name = key.slice('series:'.length)
      const current = assigned.value
      const previous = current.get(name)
      if (!previous || !presets.some((preset) => preset.color === color)) return
      const start = Math.floor(series.value.indexOf(name) / presets.length) * presets.length
      // Keep other series stable even when choosing an unused preset.
      for (const item of series.value.slice(start, start + presets.length)) {
        const existing = current.get(item)!
        colors.set(seriesKey(item), existing === color ? previous : existing)
      }
    }
    if (color) colors.set(key, color)
    else colors.delete(key)
    save()
  }

  function resetSeries() {
    for (const key of colors.keys()) if (key.startsWith('series:')) colors.delete(key)
    save()
  }

  function save() {
    try {
      if (colors.size) localStorage.setItem(key, JSON.stringify(Object.fromEntries(colors)))
      else localStorage.removeItem(key)
      saved.value = true
    } catch {
      saved.value = false
    }
  }

  return { colors, assigned, saved, setColor, resetSeries }
}
