<script setup lang="ts">
import type { SetupState } from '../../shared/setup'
import ProfileForm from './ProfileForm.vue'

/** The first run: no profile yet. One form, then the calendar opens. */
defineProps<{ setup: SetupState }>()
const emit = defineEmits<{ done: [id: string] }>()
</script>

<template>
  <main class="setup">
    <div class="intro">
      <h1>Set up Studio</h1>
      <p class="summary">One profile for each Instagram account. Start with the first: the others are added from Settings.</p>
      <p class="kept">Saved in <code>{{ setup.file }}</code>. The R2 keys go to the system's credential store, never in that file.</p>
    </div>
    <div class="sheet">
      <ProfileForm :time-zone="setup.timeZone" first @done="emit('done', $event)" />
    </div>
  </main>
</template>

<style scoped>
.setup {
  display: grid;
  grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr);
  gap: 2rem clamp(2rem, 5vw, 5rem);
  align-items: start;
  max-width: 1440px;
  margin: 0 auto;
  padding: clamp(2rem, 5vw, 4.5rem) clamp(1rem, 3vw, 2rem) 4rem;
}
.intro {
  position: sticky;
  top: 6rem;
}
h1 {
  margin: 0;
  font-size: 6rem;
  font-weight: 900;
  font-stretch: var(--stretch-display);
  line-height: 0.88;
  letter-spacing: -0.015em;
  text-transform: uppercase;
  overflow-wrap: anywhere;
}
.summary {
  max-width: 30ch;
  margin: 1.25rem 0 0;
  color: var(--ink-soft);
  font-size: 1.375rem;
  line-height: 1.3;
  text-wrap: balance;
}
.kept {
  max-width: 40ch;
  margin: 1.5rem 0 0;
  padding-top: 0.75rem;
  border-top: 1px solid var(--rule-strong);
  color: var(--ink-soft);
  font-size: 0.8125rem;
  line-height: 1.45;
}
code {
  font-family: inherit;
  font-weight: 650;
  overflow-wrap: anywhere;
}
.sheet {
  padding: clamp(1rem, 3vw, 2rem);
  border: 1.5px solid var(--ink);
  border-radius: var(--radius-md);
  background: var(--sheet);
}
@media (max-width: 899px) {
  .setup {
    grid-template-columns: minmax(0, 1fr);
  }
  .intro {
    position: static;
  }
  h1 {
    font-size: 4rem;
  }
  .summary {
    font-size: 1.125rem;
  }
}
</style>
