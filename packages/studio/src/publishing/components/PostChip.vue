<script setup lang="ts">
import { TriangleAlert } from 'lucide-vue-next'
import { POSTPONE_REASON_TEXTS, type CalendarPost } from '../../../shared/calendar'
import { chipState, POSTPONE_REASON_LABELS } from '../calendar/labels'
import FormatIcon from './FormatIcon.vue'
import StateIcon from './StateIcon.vue'

defineProps<{
  post: CalendarPost
  /** The themes this post shares with a post too close to it. */
  sameThemes?: string[]
  selected?: boolean
}>()
defineEmits<{ select: [post: CalendarPost, trigger: HTMLElement] }>()
</script>

<template>
  <li
    :class="['post', post.kind, post.state, { 'same-theme': sameThemes?.length, 'off-plan': post.offPlan, late: post.overdue, selected, movable: post.editable?.move }]"
  >
    <button
      type="button"
      class="chip"
      aria-controls="post-details"
      :aria-expanded="selected ? 'true' : 'false'"
      @click="$emit('select', post, $event.currentTarget as HTMLElement)"
    >
      <span class="name">{{ post.name }}</span>
      <span class="meta">
        <span class="format"><FormatIcon :kind="post.kind" :size="13" /><span class="sr-only">{{ post.kind }}</span></span>
        <span v-if="post.time" class="time">{{ post.time }}</span>
        <span class="state"><StateIcon :state="post.state" /><span class="state-label">{{ chipState(post) }}</span></span>
      </span>
      <span v-if="post.lastRound || post.offPlan || post.overdue || post.draftSoon || post.overSlideLimit || sameThemes?.length" class="marks">
        <span v-if="post.lastRound?.status === 'failed'" class="failed" :title="post.lastRound.error">failed</span>
        <span v-if="post.lastRound?.status === 'postponed'" class="postponed" :title="`Postponed by the publisher: ${POSTPONE_REASON_TEXTS[post.lastRound.reason]}`"
          >postponed: {{ POSTPONE_REASON_LABELS[post.lastRound.reason] }}</span
        >
        <span v-if="post.overdue" class="overdue" title="Dated before today and not published">overdue</span>
        <span v-if="post.overSlideLimit" class="over-slides" :title="`${post.slides} slides: Meta Business Suite cannot schedule it`">over 10 slides: publish by hand</span>
        <span v-if="post.draftSoon" class="draft-soon" title="Scheduled soon and still a draft">draft soon</span>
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
  gap: 0.2rem;
  width: 100%;
  padding: 0.35rem 0.45rem 0.4rem 0.55rem;
  border: 1px solid color-mix(in srgb, var(--fmt) 22%, white);
  border-left: 3px solid var(--fmt);
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--fmt) 8%, white);
  text-align: left;
  line-height: 1.25;
  transition:
    background-color var(--duration) var(--ease),
    border-color var(--duration) var(--ease);
}
.movable .chip { cursor: grab; }
.movable .chip:active { cursor: grabbing; }
.chip:hover {
  background: color-mix(in srgb, var(--fmt) 15%, white);
  border-color: color-mix(in srgb, var(--fmt) 45%, white);
  border-left-color: var(--fmt);
}
.selected .chip {
  background: color-mix(in srgb, var(--fmt) 18%, white);
  border-color: var(--fmt);
}
.planned .chip {
  border-style: dashed;
  border-left-style: solid;
  background: var(--color-card);
}
.planned .chip:hover {
  background: color-mix(in srgb, var(--fmt) 8%, white);
}
.off-plan .chip {
  border-left-style: dotted;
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
.meta {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  min-width: 0;
  font-size: 0.6875rem;
  color: var(--color-muted-foreground);
}
.format {
  display: inline-flex;
  color: color-mix(in srgb, var(--fmt) 80%, black);
}
.time {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--color-foreground);
}
.state {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  margin-left: auto;
  padding: 0.05rem 0.35rem 0.05rem 0.25rem;
  border-radius: 999px;
  font-weight: 600;
  white-space: nowrap;
}
.published .state {
  background: var(--color-primary-strong);
  color: #fff;
}
.queued .state {
  background: var(--color-card);
  color: var(--color-foreground);
  box-shadow: inset 0 0 0 1px var(--color-line-strong);
}
.planned .state {
  color: var(--color-muted-foreground);
  box-shadow: inset 0 0 0 1px var(--color-line);
}
@container (max-width: 9.5rem) {
  .state {
    padding: 0.1rem;
  }
  .state-label {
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
.failed {
  padding: 0 0.3rem;
  border-radius: 4px;
  background: #fee2e2;
  color: #991b1b;
  font-size: 0.6875rem;
  font-weight: 700;
}
.late .chip {
  border-left-color: #dc2626;
}
.off-plan,
.draft-soon,
.postponed,
.theme-mark {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  padding: 0 0.3rem;
  border-radius: 4px;
  background: var(--color-accent-soft);
  color: var(--color-accent-strong);
  font-size: 0.6875rem;
  font-weight: 600;
  overflow-wrap: anywhere;
}
</style>
