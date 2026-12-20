import { onBeforeUnmount, ref } from 'vue'

/** Whether a CSS media query matches, kept in sync; false where `matchMedia` is missing. */
export function useMediaQuery(query: string) {
  const list = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query) : undefined
  const matches = ref(list?.matches ?? false)
  const update = () => {
    matches.value = list?.matches ?? false
  }
  list?.addEventListener('change', update)
  onBeforeUnmount(() => list?.removeEventListener('change', update))
  return matches
}
