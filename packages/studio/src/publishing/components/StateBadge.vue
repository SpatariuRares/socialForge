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
  gap: 0.25rem;
  width: fit-content;
  max-width: 100%;
  padding: 0.18rem 0.4rem;
  border-radius: 6px;
  font-size: 0.71875rem;
  font-weight: 600;
  line-height: 1.2;
  overflow-wrap: anywhere;
}
.is-draft { background: var(--sheet-sunk); color: var(--ink-soft); box-shadow: inset 0 0 0 1px var(--rule); }
.is-ready { background: var(--signal); color: var(--brand-strong); }
.is-queued { background: var(--queued-soft); color: var(--state-queued); }
.is-published { background: var(--published-soft); color: var(--state-published); }
.is-published-elsewhere { background: var(--sheet); color: var(--state-published); box-shadow: inset 0 0 0 1px currentColor; }
.is-failed { background: var(--alert-soft); color: var(--alert-ink); }
</style>
