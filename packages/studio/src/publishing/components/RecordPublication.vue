<script setup lang="ts">
import { computed, ref } from 'vue'
import { CircleX, FileCheck } from 'lucide-vue-next'
import type { CalendarPost } from '../../../shared/calendar'
import { nowIn } from '../../../shared/timeZone'
import { activeProfile } from '../../shell/profile'
import { formatDay } from '../calendar/labels'
import { postJson, stringList } from './api'

const props = defineProps<{
  post: CalendarPost
  /** Marked as published by hand: the owner pastes the Instagram permalink. */
  manual?: boolean
}>()
const emit = defineEmits<{ changed: [] }>()

const changes = ref<string[]>()
const publication = ref('')
const problems = ref<string[]>([])
const busy = ref(false)
const done = ref('')
const pasted = ref('')
/** When the post went out, in the profile's time zone: now unless the owner changes it. */
const wentOut = ref(nowIn(activeProfile.timeZone))
/** The record the preview shows, and whether Instagram confirmed the link is a post of the account. */
const record = ref<{ url?: string; date?: string; account?: string }>({})
const verified = ref<boolean>()
/**
 * The day of the record, with the time it went out when known: the one the
 * owner set when marked by hand, else the post's own (publication.json keeps the day only).
 */
const summaryDay = computed(() => {
  const date = record.value.date
  if (!date) return ''
  const time = props.manual ? (wentOut.value.startsWith(date) ? wentOut.value.slice(11, 16) : undefined) : props.post.date === date ? props.post.time : undefined
  return time ? `${formatDay(date)}, ${time}` : formatDay(date)
})

/** A queue item is recorded by its item; any other post by its id, with the pasted permalink when marked by hand. */
const route = (step: 'preview' | 'record') =>
  props.post.queueItem
    ? { path: `/api/publication/${step}`, body: { item: props.post.queueItem } }
    : { path: `/api/publication/post/${step}`, body: { post: props.post.id, ...(props.manual && { permalink: pasted.value.trim(), at: wentOut.value }) } }

/** Ask what recording would change: nothing is written yet. */
async function preview() {
  busy.value = true
  problems.value = []
  try {
    const { path, body } = route('preview')
    const { ok, data } = await postJson(path, body)
    problems.value = stringList(data.problems)
    if (!ok) return
    changes.value = stringList(data.changes)
    publication.value = JSON.stringify(data.publication, null, 2)
    record.value = (data.publication ?? {}) as typeof record.value
    verified.value = typeof data.verified === 'boolean' ? data.verified : undefined
    if (changes.value.length === 0) done.value = 'Already recorded: nothing to change.'
  } catch {
    problems.value = ['Could not preview the record.']
  } finally {
    busy.value = false
  }
}

async function confirm() {
  busy.value = true
  try {
    const { path, body } = route('record')
    const { ok, data } = await postJson(path, body)
    problems.value = stringList(data.problems)
    if (ok) {
      done.value = 'Recorded: publication.json written.'
      changes.value = undefined
      emit('changed')
    }
  } catch {
    problems.value = ['Could not record the publication.']
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="record" aria-labelledby="record-title">
    <h3 id="record-title"><FileCheck :size="15" aria-hidden="true" />Record in the project</h3>
    <p v-if="done" class="record-done">{{ done }}</p>
    <template v-else-if="changes">
      <p class="record-summary">
        Published on {{ summaryDay }} on @{{ record.account }} · <a :href="record.url" target="_blank" rel="noopener noreferrer">link</a>
      </p>
      <p v-if="verified === false" class="hint unverified">Studio could not check on Instagram that this link is a post of @{{ record.account }}.</p>
      <p class="hint">These folders change:</p>
      <ul class="changes" aria-label="Changes">
        <li v-for="change in changes" :key="change"><code>{{ change }}</code></li>
      </ul>
      <details class="record-json">
        <summary>Details</summary>
        <pre class="publication">{{ publication }}</pre>
      </details>
      <div class="actions">
        <button type="button" class="button primary confirm-record" :disabled="busy" @click="confirm">Record</button>
        <button type="button" class="button" :disabled="busy" @click="changes = undefined">Cancel</button>
      </div>
    </template>
    <form v-else-if="manual" class="mark" @submit.prevent="preview">
      <p class="hint">Published by hand? Paste its Instagram link: Studio records it like any publication.</p>
      <label for="mark-permalink">Instagram permalink</label>
      <input
        id="mark-permalink"
        v-model="pasted"
        type="url"
        class="permalink-input"
        placeholder="https://www.instagram.com/p/…"
        autocomplete="off"
        required
      />
      <label for="mark-went-out">Published on</label>
      <input id="mark-went-out" v-model="wentOut" type="datetime-local" class="went-out" required />
      <button type="submit" class="button record-button mark-published" :disabled="busy || pasted.trim() === ''">Mark as published…</button>
    </form>
    <template v-else>
      <p class="hint">Write publication.json in the post folder and move the post to published, as <code>reelforge record</code> does.</p>
      <button type="button" class="button record-button record" :disabled="busy" @click="preview">Record publication…</button>
    </template>
    <ul v-if="problems.length > 0" class="problems" aria-label="Record problems">
      <li v-for="problem in problems" :key="problem"><CircleX :size="14" aria-hidden="true" />{{ problem }}</li>
    </ul>
  </section>
</template>

<style scoped>
.record {
  display: grid;
  gap: .75rem;
  padding: 1rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-md);
  font-size: 0.875rem;
  border-color: var(--rule);
  background: var(--sheet);
}
h3 {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  margin: 0;
  font-size: 0.9375rem;
  font-weight: 650;
}
.hint {
  margin: 0;
  color: var(--ink-soft);
}
.changes,
.problems {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.35rem;
}
.problems li {
  display: flex;
  align-items: flex-start;
  gap: 0.4rem;
  color: var(--alert);
  font-weight: 600;
}
.problems svg {
  flex: none;
  margin-top: 0.1rem;
}
.publication {
  margin: 0;
  padding: 0.5rem;
  border-radius: 2px;
  background: var(--sheet-sunk);
  font-size: 0.8125rem;
  overflow-x: auto;
}
.actions {
  display: flex;
  gap: .5rem;
}
.record-button {
  justify-self: start;
}
.mark {
  display: grid;
  gap: 0.4rem;
}
.mark label {
  font-weight: 600;
}
.record-summary {
  margin: 0;
  font-weight: 600;
}
.record-json summary {
  cursor: pointer;
  color: var(--ink-soft);
}
.permalink-input,
.went-out {
  font: inherit;
  padding: 0.4rem 0.5rem;
  border: 1px solid var(--rule);
  border-radius: 2px;
  background: var(--sheet);
  color: var(--ink);
}
.record-done {
  margin: 0;
  color: var(--ink);
  font-weight: 600;
}
code {
  font-family: inherit;
  font-size: 0.8125rem;
  padding: 0.05rem 0.3rem;
  border-radius: 2px;
  background: var(--sheet-sunk);
}

.actions .button {
  min-height: 2.5rem;
  border-radius: var(--radius-sm);
}

.permalink-input, .went-out {
  min-height: 2.625rem;
  border-color: var(--rule);
  border-radius: var(--radius-sm);
}
</style>
