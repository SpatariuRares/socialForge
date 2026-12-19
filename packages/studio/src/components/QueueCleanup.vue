<script setup lang="ts">
import { ref } from 'vue'
import { CircleX, Trash2, TriangleAlert } from 'lucide-vue-next'
import { postJson, stringList } from './api'

interface CleanupEntry {
  id: string
  name: string
  keys: string[]
  warnings: string[]
}

const emit = defineEmits<{ changed: [] }>()

const items = ref<CleanupEntry[]>()
const problems = ref<string[]>([])
const busy = ref(false)
const done = ref('')

function entries(value: unknown): CleanupEntry[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((entry) => {
    const { id, name, keys, warnings } = (entry ?? {}) as Record<string, unknown>
    return typeof id === 'string' ? [{ id, name: typeof name === 'string' ? name : id, keys: stringList(keys), warnings: stringList(warnings) }] : []
  })
}

/** Ask what cleanup would remove: nothing is removed yet. */
async function preview() {
  busy.value = true
  problems.value = []
  done.value = ''
  try {
    const { ok, data } = await postJson('/api/cleanup/preview', {})
    if (!ok) {
      problems.value = ['Could not read the queue.']
      return
    }
    items.value = entries(data.items)
    if (items.value.length === 0) {
      done.value = 'No published item to clean up.'
      items.value = undefined
    }
  } catch {
    problems.value = ['Could not read the queue.']
  } finally {
    busy.value = false
  }
}

async function confirm() {
  if (!items.value) return
  busy.value = true
  try {
    const { ok, data } = await postJson('/api/cleanup', { items: items.value.map((item) => item.id) })
    problems.value = stringList(data.problems)
    if (ok) {
      const count = entries(data.items).length
      done.value = `Cleaned up ${count} item${count === 1 ? '' : 's'}.`
      items.value = undefined
      emit('changed')
    }
  } catch {
    problems.value = ['Could not clean up the queue.']
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="cleanup-panel" aria-labelledby="cleanup-title">
    <h2 id="cleanup-title"><Trash2 :size="16" aria-hidden="true" />Published items in the queue</h2>
    <p v-if="done" role="status" class="done">{{ done }}</p>
    <template v-if="items">
      <p class="hint">Cleanup removes these items from the manifest and their files from the store. Their outcomes stay in published.json.</p>
      <ul class="items" aria-label="Items to clean up">
        <li v-for="item in items" :key="item.id">
          <strong>{{ item.name }}</strong> <code>{{ item.id }}</code>
          <ul class="keys">
            <li v-for="key in item.keys" :key="key"><code>{{ key }}</code></li>
          </ul>
          <p v-for="warning in item.warnings" :key="warning" class="warning"><TriangleAlert :size="14" aria-hidden="true" />{{ warning }}</p>
        </li>
      </ul>
      <div class="actions">
        <button type="button" class="button confirm-cleanup" :disabled="busy" @click="confirm">Clean up {{ items.length }}</button>
        <button type="button" class="button" :disabled="busy" @click="items = undefined">Cancel</button>
      </div>
    </template>
    <button v-else type="button" class="button cleanup" :disabled="busy" @click="preview">Clean up the queue…</button>
    <ul v-if="problems.length > 0" class="problems" aria-label="Cleanup problems">
      <li v-for="problem in problems" :key="problem"><CircleX :size="14" aria-hidden="true" />{{ problem }}</li>
    </ul>
  </section>
</template>

<style scoped>
.cleanup-panel {
  display: grid;
  gap: 0.6rem;
  margin-bottom: 1rem;
  padding: 0.85rem 1rem;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
  background: var(--color-card);
  font-size: 0.875rem;
}
h2 {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  margin: 0;
  font-size: 0.9375rem;
}
.hint {
  margin: 0;
  color: var(--color-muted-foreground);
}
.items,
.keys,
.problems {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.35rem;
}
.keys {
  padding-left: 1rem;
}
.warning {
  display: flex;
  gap: 0.4rem;
  margin: 0.25rem 0 0;
  color: var(--color-accent-strong);
}
.problems li {
  display: flex;
  gap: 0.4rem;
  color: var(--color-destructive);
  font-weight: 600;
}
.actions {
  display: flex;
  gap: 0.5rem;
}
.cleanup {
  justify-self: start;
}
.done {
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
