<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue'
import { CircleAlert, Plus } from 'lucide-vue-next'
import type { IdeaCapture, IdeaDetails, IdeaRefusal } from '../../shared/ideaLake'
import { api } from '../shell/profile'

/**
 * The quick form that captures a new idea: title, section, proposed format,
 * source and hook, sent to `POST /api/ideas`, which creates the note in the
 * section's folder at stage Idea. A refusal (a title already taken, a
 * section unknown) is shown and what was typed is kept.
 */
const props = defineProps<{ sections: string[] }>()
const emit = defineEmits<{ captured: [idea: IdeaDetails]; close: [] }>()

const empty = (): Required<IdeaCapture> => ({ title: '', section: props.sections[0] ?? '', format: '', source: '', hook: '' })
const draft = ref(empty())
const failed = ref<string>()
const saving = ref(false)
const titleInput = ref<HTMLInputElement>()

async function capture() {
  if (saving.value) return
  saving.value = true
  failed.value = undefined
  const sent: IdeaCapture = {
    title: draft.value.title,
    section: draft.value.section,
    ...Object.fromEntries((['format', 'source', 'hook'] as const).filter((key) => draft.value[key].trim() !== '').map((key) => [key, draft.value[key]])),
  }
  try {
    const response = await fetch(api('/api/ideas'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sent) })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) {
      failed.value = (body as IdeaRefusal).error ?? `The idea cannot be saved: status ${response.status}.`
      return
    }
    draft.value = { ...empty(), section: draft.value.section }
    emit('captured', body as IdeaDetails)
    void nextTick(() => titleInput.value?.focus())
  } catch (error) {
    failed.value = `The idea cannot be saved: ${(error as Error).message}.`
  } finally {
    saving.value = false
  }
}

onMounted(() => titleInput.value?.focus())
</script>

<template>
  <form class="idea-capture" aria-labelledby="idea-capture-title" @submit.prevent="capture" @keydown.esc="emit('close')">
    <h2 id="idea-capture-title">New idea</h2>
    <p v-if="failed" role="alert" class="notice alert"><CircleAlert :size="16" aria-hidden="true" />{{ failed }}</p>
    <div class="fields">
      <label class="title">
        <span>Title</span>
        <input ref="titleInput" v-model="draft.title" name="title" required maxlength="200" autocomplete="off" />
      </label>
      <label>
        <span>Section</span>
        <select v-model="draft.section" name="section" required>
          <option v-for="section in sections" :key="section" :value="section">{{ section }}</option>
        </select>
      </label>
      <label>
        <span>Proposed format</span>
        <input v-model="draft.format" name="format" list="idea-capture-formats" autocomplete="off" />
        <datalist id="idea-capture-formats">
          <option value="Reel" />
          <option value="Carosello" />
        </datalist>
      </label>
      <label>
        <span>Source</span>
        <input v-model="draft.source" name="source" autocomplete="off" />
      </label>
      <label class="hook">
        <span>Hook</span>
        <textarea v-model="draft.hook" name="hook" rows="2" />
      </label>
    </div>
    <div class="actions">
      <button type="submit" class="button primary" :disabled="saving"><Plus :size="16" aria-hidden="true" />{{ saving ? 'Saving…' : 'Add idea' }}</button>
      <button type="button" class="button cancel" @click="emit('close')">Cancel</button>
    </div>
  </form>
</template>

<style scoped>
.idea-capture {
  display: grid;
  gap: 0.75rem;
  max-width: 60rem;
  margin: 0 0 1rem;
  padding: 1rem 1.25rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-md);
  background: var(--sheet);
  box-shadow: var(--shadow-sm);
}
h2 {
  margin: 0;
  font-size: 1.05rem;
}
.fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
  gap: 0.75rem;
}
.title,
.hook {
  grid-column: 1 / -1;
}
label {
  display: grid;
  gap: 0.3rem;
  font-size: 0.875rem;
  font-weight: 600;
}
input,
select,
textarea {
  width: 100%;
  padding: 0.5rem 0.6rem;
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  background: var(--sheet);
  color: var(--ink);
  font: inherit;
  font-weight: 400;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.notice {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  margin: 0;
  padding: 0.6rem 0.8rem;
  border: 1.5px solid var(--alert);
  border-radius: var(--radius-sm);
  background: var(--alert-soft);
  color: var(--alert-ink);
  font-size: 0.875rem;
  font-weight: 600;
}
</style>
