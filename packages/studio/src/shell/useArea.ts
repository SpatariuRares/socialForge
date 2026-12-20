import { onBeforeUnmount, onMounted, ref, watchEffect } from 'vue'
import { areaOfPath, DEFAULT_AREA, isSettingsPath, SETTINGS_PATH, type Area } from '../../shared/areas'

/**
 * The open area, read from the page path: one route per area, Publishing at
 * `/` too, and Settings at `/settings` (a page, not an area: `area` stays the
 * last area opened). `go` and `goSettings` open them without reloading the
 * page; the browser's back and forward buttons move between them.
 */
export function useArea() {
  const area = ref<Area>(areaOfPath(window.location.pathname) ?? DEFAULT_AREA)
  const settings = ref(isSettingsPath(window.location.pathname))

  function go(next: Area) {
    if (next.path !== window.location.pathname) window.history.pushState(null, '', next.path)
    area.value = next
    settings.value = false
  }
  function goSettings() {
    if (!isSettingsPath(window.location.pathname)) window.history.pushState(null, '', SETTINGS_PATH)
    settings.value = true
  }

  const follow = () => {
    settings.value = isSettingsPath(window.location.pathname)
    if (!settings.value) area.value = areaOfPath(window.location.pathname) ?? DEFAULT_AREA
  }
  onMounted(() => window.addEventListener('popstate', follow))
  onBeforeUnmount(() => window.removeEventListener('popstate', follow))
  watchEffect(() => {
    document.title = `${settings.value ? 'Settings' : area.value.label} · Social Forge Studio`
  })

  return { area, settings, go, goSettings }
}
