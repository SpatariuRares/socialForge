<script setup lang="ts">
import { computed, ref } from 'vue'
import { dayRefusal, type PlanOffers } from '../../../shared/postOffers'
import { savePlan, type PlanResult } from '../calendar/plan'

const props = defineProps<{
  id: string
  date?: string
  /** The date offered when the post has none yet: the day it was opened from. */
  suggested?: string
  /** Today: the first day the date can be set to. */
  today?: string
  current: 'draft' | 'approved'
  /** Nothing is rendered: the post shows as Draft, so the content's own state is named. */
  unrendered?: boolean
  /** What the post or candidate offers: only those changes are shown. */
  offers?: PlanOffers
}>()
const emit = defineEmits<{ changed: [result: PlanResult] }>()
const saving = ref(false)
const error = ref('')
const targetDate = ref(props.date ?? props.suggested ?? '')
const movable = computed(() => props.offers?.move.ok === true && props.offers.move.by === 'plan')
/** Approve and Return to draft are one control, the one the current state offers. */
const status = computed(() => props.offers?.approve.ok || props.offers?.returnToDraft.ok)
const canSaveDate = computed(() => targetDate.value && targetDate.value !== props.date && !(props.today && dayRefusal(targetDate.value, props.today)))

async function save(change: { date: string | null } | { readiness: 'draft' | 'approved' }) {
  if (saving.value) return
  saving.value = true
  error.value = ''
  try {
    emit('changed', await savePlan(props, change))
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Could not save this change.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section v-if="movable || status || offers?.unplan?.ok" class="plan-controls" aria-label="Editorial planning">
    <form v-if="movable" class="date-control" @submit.prevent="canSaveDate && save({ date: targetDate })">
      <label for="plan-date">{{ date ? 'Move to date' : 'Add to calendar' }}</label>
      <input id="plan-date" v-model="targetDate" type="date" :min="today" required :disabled="saving" />
      <button type="submit" class="button" :disabled="saving || !targetDate || targetDate === date">
        {{ date ? 'Move' : 'Add' }}
      </button>
    </form>
    <div v-if="status" class="status-control">
      <span>{{ current === 'draft' ? 'When the content is done' : unrendered ? 'Approved, but nothing is rendered yet' : 'If the content needs changes' }}</span>
      <button type="button" :class="['button', { primary: current === 'draft' }]" :disabled="saving" @click="save({ readiness: current === 'draft' ? 'approved' : 'draft' })">
        {{ current === 'draft' ? 'Approve' : unrendered ? 'Move content back to drafts' : 'Return to draft' }}
      </button>
    </div>
    <div v-if="offers?.unplan?.ok" class="status-control unplan-control">
      <span>Not for this day after all</span>
      <button type="button" class="button unplan" :disabled="saving" @click="save({ date: null })">Remove from calendar</button>
    </div>
    <p v-if="saving" class="plan-message" role="status">Saving…</p>
    <p v-if="error" class="plan-error" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
.plan-controls {
  display: grid;
  gap: .6rem;
  padding: .75rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-md);
  background: var(--sheet);
  font-size: 0.875rem;
  font-weight: 600;
}
.date-control {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 0.5rem;
}
.date-control label { grid-column: 1 / -1; }
.status-control {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}
.date-control + .status-control, .status-control + .unplan-control {
  padding-top: 0.875rem;
  border-top: 1px solid var(--rule);
}
.date-control input {
  min-width: 0;
  min-height: 2.5rem;
  padding: 0.375rem 0.5rem;
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  background: var(--sheet);
  color: inherit;
  font: inherit;
  border-color: var(--rule);
}
.button {
  min-height: 2.5rem;
  border-radius: var(--radius-sm);
}
.plan-message, .plan-error { margin: 0; font-size: 0.8125rem; }
.plan-error { color: var(--alert-ink); }
</style>
