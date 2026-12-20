<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { TriangleAlert } from 'lucide-vue-next'
import type { FormatMedia, PostMedia } from '../../../shared/postMedia'
import { formatLabels, formatMoment } from '../calendar/labels'
import { activeProfile } from '../../shell/profile'
import FormatIcon from './FormatIcon.vue'
import SlideViewer from './SlideViewer.vue'

const props = defineProps<{ media: PostMedia; name: string }>()

/** The format on show: the post's own one first. */
const active = ref(0)
watch(
  () => props.media,
  () => (active.value = 0),
)
const current = computed<FormatMedia | undefined>(() => props.media.formats[active.value])

/** When the files on show were rendered, in the profile's time zone. */
const renderVersion = computed(() => (current.value?.renderedAt ? `Rendered ${formatMoment(current.value.renderedAt, activeProfile.timeZone)}` : undefined))

const mediaFailed = ref(false)
watch(current, () => (mediaFailed.value = false))

/** The reel shows its cover frame until it is first played, then plays from the start. */
let played = false
function showCover(event: Event): void {
  const entry = current.value
  if (entry?.format !== 'reel' || entry.coverMs === undefined) return
  played = false
  ;(event.target as HTMLVideoElement).currentTime = entry.coverMs / 1000
}
function startFromTheTop(event: Event): void {
  if (played) return
  played = true
  const video = event.target as HTMLVideoElement
  if (current.value?.format === 'reel' && current.value.coverMs !== undefined) video.currentTime = 0
}

const seconds = (ms: number) => `${(ms / 1000).toLocaleString('en-GB', { maximumFractionDigits: 1 })} s`

function tabNote(entry: FormatMedia): string | undefined {
  if (entry.format !== 'carousel' || entry.slides.length === 0) return undefined
  return `${entry.slides.length} slide${entry.slides.length === 1 ? '' : 's'}`
}

function onTabKey(event: KeyboardEvent): void {
  const count = props.media.formats.length
  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
  active.value = (active.value + (event.key === 'ArrowRight' ? 1 : count - 1)) % count
  const tabs = (event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="tab"]')
  tabs[active.value]?.focus()
}
</script>

<template>
  <section class="proof" aria-label="The whole post">
    <div v-if="media.formats.length > 1" class="formats" role="tablist" aria-label="Formats" @keydown="onTabKey">
      <button
        v-for="(entry, at) in media.formats"
        :key="entry.format"
        type="button"
        role="tab"
        :class="['tab', entry.format]"
        :aria-selected="at === active ? 'true' : 'false'"
        :tabindex="at === active ? 0 : -1"
        @click="active = at"
      >
        <span class="swatch"><FormatIcon :kind="entry.format" :size="12" /></span>{{ formatLabels[entry.format]
        }}<span v-if="tabNote(entry)" class="tab-note">{{ tabNote(entry) }}</span>
      </button>
    </div>

    <template v-if="current?.format === 'carousel'">
      <div v-if="current.slides.length === 0" class="stage portrait">
        <p class="problem" role="note"><TriangleAlert :size="22" aria-hidden="true" />{{ current.problem }}</p>
      </div>
      <SlideViewer v-else :key="`carousel-${name}`" :slides="current.slides" :name="name" />
    </template>

    <div v-else-if="current?.format === 'reel'" class="reel">
      <div class="stage vertical">
        <p v-if="!current.video || mediaFailed" class="problem" role="note">
          <TriangleAlert :size="22" aria-hidden="true" />{{ current.problem ?? `${current.video?.file} did not load.` }}
        </p>
        <video
          v-else
          :src="current.video.url"
          :aria-label="`Reel of ${name}`"
          controls
          playsinline
          preload="metadata"
          @loadedmetadata="showCover"
          @play="startFromTheTop"
          @error="mediaFailed = true"
        />
      </div>
      <p v-if="current.video && !mediaFailed" class="cover-note">
        Cover: {{ current.coverMs === undefined ? 'the first frame' : `the frame at ${seconds(current.coverMs)}` }}
      </p>
    </div>

    <div v-else-if="current?.format === 'image'" class="stage portrait">
      <p v-if="!current.image || mediaFailed" class="problem" role="note">
        <TriangleAlert :size="22" aria-hidden="true" />{{ current.problem ?? `${current.image?.file} did not load.` }}
      </p>
      <img v-else :src="current.image.url" :alt="`Image of ${name}`" @error="mediaFailed = true" />
    </div>
    <p v-if="renderVersion" class="render-version">{{ renderVersion }}</p>
  </section>
</template>

<style scoped>
.proof {
  display: grid;
  gap: 0.6rem;
}
.formats {
  display: flex;
  border: 1.5px solid var(--ink);
  border-radius: var(--radius-sm);
  overflow: hidden;
}
.tab {
  --fmt: var(--format-reel);
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  min-height: 2.25rem;
  padding: 0 0.6rem;
  border: 0;
  background: var(--sheet);
  color: var(--ink);
  font-size: 0.75rem;
  font-weight: 750;
  font-stretch: var(--stretch-label);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  transition:
    background-color var(--duration) var(--ease),
    color var(--duration) var(--ease);
}
.tab + .tab {
  border-left: 1.5px solid var(--ink);
}
.tab.carousel {
  --fmt: var(--format-carousel);
}
.tab.image {
  --fmt: var(--format-image);
}
.tab:hover {
  background: var(--signal-soft);
}
.tab[aria-selected='true'] {
  background: var(--ink);
  color: var(--on-ink);
}
.swatch {
  display: inline-grid;
  place-items: center;
  width: 1.05rem;
  height: 1.05rem;
  border-radius: 2px;
  background: var(--fmt);
  color: var(--sheet);
}
.tab-note {
  white-space: nowrap;
  color: var(--ink-soft);
  font-weight: 650;
  letter-spacing: 0.04em;
  text-transform: none;
}
.tab[aria-selected='true'] .tab-note {
  color: var(--on-ink-soft);
}
.stage {
  display: grid;
  border-radius: var(--radius-sm);
  background: var(--ink);
  overflow: hidden;
}
.stage.portrait {
  aspect-ratio: 4 / 5;
}
/* Instagram's reel: 9:16, kept short enough to sit in the panel. */
.stage.vertical {
  justify-items: center;
}
.stage video {
  display: block;
  height: min(30rem, 62vh);
  max-width: 100%;
  aspect-ratio: 9 / 16;
  background: var(--ink);
}
.stage img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.stage.vertical .problem {
  aspect-ratio: 9 / 16;
  height: min(30rem, 62vh);
  max-width: calc(100% - 1.5rem);
}
.problem {
  display: grid;
  align-content: center;
  justify-items: center;
  gap: 0.5rem;
  margin: 0.75rem;
  padding: 1rem;
  border: 1.5px dashed var(--alert);
  border-radius: var(--radius-sm);
  background: var(--alert-soft);
  color: var(--alert-ink);
  font-size: 0.875rem;
  font-weight: 600;
  line-height: 1.35;
  text-align: center;
}
.render-version {
  font-variant-numeric: tabular-nums;
}
.cover-note,
.render-version {
  margin: 0;
  color: var(--ink-soft);
  font-size: 0.6875rem;
  font-weight: 700;
  font-stretch: var(--stretch-label);
  letter-spacing: 0.07em;
  text-transform: uppercase;
  text-align: center;
}
@media (prefers-reduced-motion: reduce) {
  .tab {
    transition: none;
  }
}
</style>
