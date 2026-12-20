<script setup lang="ts">
import { ArrowUpRight } from 'lucide-vue-next'
import { ISSUES_URL, type Area } from '../../shared/areas'

defineProps<{ area: Area }>()
</script>

<template>
  <main class="coming">
    <header>
      <h1>{{ area.label }}</h1>
      <p class="summary">{{ area.summary }}</p>
      <p class="status">Coming next</p>
    </header>
    <section aria-labelledby="area-issues-title">
      <h2 id="area-issues-title">Planned features</h2>
      <ol class="area-issues">
        <li v-for="issue in area.issues" :key="issue.number">
          <a :href="`${ISSUES_URL}/${issue.number}`" target="_blank" rel="noopener">
            <span class="number">#{{ issue.number }}</span>
            <span class="title">{{ issue.title }}</span>
            <ArrowUpRight class="out" :size="20" aria-hidden="true" />
          </a>
        </li>
      </ol>
      <p class="note">Each link opens the feature request on GitHub.</p>
    </section>
  </main>
</template>

<style scoped>
.coming {
  max-width: 52rem;
  margin: 0 auto;
  padding: clamp(2rem, 9vh, 7rem) var(--gutter);
}
header { display: flex; flex-direction: column; align-items: flex-start; }
.status {
  order: -1;
  background: var(--signal-soft);
  color: var(--brand-strong);
  border-radius: var(--radius-sm);
  padding: 0.3rem 0.65rem;
  font-size: 0.8125rem;
  font-weight: 600;
}
h1 {
  margin: 0;
  font-size: clamp(2rem, 5vw, 3.5rem);
  line-height: 1.15;
  letter-spacing: -0.05em;
}
.summary {
  margin: 0.65rem 0 2.5rem;
  color: var(--ink-soft);
  font-size: 1.125rem;
}
h2 { font-size: 1.1rem; }
ol {
  border-radius: var(--radius-md);
  border: 1px solid var(--rule);
  background: var(--sheet);
  padding: 0;
  list-style: none;
}
li + li { border-top: 1px solid var(--rule); }
a {
  display: flex;
  padding: 1.2rem;
  align-items: center;
  gap: 1rem;
  border-radius: var(--radius-md);
  text-decoration: none;
  color: var(--ink);
  font-weight: 550;
}
a:hover { background: var(--signal-soft); }
.number { color: var(--brand); font-size: 0.875rem; }
.out { margin-left: auto; color: var(--ink-faint); }
.note { color: var(--ink-faint); font-size: 0.875rem; }
</style>
