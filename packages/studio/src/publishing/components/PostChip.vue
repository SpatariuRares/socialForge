<script setup lang="ts">
import { computed, ref } from 'vue'
import { TriangleAlert } from 'lucide-vue-next'
import { POSTPONE_REASON_TEXTS, type CalendarPost } from '../../../shared/calendar'
import { POSTPONE_REASON_LABELS } from '../calendar/labels'
import { approveBy, postState } from '../../../shared/postStates'
import FormatIcon from './FormatIcon.vue'
import StateBadge from './StateBadge.vue'
import SeriesTag from './SeriesTag.vue'

const props = defineProps<{
  post: CalendarPost
  /** The time a planned post would take by default: the first suggested slot of scheduling. */
  slotTime?: string
  /** The themes this post shares with a post too close to it. */
  sameThemes?: string[]
  selected?: boolean
  /** Whether it can be dragged to another day. */
  movable?: boolean
}>()
defineEmits<{ select: [post: CalendarPost, trigger: HTMLElement] }>()

/** A cover that fails to load is left out rather than shown broken. */
const coverFailed = ref(false)
const state = computed(() => postState(props.post))
/** The queue time of a queued or published post; else, for a post not yet queued, the default slot. */
const time = computed(() => props.post.time ?? (state.value === 'draft' || state.value === 'ready' ? props.slotTime : undefined))
</script>

<template>
  <li
    :class="['post', post.kind, `is-${state}`, { 'same-theme': sameThemes?.length, 'off-plan': post.offPlan, late: post.overdue, selected, movable: movable || post.offers?.move.ok, 'with-cover': post.preview && !coverFailed }]"
  >
    <button
      type="button"
      class="chip"
      :title="post.name"
      aria-controls="post-details"
      :aria-expanded="selected ? 'true' : 'false'"
      @click="$emit('select', post, $event.currentTarget as HTMLElement)"
    >
      <SeriesTag :item="post" />
      <img
        v-if="post.preview && !coverFailed"
        class="cover"
        :src="post.preview"
        alt=""
        loading="lazy"
        draggable="false"
        @error="coverFailed = true"
      />
      <span class="name">{{ post.name }}</span>
      <span class="meta">
        <span class="format"><FormatIcon :kind="post.kind" :size="13" /><span class="sr-only">{{ post.kind }}</span></span>
        <span v-if="time" :class="['time', { 'default-slot': !post.time }]" :title="post.time ? undefined : 'Default slot: Publish sets the time'">{{ time }}</span>
        <StateBadge class="badge" :state="state" :title="post.lastRound?.status === 'failed' ? post.lastRound.error : undefined" />
      </span>
      <span v-if="post.lastRound?.status === 'postponed' || post.offPlan || post.overdue || post.draftSoon || post.overSlideLimit || sameThemes?.length" class="marks">
        <span v-if="post.lastRound?.status === 'postponed'" class="postponed" :title="`Postponed by the publisher: ${POSTPONE_REASON_TEXTS[post.lastRound.reason]}`"
          >postponed: {{ POSTPONE_REASON_LABELS[post.lastRound.reason] }}</span
        >
        <span v-if="post.overdue" class="overdue" title="Dated before today and not published">overdue</span>
        <span v-if="post.overSlideLimit" class="over-slides" :title="`${post.slides} slides: the Instagram API publishes at most 10, Studio cannot publish it automatically`">over 10 slides: publish by hand</span>
        <span v-if="post.draftSoon" class="draft-soon" title="Planned soon and still a draft">{{ approveBy(post.date) }}</span>
        <span v-if="post.offPlan" class="off-plan" title="Found only on Instagram: no known post matches it">off-plan</span>
        <span v-for="theme in sameThemes" :key="theme" class="theme-mark" :title="`Same theme as a nearby post: ${theme}`">
          <TriangleAlert :size="11" :stroke-width="2.5" aria-hidden="true" />{{ theme }}
        </span>
      </span>
    </button>
  </li>
</template>

<style scoped>
.post {
  --fmt: var(--format-reel);
  container-type: inline-size;
  min-width: 0;
}
.post.carousel { --fmt: var(--format-carousel); }
.post.image { --fmt: var(--format-image); }
.chip {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.4rem;
  width: 100%;
  min-height: 2.75rem;
  padding: 0.5rem;
  border: 1px solid color-mix(in srgb, var(--fmt) 19%, var(--sheet));
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--fmt) 10%, var(--sheet));
  box-shadow: inset 4px 0 var(--fmt);
  padding-inline-start: calc(0.5rem + 4px);
  text-align: left;
  line-height: 1.25;
  transition: background-color var(--duration) var(--ease), border-color var(--duration) var(--ease);
}
.movable .chip { cursor: grab; }
.movable .chip:active { cursor: grabbing; }
.chip:hover, .selected .chip {
  border-color: var(--fmt);
  background: color-mix(in srgb, var(--fmt) 16%, var(--sheet));
}
.selected .chip { box-shadow: inset 4px 0 var(--fmt), 0 0 0 2px var(--brand); }
.with-cover .chip {
  grid-template-columns: 2rem minmax(0, 1fr);
  align-items: center;
}
.cover {
  display: block;
  width: 100%;
  aspect-ratio: 4 / 5;
  object-fit: cover;
  border-radius: 5px;
  background: var(--sheet-sunk);
}
.name {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  font-size: 0.8125rem;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.meta, .marks {
  grid-column: 1 / -1;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.3rem;
  min-width: 0;
  font-size: 0.75rem;
}
.format { display: inline-flex; }
.format, .chip .series { color: color-mix(in srgb, var(--fmt) 33%, var(--ink)); }
.time {
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}
.default-slot { color: var(--ink-faint); font-weight: 450; }
.badge { margin-left: auto; }
.is-failed .chip, .late .chip { border-color: var(--alert); }
.marks > span {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  border-radius: 4px;
  font-size: 0.71875rem;
  font-weight: 550;
  overflow-wrap: anywhere;
  color: var(--warn);
}
.marks .overdue, .marks .over-slides { color: var(--alert-ink); }
@container (max-width: 8.5rem) {
  .chip { padding: 0.35rem 0.35rem 0.35rem calc(0.35rem + 4px); }
  .with-cover .chip { grid-template-columns: 1.55rem minmax(0, 1fr); }
  .name { font-size: 0.75rem; }
  .badge { margin-left: 0; padding-inline: 0.25rem; }
  .meta { gap: 0.2rem; }
  .marks { text-wrap: balance; }
}
@container (max-width: 6rem) {
  .with-cover .chip { grid-template-columns: minmax(0, 1fr); }
  .cover { display: none; }
  .badge { padding-inline: 0.15rem; font-size: 0.6875rem; gap: 0.15rem; }
  .badge :deep(svg) { display: none; }
}
@container (min-width: 18rem) {
  .chip { padding: 0.75rem; gap: 0.4rem 0.75rem; }
  .with-cover .chip { grid-template-columns: 3.25rem minmax(0, 1fr); }
  .cover { grid-row: span 2; }
  .name { font-size: 0.9375rem; }
  .meta { grid-column: -2 / -1; gap: 0.5rem; }
}
</style>
