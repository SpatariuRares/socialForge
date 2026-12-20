<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { X } from 'lucide-vue-next'
import { FORMATS, type Candidate, type Format } from '../../../shared/calendar'
import CandidateBadge from './CandidateBadge.vue'
import { candidateMeta, formatLabels } from '../calendar/labels'

const props = defineProps<{ candidates: Candidate[]; planning?: boolean }>()
const emit = defineEmits<{ close: []; select: [candidate: Candidate]; dragstart: [id: string]; dragend: [] }>()

const format = ref<Format | ''>('')
const shown = computed(() =>
  format.value === '' ? props.candidates : props.candidates.filter((candidate) => candidate.formats?.includes(format.value as Format)),
)

function startDrag(event: DragEvent, candidate: Candidate) {
  if (!props.planning || !candidate.editable?.move || !event.dataTransfer) return
  event.dataTransfer.setData('application/x-studio-candidate', candidate.id)
  event.dataTransfer.effectAllowed = 'move'
  emit('dragstart', candidate.id)
}

const closeButton = ref<HTMLButtonElement>()
onMounted(() => nextTick(() => closeButton.value?.focus()))
</script>

<template>
  <aside class="pool" aria-label="All candidates" @keydown.esc.stop="$emit('close')">
    <header>
      <h2>Candidates ({{ shown.length }})</h2>
      <button ref="closeButton" type="button" class="button icon-only close" aria-label="Close candidates" @click="$emit('close')">
        <X :size="18" aria-hidden="true" />
      </button>
    </header>
    <label class="filter">
      Format
      <select v-model="format">
        <option value="">All</option>
        <option v-for="option in FORMATS" :key="option" :value="option">{{ formatLabels[option] }}</option>
      </select>
    </label>
    <ol>
      <li
        v-for="candidate in shown" :key="candidate.id"
        :draggable="planning && candidate.editable?.move === true"
        @dragstart="startDrag($event, candidate)" @dragend="emit('dragend')"
      >
        <button type="button" @click="$emit('select', candidate)">
          <img v-if="candidate.preview" draggable="false" class="thumb" :src="candidate.preview" alt="" loading="lazy" />
          <span class="text">
            <CandidateBadge :candidate="candidate" />
            <span class="name">{{ candidate.name }}</span>
            <span v-if="candidate.hook" class="hook">{{ candidate.hook }}</span>
            <span class="meta">{{ candidateMeta(candidate) }}</span>
            <span v-if="candidate.themes?.length" class="themes">{{ candidate.themes.join(', ') }}</span>
          </span>
        </button>
      </li>
    </ol>
    <p v-if="shown.length === 0" class="meta">No candidate in this format.</p>
  </aside>
</template>

<style scoped>
li[draggable="true"] button { cursor: grab; }
li[draggable="true"] button:active { cursor: grabbing; }
.pool {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: 1.25rem 1.25rem 1.5rem;
  border-top: 4px dashed var(--color-accent);
  background: var(--color-card);
  overflow-y: auto;
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
h2 {
  margin: 0;
  font-size: 1.125rem;
  font-weight: 700;
}
.close {
  border-color: transparent;
}
.filter {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.8125rem;
  color: var(--color-muted-foreground);
}
ol {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.4rem;
}
li button {
  display: flex;
  gap: 0.6rem;
  width: 100%;
  padding: 0.45rem 0.55rem;
  border: 1px dashed color-mix(in srgb, var(--color-accent) 45%, white);
  border-radius: var(--radius-sm);
  background: var(--color-card);
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
li button:hover {
  border-style: solid;
}
.thumb {
  flex: none;
  width: 3rem;
  height: 3.75rem;
  object-fit: cover;
  border-radius: 4px;
  background: var(--color-muted);
}
.text {
  display: grid;
  gap: 0.15rem;
  min-width: 0;
}
.name {
  font-size: 0.875rem;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.hook {
  font-size: 0.8125rem;
  overflow-wrap: anywhere;
}
.themes {
  color: var(--color-primary-strong);
  font-size: 0.75rem;
  overflow-wrap: anywhere;
}
.meta {
  margin: 0;
  color: var(--color-muted-foreground);
  font-size: 0.75rem;
}
</style>
