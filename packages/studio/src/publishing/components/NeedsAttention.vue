<script setup lang="ts">
import { computed } from 'vue'
import { CircleAlert } from 'lucide-vue-next'
import type { AttentionItem, CalendarPost } from '../../../shared/calendar'
import { attentionLabels } from '../calendar/labels'
import { approveBy } from '../../../shared/postStates'

const props = defineProps<{ items: AttentionItem[]; posts: CalendarPost[] }>()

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
  <section class="attention" aria-label="Needs attention">
    <CircleAlert class="attention-icon" :size="18" aria-hidden="true" />
    <div>
      <h2>Needs attention ({{ items.length }})</h2>
      <ul>
        <li v-for="(item, index) in listed" :key="`${item.kind}:${item.post ?? item.path}:${index}`" :class="item.kind">
          <span class="kind">{{ kindLabel(item) }}</span> <code>{{ subject(item) }}</code>: {{ message(item) }}
        </li>
        <li v-if="noTheme.length > 0" class="no-theme">
          <span class="kind">{{ attentionLabels['no-theme'] }}</span> {{ noThemeLine }}
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.attention {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 0.75rem;
  align-items: start;
  max-width: calc(1440px - 2 * clamp(1rem, 3vw, 2rem));
  margin: 1rem clamp(1rem, 3vw, 2rem) 0;
  padding: 0.85rem 1rem;
  border: 1.5px solid var(--alert);
  border-radius: var(--radius-md);
  background: var(--alert-soft);
  color: var(--ink);
  font-size: 0.875rem;
}
@media (min-width: 1504px) {
  .attention {
    margin-inline: auto;
  }
}
.attention-icon {
  margin-top: 0.1rem;
  color: var(--alert);
}
h2 {
  margin: 0 0 0.35rem;
  color: var(--alert-ink);
  font-size: 0.8125rem;
  font-weight: 750;
  font-stretch: var(--stretch-label);
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
ul {
  margin: 0;
  padding-left: 1.1rem;
  display: grid;
  gap: 0.2rem;
}
.kind {
  color: var(--alert-ink);
  font-weight: 750;
}
code {
  font-family: inherit;
  font-weight: 600;
  overflow-wrap: anywhere;
}
</style>
