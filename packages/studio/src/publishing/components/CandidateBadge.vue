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
  padding: 0 0.35rem;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: var(--color-muted);
  color: var(--color-foreground);
  font-size: 0.625rem;
  font-weight: 700;
  line-height: 1.5;
  text-transform: uppercase;
  letter-spacing: 0.03em;
}
.badge[data-maturity='approved'] {
  border-color: var(--color-primary);
  background: var(--color-primary);
  color: var(--color-on-primary);
}
.badge[data-maturity='brief-ready'] {
  border-color: var(--color-primary);
  background: var(--color-card);
}
.badge[data-maturity='draft'] {
  border-style: dashed;
  color: var(--color-muted-foreground);
}
</style>
