<script setup lang="ts">
import { computed, ref } from 'vue'
import { TriangleAlert } from 'lucide-vue-next'
import { POSTPONE_REASON_TEXTS, type CalendarPost } from '../../../shared/calendar'
import { POSTPONE_REASON_LABELS } from '../calendar/labels'
import { approveBy, postState } from '../../../shared/postStates'
import FormatIcon from './FormatIcon.vue'
import StateBadge from './StateBadge.vue'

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
    :class="['post', post.kind, `is-${state}`, { 'same-theme': sameThemes?.length, 'off-plan': post.offPlan, late: post.overdue, selected, movable: movable || post.editable?.move, 'with-cover': post.preview && !coverFailed }]"
  >
    <button
      type="button"
      class="chip"
      aria-controls="post-details"
      :aria-expanded="selected ? 'true' : 'false'"
      @click="$emit('select', post, $event.currentTarget as HTMLElement)"
    >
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
}
.post.carousel {
  --fmt: var(--format-carousel);
}
.post.image {
  --fmt: var(--format-image);
}
.chip {
  display: grid;
  gap: 0.25rem;
  width: 100%;
  padding: 0.35rem 0.45rem 0.4rem;
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  background: var(--sheet);
  text-align: left;
  line-height: 1.2;
  transition:
    background-color var(--duration) var(--ease),
    border-color var(--duration) var(--ease),
    box-shadow var(--duration) var(--ease);
}
.movable .chip { cursor: grab; }
.movable .chip:active { cursor: grabbing; }
.chip:hover {
  border-color: var(--ink);
  box-shadow: 0 3px 10px -6px rgb(21 19 15 / 0.45);
}
.selected .chip {
  border-color: var(--ink);
  background: var(--signal-soft);
  box-shadow: 0 0 0 1px var(--ink);
}
.is-draft .chip {
  border-style: dashed;
  border-color: var(--ink-faint);
}
.is-draft .chip:hover,
.selected.is-draft .chip {
  border-color: var(--ink);
}
.off-plan .chip {
  border-style: dotted;
}
/* The post's cover on its day: its first still, at Instagram's 4:5. */
.with-cover .chip {
  grid-template-columns: 1.9rem minmax(0, 1fr);
  column-gap: 0.45rem;
}
.cover {
  grid-row: span 2;
  align-self: start;
  width: 100%;
  aspect-ratio: 4 / 5;
  object-fit: cover;
  border-radius: 2px;
  background: var(--sheet-sunk);
  box-shadow: 0 0 0 1px var(--rule);
}
.with-cover .marks {
  grid-column: 1 / -1;
}
@container (max-width: 7.5rem) {
  .with-cover .chip {
    grid-template-columns: minmax(0, 1fr);
  }
  .cover {
    display: none;
  }
}
.name {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  font-size: 0.8125rem;
  font-weight: 650;
  overflow-wrap: anywhere;
}
.meta {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  min-width: 0;
  font-size: 0.6875rem;
  color: var(--ink-soft);
}
/* The format: a solid swatch in its colour, the icon cut out of it. */
.format {
  display: inline-grid;
  place-items: center;
  width: 1.15rem;
  height: 1.15rem;
  border-radius: 2px;
  background: var(--fmt);
  color: var(--sheet);
}
.format :deep(svg) {
  width: 11px;
  height: 11px;
}
.time {
  font-weight: 750;
  font-stretch: var(--stretch-label);
  font-variant-numeric: tabular-nums;
  color: var(--ink);
}
.badge {
  margin-left: auto;
}
.is-failed .chip {
  border-color: var(--alert);
}
/* A planned post's default slot: the time it would take, not one it holds. */
.time.default-slot {
  color: var(--ink-faint);
  font-weight: 600;
}
@container (max-width: 9.5rem) {
  .meta .badge {
    padding: 0.1rem;
  }
  .badge :deep(.state-label) {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
  }
}
.marks {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
}
.overdue,
.over-slides,
.off-plan,
.draft-soon,
.postponed,
.theme-mark {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  padding: 0.05rem 0.3rem;
  border-radius: 2px;
  font-size: 0.625rem;
  font-weight: 750;
  font-stretch: var(--stretch-label);
  letter-spacing: 0.04em;
  text-transform: uppercase;
  overflow-wrap: anywhere;
}
.overdue,
.over-slides {
  background: var(--alert);
  color: #fff;
}
.late .chip {
  border-color: var(--alert);
  border-style: solid;
}
.off-plan,
.draft-soon,
.postponed,
.theme-mark {
  background: var(--warn-soft);
  color: var(--warn);
}
</style>
