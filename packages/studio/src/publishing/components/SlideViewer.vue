<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { ChevronLeft, ChevronRight, TriangleAlert } from 'lucide-vue-next'
import type { MediaSlide } from '../../../shared/postMedia'

const props = defineProps<{ slides: MediaSlide[]; name: string }>()

/** The slide in view, from 0. The arrows, the keys and a swipe (native scroll snapping) all move it. */
const index = ref(0)
/** The slides whose file the browser could not load: shown as a problem. */
const failed = ref(new Set<number>())
const track = ref<HTMLElement>()
const count = computed(() => props.slides.length)

const reduceMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

function go(to: number): void {
  const next = Math.max(0, Math.min(count.value - 1, to))
  index.value = next
  const element = track.value
  if (element && typeof element.scrollTo === 'function') {
    element.scrollTo({ left: next * element.clientWidth, behavior: reduceMotion() ? 'auto' : 'smooth' })
  }
}

let frame = 0
function onScroll(): void {
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(() => {
    const element = track.value
    if (element && element.clientWidth > 0) index.value = Math.round(element.scrollLeft / element.clientWidth)
  })
}
onBeforeUnmount(() => cancelAnimationFrame(frame))

function fail(number: number): void {
  failed.value = new Set(failed.value).add(number)
}

const problemOf = (slide: MediaSlide) =>
  slide.problem ?? (slide.media && failed.value.has(slide.number) ? `${slide.media.file} did not load.` : undefined)
</script>

<template>
  <div
    class="viewer"
    role="region"
    aria-roledescription="carousel"
    :aria-label="`Slides of ${name}`"
    tabindex="0"
    @keydown.left.prevent="go(index - 1)"
    @keydown.right.prevent="go(index + 1)"
  >
    <ol ref="track" class="track" @scroll.passive="onScroll">
      <li v-for="slide in slides" :key="slide.number" class="slide" :aria-label="`Slide ${slide.number} of ${count}`">
        <div v-if="problemOf(slide) || !slide.media" class="problem" role="note">
          <TriangleAlert :size="22" :stroke-width="2.25" aria-hidden="true" />
          <strong>Slide {{ slide.number }}</strong>
          <span>{{ problemOf(slide) }}</span>
        </div>
        <img
          v-else-if="slide.media.kind === 'image'"
          :src="slide.media.url"
          :alt="`Slide ${slide.number} of ${name}`"
          :loading="slide.number > 2 ? 'lazy' : undefined"
          draggable="false"
          @error="fail(slide.number)"
        />
        <video
          v-else
          :src="slide.media.url"
          :aria-label="`Slide ${slide.number} of ${name}, a video`"
          muted
          loop
          playsinline
          controls
          preload="metadata"
          @error="fail(slide.number)"
        />
      </li>
    </ol>
    <span class="counter" aria-live="polite">{{ index + 1 }}/{{ count }}</span>
    <button type="button" class="nav prev" aria-label="Previous slide" :disabled="index === 0" @click="go(index - 1)">
      <ChevronLeft :size="20" :stroke-width="2.5" aria-hidden="true" />
    </button>
    <button type="button" class="nav next" aria-label="Next slide" :disabled="index >= count - 1" @click="go(index + 1)">
      <ChevronRight :size="20" :stroke-width="2.5" aria-hidden="true" />
    </button>
  </div>
  <ol class="dots" aria-hidden="true">
    <li v-for="(slide, at) in slides" :key="slide.number" :class="{ on: at === index, bad: problemOf(slide) || !slide.media }" />
  </ol>
</template>

<style scoped>
.viewer {
  position: relative;
  border-radius: var(--radius-md);
  background: var(--ink);
  outline-offset: 3px;
}
.track {
  display: flex;
  margin: 0;
  padding: 0;
  list-style: none;
  overflow-x: auto;
  scroll-snap-type: x mandatory;
  overscroll-behavior-x: contain;
  scrollbar-width: none;
  border-radius: var(--radius-md);
}
.track::-webkit-scrollbar {
  display: none;
}
/* Instagram's carousel: portrait 4:5. */
.slide {
  flex: 0 0 100%;
  aspect-ratio: 4 / 5;
  scroll-snap-align: start;
  scroll-snap-stop: always;
  display: grid;
}
.slide img,
.slide video {
  width: 100%;
  height: 100%;
  object-fit: cover;
  user-select: none;
}
.problem {
  display: grid;
  align-content: center;
  justify-items: center;
  gap: 0.4rem;
  margin: 0.75rem;
  padding: 1rem;
  border: 1.5px dashed var(--alert);
  border-radius: var(--radius-sm);
  background: var(--alert-soft);
  color: var(--alert-ink);
  text-align: center;
  font-size: 0.875rem;
  line-height: 1.35;
}
.problem strong {
  font-size: 1.5rem;
  font-weight: 850;
  font-stretch: var(--stretch-display);
  text-transform: uppercase;
  line-height: 1;
}
.counter {
  position: absolute;
  top: 0.6rem;
  right: 0.6rem;
  padding: 0.2rem 0.5rem 0.15rem;
  border-radius: 999px;
  background: rgb(18 24 40 / .78);
  color: var(--on-ink);
  font-size: 0.875rem;
  font-weight: 650;
  font-stretch: var(--stretch-display);
  font-variant-numeric: tabular-nums;
  letter-spacing: 0;
  pointer-events: none;
}
.nav {
  position: absolute;
  top: 50%;
  display: grid;
  place-items: center;
  width: 2.75rem;
  height: 2.75rem;
  margin-top: -1.375rem;
  padding: 0;
  border: 1px solid var(--rule);
  border-radius: 50%;
  background: var(--sheet);
  color: var(--ink);
  box-shadow: 0 2px 8px -3px rgb(21 19 15 / 0.6);
  transition: opacity var(--duration) var(--ease),
    background-color var(--duration) var(--ease),
    color var(--duration) var(--ease);
}
.nav:hover:not(:disabled) {
  background: var(--signal);
}
.nav:disabled {
  opacity: 0;
  pointer-events: none;
}
.prev {
  left: 0.5rem;
}
.next {
  right: 0.5rem;
}
.dots {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 0.3rem;
  margin: 0.55rem 0 0;
  padding: 0;
  list-style: none;
}
.dots li {
  width: .45rem;
  height: .45rem;
  border-radius: 50%;
  background: var(--rule-strong);
  transition: background-color var(--duration) var(--ease),
    transform var(--duration) var(--ease);
}
.dots li.bad {
  background: var(--alert);
}
.dots li.on {
  background: var(--ink);
  transform: scale(1.35);
}
.dots li.on.bad {
  background: var(--alert-ink);
}
@media (prefers-reduced-motion: reduce) {
  .nav,
  .dots li {
    transition: none;
  }
}

</style>
