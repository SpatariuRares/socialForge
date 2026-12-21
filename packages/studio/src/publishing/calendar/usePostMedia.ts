import { ref, watch } from 'vue'
import type { CalendarPost } from '../../../shared/calendar'
import { postMediaUrl, type PostMedia } from '../../../shared/postMedia'
import { api } from '../../shell/profile'

/**
 * The whole media of the post the details panel shows, loaded again when
 * another post opens. `failed` when the server could not answer; nothing is
 * loaded for a post without a folder (an off-plan Instagram post).
 */
export function usePostMedia(post: () => Pick<CalendarPost, 'id' | 'cf' | 'alsoIn' | 'kind'>) {
  const media = ref<PostMedia>()
  const failed = ref(false)
  const loading = ref(false)
  let request = 0

  async function load(): Promise<void> {
    const current = post()
    const cfs = [current.cf, ...(current.alsoIn ?? []).map((entry) => entry.cf)].filter((cf) => cf !== '')
    const token = ++request
    media.value = undefined
    failed.value = false
    loading.value = cfs.length > 0
    if (cfs.length === 0) return
    try {
      const response = await fetch(api(postMediaUrl([...new Set(cfs)], current.kind)))
      const data = response.ok ? ((await response.json()) as PostMedia) : undefined
      if (token !== request) return
      if (!data || !Array.isArray(data.formats)) failed.value = true
      else media.value = data
    } catch {
      if (token === request) failed.value = true
    } finally {
      if (token === request) loading.value = false
    }
  }

  watch(() => post().id, load, { immediate: true })
  return { media, failed, loading }
}
