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
      <h2 id="area-issues-title">What will build it</h2>
      <ol class="area-issues">
        <li v-for="issue in area.issues" :key="issue.number">
          <a :href="`${ISSUES_URL}/${issue.number}`" target="_blank" rel="noopener">
            <span class="number">#{{ issue.number }}</span>
            <span class="title">{{ issue.title }}</span>
            <ArrowUpRight class="out" :size="20" aria-hidden="true" />
          </a>
        </li>
      </ol>
      <p class="note">Nothing here yet: this area shows no data until these issues ship.</p>
    </section>
  </main>
</template>

<style scoped>
.coming {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr);
  gap: 2rem clamp(2rem, 6vw, 6rem);
  align-items: start;
  max-width: 1440px;
  margin: 0 auto;
  padding: clamp(2rem, 6vw, 5rem) clamp(1rem, 3vw, 2rem) 4rem;
}
.status {
  display: inline-block;
  margin: 1.5rem 0 0;
  padding: 0.2rem 0.5rem;
  background: var(--signal);
  font-size: 0.8125rem;
  font-weight: 750;
  font-stretch: var(--stretch-label);
  letter-spacing: 0.08em;
  text-transform: uppercase;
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
  max-width: 34ch;
  margin: 1.25rem 0 0;
  color: var(--ink-soft);
  font-size: 1.375rem;
  line-height: 1.3;
  text-wrap: balance;
}
h2 {
  margin: 0;
  padding-bottom: 0.6rem;
  border-bottom: 3px solid var(--ink);
  font-size: 0.8125rem;
  font-weight: 750;
  font-stretch: var(--stretch-label);
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
ol {
  margin: 0;
  padding: 0;
  list-style: none;
}
li {
  border-bottom: 1px solid var(--rule-strong);
}
li a {
  display: grid;
  grid-template-columns: 4.5rem minmax(0, 1fr) auto;
  gap: 1rem;
  align-items: baseline;
  padding: 1.1rem 0.25rem;
  color: var(--ink);
  text-decoration: none;
  transition: background-color var(--duration) var(--ease);
}
li a:hover {
  background: var(--signal-soft);
}
li a:hover .title {
  text-decoration: underline;
}
.number {
  font-size: 2rem;
  font-weight: 850;
  font-stretch: var(--stretch-display);
  line-height: 1;
  font-variant-numeric: tabular-nums;
}
.title {
  font-size: 1.125rem;
  font-weight: 600;
  line-height: 1.3;
}
.out {
  align-self: center;
  color: var(--ink-soft);
}
.note {
  margin: 1.25rem 0 0;
  color: var(--ink-soft);
  font-size: 0.875rem;
}

@media (max-width: 899px) {
  .coming {
    grid-template-columns: minmax(0, 1fr);
  }
  h1 {
    font-size: 4rem;
  }
  .summary {
    font-size: 1.125rem;
  }
  li a {
    grid-template-columns: 3.25rem minmax(0, 1fr) auto;
    gap: 0.75rem;
  }
  .number {
    font-size: 1.5rem;
  }
}
</style>
