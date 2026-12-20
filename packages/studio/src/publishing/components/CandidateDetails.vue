<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue'
import { X } from 'lucide-vue-next'
import type { Candidate } from '../../../shared/calendar'
import { candidateMeta, formatLabels, sameThemeNote } from '../calendar/labels'
import PlanControls from './PlanControls.vue'

defineProps<{ candidate: Candidate }>()
defineEmits<{ close: []; changed: [result?: { id: string; date?: string; readiness: 'draft' | 'approved' }] }>()

const closeButton = ref<HTMLButtonElement>()
onMounted(() => nextTick(() => closeButton.value?.focus()))
</script>

<template>
  <aside class="details" aria-label="Candidate details" @keydown.esc.stop="$emit('close')">
    <header>
      <span class="kind">Candidate · {{ candidateMeta(candidate) }}</span>
      <button ref="closeButton" type="button" class="button icon-only close" aria-label="Close details" @click="$emit('close')">
        <X :size="18" aria-hidden="true" />
      </button>
    </header>
    <h2>{{ candidate.name }}</h2>
    <img v-if="candidate.preview" class="preview" :src="candidate.preview" alt="Preview" loading="lazy" />
    <p v-if="candidate.hook" class="hook">{{ candidate.hook }}</p>
    <p v-for="conflict in candidate.sameTheme" :key="`${conflict.post} ${conflict.theme}`" class="same-theme">{{ sameThemeNote(conflict) }} ({{ conflict.theme }})</p>
    <dl>
      <template v-if="candidate.formats?.length">
        <dt>Formats</dt>
        <dd>{{ candidate.formats.map((format) => formatLabels[format]).join(', ') }}</dd>
      </template>
      <template v-if="candidate.themes?.length">
        <dt>Themes</dt>
        <dd>{{ candidate.themes.join(', ') }}</dd>
      </template>
      <dt>Folder</dt>
      <dd><code>{{ candidate.cf ?? 'none yet' }}</code></dd>
      <template v-if="candidate.blockedBy?.length">
        <dt>Blocked by</dt>
        <dd>{{ candidate.blockedBy.join(', ') }}</dd>
      </template>
      <template v-if="candidate.plan">
        <dt>Batch plan</dt>
        <dd><code>{{ candidate.plan }}</code></dd>
      </template>
    </dl>
    <PlanControls v-if="candidate.editable?.move || candidate.editable?.status" :id="candidate.id" :current="candidate.state === 'approved' ? 'approved' : 'draft'" :editable="candidate.editable" @changed="$emit('changed', $event)" />
  </aside>
</template>

<style scoped>
.details {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  padding: 1.25rem 1.5rem 1.5rem;
  border-top: 4px dashed var(--color-accent);
  background: var(--color-card);
  overflow-y: auto;
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}
.kind {
  color: var(--color-accent-strong);
  font-size: 0.875rem;
  font-weight: 700;
}
.close {
  border-color: transparent;
}
h2 {
  margin: 0;
  font-size: 1.375rem;
  font-weight: 700;
  line-height: 1.2;
  overflow-wrap: anywhere;
}
.preview {
  width: 100%;
  max-height: 22rem;
  object-fit: contain;
  border-radius: var(--radius-sm);
  background: var(--color-muted);
}
.same-theme {
  margin: 0;
  color: var(--color-accent-strong);
  font-size: 0.875rem;
  font-weight: 600;
}
.hook {
  margin: 0;
  font-size: 1rem;
  font-weight: 600;
  line-height: 1.35;
}
dl {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 0.55rem 1rem;
  margin: 0;
  font-size: 0.875rem;
}
dt {
  color: var(--color-muted-foreground);
}
dd {
  margin: 0;
  font-weight: 500;
  overflow-wrap: anywhere;
}
code {
  font-family: inherit;
  font-size: 0.8125rem;
  padding: 0.05rem 0.3rem;
  border-radius: 4px;
  background: var(--color-muted);
}
</style>
