<script setup lang="ts">
import { computed } from 'vue'
import { candidateMaturity, type Candidate } from '../../../shared/calendar'
import { maturityLabels } from '../calendar/labels'

const props = defineProps<{ candidate: Candidate }>()
const maturity = computed(() => candidateMaturity(props.candidate))
</script>

<template>
  <span class="badge" :data-maturity="maturity">{{ maturityLabels[maturity] }}</span>
</template>

<style scoped>
.badge {
  display: inline-block;
  width: fit-content;
  padding: .15rem .5rem;
  border: 1px solid var(--rule);
  border-radius: 999px;
  background: var(--sheet-sunk);
  color: var(--ink);
  font-size: .6875rem;
  font-weight: 650;
  line-height: 1.5;
  text-transform: none;
  letter-spacing: 0;
}
.badge[data-maturity='approved'] {
  border-color: var(--brand);
  background: var(--signal-soft);
  color: var(--brand-strong);
}
.badge[data-maturity='brief-ready'] {
  border-color: var(--rule);
  background: var(--sheet);
}
.badge[data-maturity='draft'] {
  border-style: dashed;
  color: var(--ink-soft);
}
</style>
