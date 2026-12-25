<script setup lang="ts">
import { computed, ref } from 'vue'
import { CalendarPlus, Download } from 'lucide-vue-next'
import type { CalendarPost } from '../../../shared/calendar'
import { hasReminder, remindersUrl } from '../../../shared/reminders'
import { api } from '../../shell/profile'

/** The reminders of the posts still to come, as one file to import in Google Calendar or another calendar. */
const props = defineProps<{ posts: CalendarPost[]; today: string }>()

const open = ref(false)
const count = computed(() => props.posts.filter((post) => hasReminder(post, props.today)).length)
</script>

<template>
  <div v-if="count > 0" class="reminders" @keydown.esc="open = false">
    <button type="button" class="reminders-toggle" :aria-expanded="open" aria-controls="reminders-panel" @click="open = !open">
      <CalendarPlus :size="13" aria-hidden="true" />Reminders
    </button>
    <section v-if="open" id="reminders-panel" class="reminders-panel" aria-labelledby="reminders-title">
      <h2 id="reminders-title">Reminders in your calendar</h2>
      <p>One event for each Ready or Queued post from today on, with its caption ready to copy.</p>
      <a class="button download" :href="api(remindersUrl())" download>
        <Download :size="15" aria-hidden="true" />Download {{ count }} {{ count === 1 ? 'reminder' : 'reminders' }} (.ics)
      </a>
      <p>
        In Google Calendar, on a computer:
        <a href="https://calendar.google.com/calendar/r/settings/export" target="_blank" rel="noopener noreferrer">Settings, Import &amp; export</a>,
        choose the file, then Import.
      </p>
      <p class="note">The file is a copy of the plan as it is now: a post moved later does not move in your calendar.</p>
    </section>
  </div>
</template>

<style scoped>
.reminders-toggle {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  min-height: 2.25rem;
  padding: 0.2rem 0.55rem;
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  background: var(--sheet);
  color: var(--ink);
  font: inherit;
  font-size: 0.8125rem;
  font-weight: 700;
  cursor: pointer;
  transition: background var(--duration) var(--ease), color var(--duration) var(--ease);
}
.reminders-toggle:hover,
.reminders-toggle[aria-expanded='true'] {
  background: var(--ink);
  color: var(--on-ink);
}
.reminders-panel {
  position: absolute;
  top: calc(100% + 0.5rem);
  right: 0;
  z-index: 20;
  max-height: 75dvh;
  overflow: auto;
  display: grid;
  justify-items: start;
  gap: 0.7rem;
  width: min(28rem, calc(100vw - 2 * var(--gutter)));
  padding: 0.9rem 1rem 1rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-md);
  background: var(--sheet);
  box-shadow: var(--shadow-panel);
  font-size: 0.875rem;
}
h2 {
  margin: 0;
  justify-self: stretch;
  padding-bottom: 0.4rem;
  border-bottom: 1px solid var(--rule);
  font-size: 0.8125rem;
  font-weight: 650;
}
p {
  margin: 0;
  line-height: 1.45;
}
.note {
  color: var(--ink-soft);
}
.download {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  min-height: 2.5rem;
  padding: 0 0.9rem;
  text-decoration: none;
}
@media (max-width: 899px) {
  .reminders-panel {
    left: 0;
    right: 0;
    width: auto;
  }
}
</style>
