<script setup lang="ts">
import { ref } from 'vue'
import { CircleX, FileCheck } from 'lucide-vue-next'
import type { CalendarPost } from '../../../shared/calendar'
import { postJson, stringList } from './api'

const props = defineProps<{ post: CalendarPost }>()
const emit = defineEmits<{ changed: [] }>()

const changes = ref<string[]>()
const publication = ref('')
const problems = ref<string[]>([])
const busy = ref(false)
const done = ref('')

/** Ask what recording would change: nothing is written yet. */
async function preview() {
  busy.value = true
  problems.value = []
  try {
    const { ok, data } = await postJson('/api/publication/preview', { item: props.post.queueItem })
    problems.value = stringList(data.problems)
    if (!ok) return
    changes.value = stringList(data.changes)
    publication.value = JSON.stringify(data.publication, null, 2)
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
    const { ok, data } = await postJson('/api/publication/record', { item: props.post.queueItem })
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
      <p class="hint">These files change in the content folder:</p>
      <ul class="changes" aria-label="Changes">
        <li v-for="change in changes" :key="change"><code>{{ change }}</code></li>
      </ul>
      <pre class="publication">{{ publication }}</pre>
      <div class="actions">
        <button type="button" class="button confirm-record" :disabled="busy" @click="confirm">Record</button>
        <button type="button" class="button" :disabled="busy" @click="changes = undefined">Cancel</button>
      </div>
    </template>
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
  gap: 0.6rem;
  padding: 0.85rem;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
  font-size: 0.875rem;
}
h3 {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  margin: 0;
  font-size: 0.9375rem;
  font-weight: 700;
}
.hint {
  margin: 0;
  color: var(--color-muted-foreground);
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
  color: var(--color-destructive);
  font-weight: 600;
}
.problems svg {
  flex: none;
  margin-top: 0.1rem;
}
.publication {
  margin: 0;
  padding: 0.5rem;
  border-radius: 4px;
  background: var(--color-muted);
  font-size: 0.8125rem;
  overflow-x: auto;
}
.actions {
  display: flex;
  gap: 0.5rem;
}
.record-button {
  justify-self: start;
}
.record-done {
  margin: 0;
  color: var(--color-primary-strong);
  font-weight: 600;
}
code {
  font-family: inherit;
  font-size: 0.8125rem;
  padding: 0.05rem 0.3rem;
  border-radius: 4px;
  background: var(--color-muted);
}
</style>
