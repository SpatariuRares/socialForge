<script setup lang="ts">
import { POST_STATE_NAMES, type PostState } from '../../../shared/postStates'
import StateIcon from './StateIcon.vue'

/** The badge of a post state, the same on the chips, in the details and in the legend. */
defineProps<{ state: PostState; size?: number }>()
</script>

<template>
  <span :class="['state', `is-${state}`]"><StateIcon :state="state" :size="size" /><span class="state-label">{{ POST_STATE_NAMES[state] }}</span></span>
</template>

<style scoped>
.state {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  padding: 0.05rem 0.35rem 0.05rem 0.25rem;
  border-radius: 2px;
  font-size: 0.625rem;
  font-weight: 750;
  font-stretch: var(--stretch-label);
  letter-spacing: 0.06em;
  text-transform: uppercase;
  white-space: nowrap;
}
/* Draft and Ready are planned: an outline, faint while the content is made, ink once approved. */
.is-draft {
  color: var(--ink-soft);
  box-shadow: inset 0 0 0 1px var(--rule-strong);
}
.is-ready {
  color: var(--ink);
  box-shadow: inset 0 0 0 1.5px var(--ink);
}
.is-queued {
  background: var(--state-queued);
  color: #fff;
}
.is-published {
  background: var(--state-published);
  color: var(--on-ink);
}
/* Out on Instagram too, without Studio: the ink badge as an outline on a sunk sheet. */
.is-published-elsewhere {
  background: var(--sheet-sunk);
  color: var(--ink);
  box-shadow: inset 0 0 0 1.5px var(--ink);
}
.is-failed {
  background: var(--alert);
  color: #fff;
}
</style>
