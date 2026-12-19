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
  padding: 0.5rem 0.25rem;
  color: var(--color-primary-strong);
}
.count {
  font-size: 1rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.01em;
}
.count strong {
  font-size: 1.375rem;
  font-weight: 800;
}
.marks {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 3px;
  max-width: 3.5rem;
}
.mark {
  width: 8px;
  height: 8px;
  border-radius: 2px;
  box-shadow: inset 0 0 0 1.5px currentColor;
}
.mark.filled {
  background: currentColor;
}
.caption {
  font-size: 0.6875rem;
  font-weight: 600;
}
.below-quota {
  color: var(--color-accent-strong);
}
.past {
  color: var(--color-muted-foreground);
}
.compact {
  flex-direction: row;
  height: auto;
  padding: 0;
  gap: 0.5rem;
}
.compact .count strong {
  font-size: 1rem;
}
.compact .marks {
  max-width: none;
}
</style>
