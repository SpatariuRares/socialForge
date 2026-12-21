<script setup lang="ts">
import { computed, ref } from 'vue'
import { CircleX, Send } from 'lucide-vue-next'
import type { CalendarPost } from '../../../shared/calendar'
import { shortDay } from '../../../shared/postStates'
import { loadDraftOptions, saveDraftOptions } from '../calendar/draftOptions'
import { postJson, stringList } from './api'

/**
 * Publish every Ready post of the calendar in one go: each from today on
 * that the queue can take (rendered, at most 10 slides), at the first free
 * slot of its own day. The scheduler plans the batch and shows it first;
 * nothing is queued before Queue, and then the whole batch is queued in one
 * write or not at all. Each post goes through the same checks as Publish.
 */
/** `problem`: why nothing can be queued now; the button waits for it. */
const props = defineProps<{ posts: CalendarPost[]; today: string; problem?: string }>()
const emit = defineEmits<{ changed: [] }>()

interface Planned {
  post: CalendarPost
  /** The slot the scheduler picked, an ISO 8601 moment; undefined when the post is not queued. */
  at?: string
  /** Why the post is not queued. */
  problems: string[]
}

/** The posts that offer Publish on their own day, as the server decided. */
const ready = computed(() =>
  props.posts
    .filter((post) => post.offers?.publish.ok === true && post.offers.publish.onItsDay)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)),
)
const plan = ref<Planned[]>()
/** The manifest revision the plan was made on: the batch is queued only on that one. */
const revision = ref<string | null>(null)
const busy = ref(false)
const done = ref('')
const refused = ref<string[]>([])
const queueable = computed(() => plan.value?.filter((entry) => entry.at) ?? [])

const slotLabel = (at: string) => `${shortDay(at.slice(0, 10))}, ${at.slice(11, 16)}`

/** Ask the scheduler for the plan: each post at the first free slot of its day that no post before it took. */
async function preview() {
  busy.value = true
  done.value = ''
  refused.value = []
  const posts = ready.value
  try {
    const { ok, data } = await postJson('/api/schedule/batch/preview', { posts: posts.map((post) => post.id) })
    const entries = ok && Array.isArray(data.entries) ? (data.entries as Record<string, unknown>[]) : []
    if (!ok) refused.value = ['Could not plan the batch.']
    else {
      revision.value = typeof data.revision === 'string' ? data.revision : null
      plan.value = posts.map((post) => {
        const entry = entries.find((candidate) => candidate.post === post.id)
        const at = typeof entry?.at === 'string' ? entry.at : undefined
        return { post, at, problems: stringList(entry?.problems) }
      })
    }
  } catch {
    refused.value = ['Could not plan the batch.']
  }
  busy.value = false
}

async function confirm() {
  busy.value = true
  const batch = queueable.value
  try {
    // Each post at the slot the preview showed: the scheduler refuses the batch when its plan changed since.
    const posts = batch.map(({ post, at }) => {
      const options = loadDraftOptions(post)
      return { post: post.id, at, ...(options && { options }) }
    })
    const { ok, data } = await postJson('/api/schedule/batch', { posts, revision: revision.value })
    if (ok) {
      for (const { post } of batch) saveDraftOptions(post, undefined)
      refused.value = []
      done.value = `Queued ${batch.length} post${batch.length === 1 ? '' : 's'}.`
    } else {
      refused.value = stringList(data.problems).length > 0 ? stringList(data.problems) : ['The queue refused the batch.']
      done.value = 'Nothing was queued.'
    }
  } catch {
    refused.value = ['Could not queue the batch.']
    done.value = 'Nothing was queued.'
  }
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
      <p class="hint">Each post goes in the queue at this slot, after the same checks as Publish. Nothing is queued until you confirm, and then all of them or none.</p>
      <ul class="items" aria-label="Posts to queue">
        <li v-for="entry in plan" :key="entry.post.id" :class="{ skipped: !entry.at }">
          <strong>{{ entry.post.name }}</strong>{{ ' ' }}<span v-if="entry.at" class="slot">{{ slotLabel(entry.at) }}</span>
          <span v-else class="slot none">{{ entry.problems.join(' ') || 'No free slot on its day: open the post to pick one.' }}</span>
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
