<script setup lang="ts">
import { computed, ref } from 'vue'
import { CircleX, Send } from 'lucide-vue-next'
import type { CalendarPost } from '../../../shared/calendar'
import { shortDay } from '../../../shared/postStates'
import { api } from '../../shell/profile'
import { loadDraftOptions, saveDraftOptions } from '../calendar/draftOptions'
import { postJson, stringList } from './api'

/**
 * Publish every Ready post of the calendar in one go: each from today on
 * that the queue can take (rendered, at most 10 slides), at the first free
 * slot of its own day. The list and the slots are shown first; nothing is
 * queued before Queue. Each post goes through the same checks as Publish.
 */
/** `problem`: why nothing can be queued now; the button waits for it. */
const props = defineProps<{ posts: CalendarPost[]; today: string; problem?: string }>()
const emit = defineEmits<{ changed: [] }>()

interface Planned {
  post: CalendarPost
  /** The slot, an ISO 8601 moment; undefined when its day has no free slot. */
  at?: string
}

/** The posts that offer Publish on their own day, as the server decided. */
const ready = computed(() =>
  props.posts
    .filter((post) => post.offers?.publish.ok === true && post.offers.publish.onItsDay)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)),
)
const plan = ref<Planned[]>()
const busy = ref(false)
const done = ref('')
const refused = ref<string[]>([])
const queueable = computed(() => plan.value?.filter((entry) => entry.at) ?? [])

const slotLabel = (at: string) => `${shortDay(at.slice(0, 10))}, ${at.slice(11, 16)}`

async function freeSlots(post: CalendarPost): Promise<string[]> {
  try {
    const response = await fetch(api(`/api/schedule/slots?post=${encodeURIComponent(post.id)}&from=${post.date}`))
    return response.ok ? stringList((await response.json()).slots) : []
  } catch {
    return []
  }
}

/** Give each post the first free slot of its day that no post before it in the list took. */
async function preview() {
  busy.value = true
  done.value = ''
  refused.value = []
  const taken = new Set<string>()
  const entries: Planned[] = []
  for (const post of ready.value) {
    const at = (await freeSlots(post)).find((slot) => slot.startsWith(post.date) && !taken.has(slot))
    if (at) taken.add(at)
    entries.push({ post, at })
  }
  plan.value = entries
  busy.value = false
}

async function confirm() {
  busy.value = true
  let queued = 0
  const problems: string[] = []
  for (const { post, at } of queueable.value) {
    const options = loadDraftOptions(post)
    try {
      const { ok, data } = await postJson('/api/schedule', { post: post.id, at, ...(options && { options }) })
      if (ok) {
        queued++
        saveDraftOptions(post, undefined)
      } else {
        problems.push(`${post.name}: ${stringList(data.problems).join(' ') || 'The queue refused it.'}`)
      }
    } catch {
      problems.push(`${post.name}: Could not schedule the post.`)
    }
  }
  refused.value = problems
  done.value = `Queued ${queued} post${queued === 1 ? '' : 's'}.`
  plan.value = undefined
  busy.value = false
  emit('changed')
}
</script>

<template>
  <section v-if="ready.length > 0 || done" class="publish-all-panel" aria-labelledby="publish-all-title">
    <h2 id="publish-all-title"><Send :size="16" aria-hidden="true" />Publish the calendar</h2>
    <p v-if="done" role="status" class="done">{{ done }}</p>
    <ul v-if="refused.length > 0" class="problems" aria-label="Not queued">
      <li v-for="problem in refused" :key="problem"><CircleX :size="14" aria-hidden="true" />{{ problem }}</li>
    </ul>
    <template v-if="plan">
      <p class="hint">Each post goes in the queue at this slot, after the same checks as Publish. Nothing is queued until you confirm.</p>
      <ul class="items" aria-label="Posts to queue">
        <li v-for="entry in plan" :key="entry.post.id" :class="{ skipped: !entry.at }">
          <strong>{{ entry.post.name }}</strong>{{ ' ' }}<span v-if="entry.at" class="slot">{{ slotLabel(entry.at) }}</span>
          <span v-else class="slot none">No free slot on its day: open it to pick one.</span>
        </li>
      </ul>
      <div class="actions">
        <button type="button" class="button primary confirm-all" :disabled="busy || queueable.length === 0" @click="confirm">
          Queue {{ queueable.length }} post{{ queueable.length === 1 ? '' : 's' }}
        </button>
        <button type="button" class="button cancel-all" :disabled="busy" @click="plan = undefined">Cancel</button>
      </div>
    </template>
    <p v-if="problem && !plan" class="blocked">{{ problem }}</p>
    <button v-if="!plan && ready.length > 0" type="button" class="button publish-all" :disabled="busy || Boolean(problem)" @click="preview">
      Publish all ready posts ({{ ready.length }})…
    </button>
  </section>
</template>

<style scoped>
.publish-all-panel {
  display: grid;
  align-items: center;
  gap: 0.6rem;
  overflow-wrap: anywhere;
  margin: 0 0 1rem;
  padding: 0.85rem 1rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-md);
  background: var(--sheet);
  font-size: 0.875rem;
}
h2 {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  margin: 0;
  font-size: 0.8125rem;
  font-weight: 650;
}
.hint, .done { margin: 0; }
.items, .problems { display: grid; gap: 0.35rem; margin: 0; padding: 0; list-style: none; }
.items li { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: baseline; }
.slot { font-variant-numeric: tabular-nums; }
.skipped { opacity: 0.7; }
.none { font-style: italic; }
.problems li { display: flex; gap: 0.35rem; align-items: center; color: var(--alert-ink); }
.actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
.publish-all { justify-self: start; }
@media (min-width: 680px) {
  .publish-all-panel:has(> .publish-all):not(:has(ul, p)) {
    grid-template-columns: minmax(0, 1fr) auto;
  }
}
.blocked { margin: 0; color: var(--alert-ink); }
</style>
