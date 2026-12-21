<script setup lang="ts">
import { computed } from 'vue'
import { ChevronDown, CircleAlert } from 'lucide-vue-next'
import type { AttentionItem, CalendarPost } from '../../../shared/calendar'
import { attentionLabels } from '../calendar/labels'
import { approveBy } from '../../../shared/postStates'

const props = defineProps<{ items: AttentionItem[]; posts: CalendarPost[] }>()

const failed = computed(() => props.items.some((item) => item.kind === 'publish-failed'))
const names = computed(() => new Map(props.posts.map((post) => [post.id, post.name])))
/** The post's name when it is on the calendar, else the path concerned. */
const subject = (item: AttentionItem) => (item.post && names.value.get(item.post)) ?? item.path ?? item.post ?? ''

/** A draft close to its day reads as its next step, with its deadline: `Approve by Mon 21 Dec`. */
const kindLabel = (item: AttentionItem) => (item.kind === 'draft-soon' && item.date ? approveBy(item.date) : attentionLabels[item.kind])
const message = (item: AttentionItem) => (item.kind === 'draft-soon' ? 'still a draft.' : item.message)

/** The items listed one per line; the posts without a theme are gathered into one line. */
const listed = computed(() => props.items.filter((item) => item.kind !== 'no-theme'))
const noTheme = computed(() => props.items.filter((item) => item.kind === 'no-theme'))
const noThemeLine = computed(() => {
  const count = noTheme.value.length
  const named = noTheme.value.map((item) => `${subject(item)}${item.date ? ` (${item.date})` : ''}`).join(', ')
  return `${count} ${count === 1 ? 'post' : 'posts'} without a theme: ${named}`
})
</script>

<template>
  <details class="attention" aria-label="Needs attention" :open="failed" :class="{ failed }">
    <summary>
      <h2><CircleAlert :size="16" aria-hidden="true" />Needs attention ({{ items.length }})</h2>
      <ChevronDown class="indicator" :size="15" aria-hidden="true" />
    </summary>
    <ul>
      <li v-for="(item, index) in listed" :key="`${item.kind}:${item.post ?? item.path}:${index}`" :class="item.kind">
        <span class="kind">{{ kindLabel(item) }}</span> <code>{{ subject(item) }}</code>: {{ message(item) }}
      </li>
      <li v-if="noTheme.length > 0" class="no-theme">
        <span class="kind">{{ attentionLabels['no-theme'] }}</span> {{ noThemeLine }}
      </li>
    </ul>
  </details>
</template>

<style scoped>
.attention {
  --tone: var(--warn);
  --surface: var(--warn-soft);
  font-size: 0.875rem;
  min-width: 0;
}
.failed {
  --tone: var(--alert-ink);
  --surface: var(--alert-soft);
}
summary, h2 {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  margin: 0;
  font: inherit;
  font-weight: 600;
}
summary {
  list-style: none;
  padding: 0.4rem 0.7rem;
  min-height: 2.25rem;
  width: fit-content;
  border-radius: var(--radius-sm);
  color: var(--tone);
  background: var(--surface);
  font-size: 0.8125rem;
}
@media (min-width: 900px) {
  [open] summary { margin-left: auto; }
}
summary::-webkit-details-marker { display: none; }
summary:hover { box-shadow: inset 0 0 0 1px var(--tone); }
[open] .indicator { transform: rotate(180deg); }
ul {
  list-style: none;
  width: 100%;
  margin: 0.5rem 0 0;
  padding: 0.4rem 1rem;
  border-radius: var(--radius-sm);
  background: var(--surface);
  overflow-wrap: anywhere;
}
li { padding: 0.55rem 0; }
li + li { border-top: 1px solid color-mix(in srgb, var(--tone) 14%, transparent); }
.kind { color: var(--tone); font-weight: 650; }
code { font: inherit; font-weight: 600; }
@media (pointer: coarse) {
  summary { min-height: 2.75rem; }
}
</style>
