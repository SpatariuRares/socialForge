<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  reels: number
  quota: number
  compact?: boolean
  /** A week already over: shown neutral, since nothing can be added to it. */
  past?: boolean
  /** The week of today: the only one tinted when below the quota, since a future week has time left. */
  current?: boolean
}>()

/** One mark per reel, and an empty mark for each reel still missing to the quota. */
const marks = computed(() => {
  const total = Math.max(props.reels, props.quota)
  return Array.from({ length: Math.min(total, 7) }, (_, index) => index < props.reels)
})
const short = computed(() => props.reels < props.quota)
const below = computed(() => short.value && props.current)
const caption = computed(() => (!short.value ? 'on target' : props.past ? 'past week' : `${props.quota - props.reels} to go`))
const label = computed(() => `Reels this week: ${props.reels} / ${props.quota}`)
</script>

<template>
  <div class="week-reels" :class="{ 'below-quota': below, past, compact }" role="img" :aria-label="label" :title="label">
    <span class="count"><strong>{{ reels }}</strong>/{{ quota }}</span>
    <span class="marks">
      <span v-for="(filled, index) in marks" :key="index" class="mark" :class="{ filled }" />
    </span>
    <span v-if="!compact" class="caption">{{ caption }}</span>
  </div>
</template>

<style scoped>
.week-reels {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  height: 100%;
  padding: 0.45rem 0.2rem;
  color: var(--brand-strong);
}
.count {
  font-size: 0.8125rem;
  font-weight: 550;
  font-variant-numeric: tabular-nums;
}
.count strong { font-weight: 650; font-size: 1rem; }
.marks {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 3px;
  max-width: 3rem;
}
.mark {
  width: 0.7rem;
  height: 4px;
  border-radius: 4px;
  background: var(--rule-strong);
}
.mark.filled { background: currentColor; }
.caption { font-size: 0.6875rem; text-align: center; }
.below-quota { color: var(--warn); }
.past { color: var(--ink-faint); }
.compact {
  flex-direction: row;
  height: auto;
  padding: 0;
  gap: 0.5rem;
}
.compact .count strong { font-size: 0.8125rem; }
</style>
