import { onBeforeUnmount, onMounted, ref, watchEffect } from 'vue'
import { areaOfPath, DEFAULT_AREA, type Area } from '../../shared/areas'

/**
 * The open area, read from the page path: one route per area, Publishing at
 * `/` too. `go` opens another area without reloading the page; the browser's
 * back and forward buttons move between the areas opened.
 */
export function useArea() {
  const area = ref<Area>(areaOfPath(window.location.pathname) ?? DEFAULT_AREA)

  function go(next: Area) {
    if (next.path !== window.location.pathname) window.history.pushState(null, '', next.path)
    area.value = next
  }

  const follow = () => {
    area.value = areaOfPath(window.location.pathname) ?? DEFAULT_AREA
  }
  onMounted(() => window.addEventListener('popstate', follow))
  onBeforeUnmount(() => window.removeEventListener('popstate', follow))
  watchEffect(() => {
    document.title = `${area.value.label} · Studio`
  })

  return { area, go }
}
