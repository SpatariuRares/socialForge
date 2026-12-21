<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { X } from 'lucide-vue-next'
import { FORMATS, type Candidate, type Format } from '../../../shared/calendar'
import CandidateBadge from './CandidateBadge.vue'
import SeriesTag from './SeriesTag.vue'
import { candidateMeta, formatLabels } from '../calendar/labels'

const props = defineProps<{ candidates: Candidate[]; planning?: boolean }>()
const emit = defineEmits<{ close: []; select: [candidate: Candidate]; dragstart: [id: string]; dragend: [] }>()

const format = ref<Format | ''>('')
const shown = computed(() =>
  format.value === '' ? props.candidates : props.candidates.filter((candidate) => candidate.formats?.includes(format.value as Format)),
)

function startDrag(event: DragEvent, candidate: Candidate) {
  if (!props.planning || !candidate.offers?.move.ok || !event.dataTransfer) return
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
    <p v-if="planning && candidates.some((candidate) => candidate.offers?.move.ok)" class="drag-hint">Drag a candidate onto a day to plan it.</p>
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
        :draggable="planning && candidate.offers?.move.ok === true"
        @dragstart="startDrag($event, candidate)" @dragend="emit('dragend')"
      >
        <button type="button" @click="$emit('select', candidate)">
          <img v-if="candidate.preview" draggable="false" class="thumb" :src="candidate.preview" alt="" loading="lazy" />
          <span class="text">
            <CandidateBadge :candidate="candidate" />
            <span class="name">{{ candidate.name }}</span>
            <SeriesTag :series="candidate.series" />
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
.drag-hint {
  margin: -0.25rem 0 0;
  color: var(--ink-soft);
  font-size: 0.8125rem;
}
.pool {
  display: flex;
  flex-direction: column;
  gap: .875rem;
  padding: 1.125rem;
  border-top: 0;
  background: var(--sheet);
  overflow-y: auto;
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
h2 {
  margin: 0;
  font-size: 1.35rem;
  font-weight: 700;
  font-stretch: var(--stretch-display);
  line-height: 1.2;
  text-wrap: balance;
  text-transform: none;
}
.close {
  border-color: var(--rule);
  border-radius: var(--radius-sm);
}
.filter {
  display: grid;
  align-items: center;
  gap: .75rem;
  font-size: .875rem;
  color: var(--ink-soft);
  grid-template-columns: auto minmax(0, 1fr);
  justify-content: space-between;
  font-weight: 600;
}
ol {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: .5rem;
}
li button {
  display: flex;
  gap: .75rem;
  width: 100%;
  padding: .65rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-md);
  background: var(--sheet);
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  align-items: flex-start;
  min-height: 4.25rem;
  transition: border-color var(--duration) var(--ease), background-color var(--duration) var(--ease), transform var(--duration) var(--ease);
}
li button:hover {
  border-style: solid;
  border-color: var(--brand);
  background: var(--paper);
}
.thumb {
  flex: none;
  width: 3.25rem;
  height: 4rem;
  object-fit: cover;
  border-radius: var(--radius-sm);
  background: var(--sheet-sunk);
}
.text {
  display: grid;
  gap: 0.15rem;
  min-width: 0;
}
.name {
  font-size: .9375rem;
  font-weight: 650;
  overflow-wrap: anywhere;
  line-height: 1.35;
}
.hook {
  font-size: 0.8125rem;
  overflow-wrap: anywhere;
  color: var(--ink-soft);
  line-height: 1.4;
}
.themes {
  color: var(--ink);
  font-size: 0.75rem;
  overflow-wrap: anywhere;
}
.meta {
  margin: 0;
  color: var(--ink-soft);
  font-size: 0.75rem;
}
@media (pointer: coarse) {
  .drag-hint {
    display: none;
  }
}

.filter select {
  min-width: 0;
  min-height: 2.5rem;
  padding: .4rem .7rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-sm);
  background: var(--sheet);
  color: var(--ink);
  font: inherit;
}

li button:focus-visible {
  outline: 3px solid color-mix(in srgb, var(--brand) 35%, transparent);
  outline-offset: 2px;
}
</style>
