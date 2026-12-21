<script setup lang="ts">
import { ChevronRight, GripVertical } from 'lucide-vue-next'
import type { Candidate } from '../../../shared/calendar'
import CandidateBadge from './CandidateBadge.vue'
import SeriesTag from './SeriesTag.vue'
import { candidateMeta, sameThemeNote } from '../calendar/labels'

const props = defineProps<{
  /** The shortlist of this day. */
  candidates: Candidate[]
  /** How many candidates there are in all; "Show all" opens them. */
  total?: number
  /** Whether a candidate can be dragged onto a day (local plan edits are on). */
  planning?: boolean
}>()
const emit = defineEmits<{
  select: [candidate: Candidate, element: HTMLElement]
  showAll: [element: HTMLElement]
  dragstart: [id: string]
  dragend: []
}>()

const draggable = (candidate: Candidate) => Boolean(props.planning) && candidate.offers?.move.ok === true

function startDrag(event: DragEvent, candidate: Candidate) {
  if (!draggable(candidate) || !event.dataTransfer) return
  event.dataTransfer.setData('application/x-studio-candidate', candidate.id)
  event.dataTransfer.effectAllowed = 'move'
  emit('dragstart', candidate.id)
}
</script>

<template>
  <details v-if="candidates.length > 0" class="candidates">
    <summary><ChevronRight class="chevron" :size="12" :stroke-width="2.5" aria-hidden="true" />Candidates</summary>
    <p v-if="candidates.some(draggable)" class="drag-hint">Drag one onto a day to plan it</p>
    <ul>
      <li
        v-for="candidate in candidates" :key="candidate.id"
        :draggable="draggable(candidate) ? 'true' : 'false'"
        @dragstart="startDrag($event, candidate)" @dragend="emit('dragend')"
      >
        <button type="button" :title="candidate.hook" @click="$emit('select', candidate, $event.currentTarget as HTMLElement)">
          <GripVertical v-if="draggable(candidate)" class="grip" :size="12" aria-hidden="true" />
          <CandidateBadge :candidate="candidate" />
          <span class="name">{{ candidate.name }}</span>
          <SeriesTag :series="candidate.series" />
          <span class="meta">{{ candidateMeta(candidate) }}</span>
          <span v-if="candidate.themes?.length" class="themes">{{ candidate.themes.join(', ') }}</span>
          <span v-for="conflict in candidate.sameTheme" :key="`${conflict.post} ${conflict.theme}`" class="same-theme">{{ sameThemeNote(conflict) }}</span>
        </button>
      </li>
    </ul>
    <button v-if="total" type="button" class="show-all" @click="$emit('showAll', $event.currentTarget as HTMLElement)">
      Show all ({{ total }})
    </button>
  </details>
  <span v-else class="no-candidates">No undated draft</span>
</template>

<style scoped>
.candidates {
  font-size: 0.75rem;
  overflow-wrap: anywhere;
}
summary {
  display: inline-flex;
  align-items: center;
  gap: 0.15rem;
  padding: 0.25rem 0.15rem;
  min-height: 1.75rem;
  max-width: 100%;
  overflow-wrap: anywhere;
  border-radius: var(--radius-sm);
  list-style: none;
  color: var(--brand-strong);
  font-weight: 600;
  transition: background-color var(--duration) var(--ease);
}
summary::-webkit-details-marker {
  display: none;
}
summary:hover {
  background: var(--signal-soft);
}
.chevron {
  transition: transform var(--duration) var(--ease);
}
details[open] .chevron {
  transform: rotate(90deg);
}
ul {
  list-style: none;
  margin: 0.3rem 0 0;
  padding: 0;
  display: grid;
  gap: 0.25rem;
}
li button {
  display: block;
  width: 100%;
  padding: 0.25rem 0.4rem;
  border: 1px dashed color-mix(in srgb, var(--brand-strong) 45%, var(--sheet));
  border-radius: var(--radius-sm);
  background: var(--sheet);
  color: inherit;
  font: inherit;
  line-height: 1.3;
  text-align: left;
  cursor: pointer;
}
li button:hover {
  border-style: solid;
}
li[draggable="true"] button {
  position: relative;
  padding-right: 1.1rem;
  cursor: grab;
}
li[draggable="true"] button:active {
  cursor: grabbing;
}
/* The grip: the card can be picked up and set on a day. */
.grip {
  position: absolute;
  top: 0.3rem;
  right: 0.2rem;
  color: var(--brand-strong);
}
.drag-hint {
  margin: 0.25rem 0 0;
  color: var(--brand-strong);
  font-size: 0.75rem;
  font-weight: 600;
}
.name {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.meta,
.no-candidates {
  display: block;
  color: var(--ink-soft);
  font-size: 0.75rem;
  overflow-wrap: anywhere;
}
.themes {
  display: block;
  color: var(--ink);
  font-size: 0.75rem;
  overflow-wrap: anywhere;
}
.same-theme {
  display: block;
  color: var(--brand-strong);
  font-size: 0.75rem;
  font-weight: 600;
}
.show-all {
  margin-top: 0.25rem;
  padding: 0.1rem 0.3rem;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--brand-strong);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.show-all:hover {
  background: var(--signal-soft);
}
/* Touch screens cannot drag: Add to calendar in the candidate's details does it. */
@media (pointer: coarse) {
  summary, .show-all { min-height: 2.75rem; }
  .drag-hint {
    display: none;
  }
}
</style>
