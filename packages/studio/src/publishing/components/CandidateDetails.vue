<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { X } from 'lucide-vue-next'
import type { Candidate } from '../../../shared/calendar'
import { candidateMeta, formatLabels, sameThemeNote } from '../calendar/labels'
import { usePostMedia } from '../calendar/usePostMedia'
import PlanControls from './PlanControls.vue'
import SeriesTag from './SeriesTag.vue'
import SlideViewer from './SlideViewer.vue'

/** `day`: the day the candidate was opened from, the date it is added on unless changed. */
const props = defineProps<{ candidate: Candidate; day?: string; today?: string }>()
defineEmits<{ close: []; changed: [result?: { id: string; date?: string; readiness: 'draft' | 'approved' }] }>()

const { media } = usePostMedia(() => {
  const { id, cf, formats } = props.candidate
  const mayHaveSlides = !formats?.length || formats.includes('carousel')
  // Briefs and plans can have renders under their id before they have a content folder.
  return { id, cf: mayHaveSlides ? cf ?? id : '', kind: 'carousel' }
})
const slides = computed(() => media.value?.formats.find((entry) => entry.format === 'carousel')?.slides)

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
    <SeriesTag :series="candidate.series" />
    <div v-if="slides?.length" class="carousel">
      <SlideViewer :slides="slides" :name="candidate.name" />
    </div>
    <img v-else-if="candidate.preview" class="preview" :src="candidate.preview" alt="Preview" loading="lazy" />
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
    <PlanControls v-if="candidate.editable?.move || candidate.editable?.status" :id="candidate.id" :suggested="day" :today="today" :current="candidate.state === 'approved' ? 'approved' : 'draft'" :editable="candidate.editable" @changed="$emit('changed', $event)" />
  </aside>
</template>

<style scoped>
.details {
  display: flex;
  flex-direction: column;
  gap: 1.125rem;
  padding: 1.25rem;
  border-top: 0;
  background: var(--sheet);
  overflow-y: auto;
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}
.kind {
  color: var(--brand);
  font-size: 0.75rem;
  font-weight: 600;
  font-stretch: var(--stretch-label);
  letter-spacing: 0;
  text-transform: none;
}
.close {
  border-color: var(--rule);
  border-radius: var(--radius-sm);
}
h2 {
  margin: 0;
  font-size: clamp(1.5rem, 5vw, 1.85rem);
  font-weight: 700;
  font-stretch: var(--stretch-display);
  line-height: 1.12;
  text-wrap: balance;
  overflow-wrap: anywhere;
}
.carousel {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.6rem;
  flex: none;
}
.preview {
  width: 100%;
  max-height: 22rem;
  object-fit: contain;
  border-radius: var(--radius-sm);
  background: var(--sheet-sunk);
}
.same-theme {
  margin: 0;
  color: var(--warn);
  font-size: 0.875rem;
  font-weight: 600;
}
.hook {
  margin: 0;
  font-size: 1rem;
  font-weight: 500;
  line-height: 1.5;
}
dl {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 0.55rem 1rem;
  margin: 0;
  font-size: 0.875rem;
}
dt {
  color: var(--ink-soft);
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
  border-radius: 2px;
  background: var(--sheet-sunk);
}
</style>
