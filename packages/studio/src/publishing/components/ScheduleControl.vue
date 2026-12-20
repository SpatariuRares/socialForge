<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { CalendarClock, CircleX, TriangleAlert } from 'lucide-vue-next'
import type { CalendarPost } from '../../../shared/calendar'
import { formatDay } from '../calendar/labels'

const props = defineProps<{
  post: CalendarPost
  /** ISO date of today, `YYYY-MM-DD`. */
  today: string
}>()
const emit = defineEmits<{ changed: [] }>()

/** A queued item that has not gone out can be unscheduled; an approved post not yet queued can be scheduled. */
const queued = computed(() => props.post.queueItem !== undefined && props.post.state !== 'published')
const schedulable = computed(() => !props.post.queueItem && props.post.state !== 'published' && props.post.readiness === 'approved')

const date = ref(props.post.date >= props.today ? props.post.date : props.today)
const time = ref(props.post.time ?? '')
const slots = ref<string[]>([])
const problems = ref<string[]>([])
const warnings = ref<string[]>([])
const checked = ref(false)
const busy = ref(false)
const done = ref('')

/** The slot as an ISO 8601 moment with this machine's offset on that day. */
const at = computed(() => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value) || !/^\d{2}:\d{2}$/.test(time.value)) return undefined
  const [year, month, day] = date.value.split('-').map(Number)
  const [hours, minutes] = time.value.split(':').map(Number)
  const offset = -new Date(year, month - 1, day, hours, minutes).getTimezoneOffset()
  if (offset === 0) return `${date.value}T${time.value}:00Z`
  const abs = Math.abs(offset)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.value}T${time.value}:00${offset > 0 ? '+' : '-'}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
})

const slotLabel = (slot: string) => `${formatDay(slot.slice(0, 10))}, ${slot.slice(11, 16)}`

async function send(path: string, body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const response = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { ok: response.ok, data: await response.json().catch(() => ({})) }
}

const list = (value: unknown) => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [])

async function loadSlots() {
  if (!schedulable.value || !/^\d{4}-\d{2}-\d{2}$/.test(date.value)) return
  try {
    const response = await fetch(`/api/schedule/slots?post=${encodeURIComponent(props.post.id)}&from=${date.value}`)
    slots.value = response.ok ? list((await response.json()).slots) : []
  } catch {
    slots.value = []
  }
}

async function check() {
  checked.value = false
  if (!schedulable.value || at.value === undefined) return
  const slot = at.value
  try {
    const { data } = await send('/api/schedule/check', { post: props.post.id, at: slot })
    if (slot !== at.value) return
    problems.value = list(data.problems)
    warnings.value = list(data.warnings)
    checked.value = true
  } catch {
    problems.value = ['Could not check the slot.']
    warnings.value = []
  }
}

function pick(slot: string) {
  date.value = slot.slice(0, 10)
  time.value = slot.slice(11, 16)
}

async function confirm() {
  if (at.value === undefined) return
  busy.value = true
  try {
    const { ok, data } = await send('/api/schedule', { post: props.post.id, at: at.value })
    problems.value = list(data.problems)
    warnings.value = list(data.warnings)
    if (ok) {
      done.value = `Scheduled for ${slotLabel(at.value)}.`
      emit('changed')
    }
  } catch {
    problems.value = ['Could not schedule the post.']
  } finally {
    busy.value = false
  }
}

async function unschedule() {
  busy.value = true
  try {
    const { ok, data } = await send('/api/unschedule', { item: props.post.queueItem })
    problems.value = list(data.problems)
    if (ok) {
      done.value = 'Unscheduled: the item left the queue.'
      emit('changed')
    }
  } catch {
    problems.value = ['Could not unschedule the item.']
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  loadSlots()
  check()
})
watch(date, loadSlots)
watch(at, check)
</script>

<template>
  <section v-if="queued || schedulable || done" class="schedule" aria-labelledby="schedule-title">
    <h3 id="schedule-title"><CalendarClock :size="15" aria-hidden="true" />{{ queued ? 'Queued' : 'Schedule' }}</h3>
    <p v-if="done" class="done" role="status">{{ done }}</p>
    <template v-else-if="queued">
      <p class="hint">In the publishing queue as <code>{{ post.queueItem }}</code>.</p>
      <button type="button" class="button unschedule" :disabled="busy" @click="unschedule">Unschedule</button>
    </template>
    <template v-else>
      <div class="fields">
        <label>Day <input v-model="date" type="date" :min="today" /></label>
        <label>Time <input v-model="time" type="time" /></label>
      </div>
      <div v-if="slots.length > 0" class="slots">
        <span class="hint">Free slots</span>
        <button v-for="slot in slots" :key="slot" type="button" class="button slot" @click="pick(slot)">{{ slotLabel(slot) }}</button>
      </div>
      <button type="button" class="button confirm" :disabled="busy || !checked || problems.length > 0" @click="confirm">
        Schedule{{ at ? ` for ${slotLabel(at)}` : '' }}
      </button>
    </template>
    <ul v-if="problems.length > 0" class="problems" aria-label="Problems">
      <li v-for="problem in problems" :key="problem"><CircleX :size="14" aria-hidden="true" />{{ problem }}</li>
    </ul>
    <ul v-if="warnings.length > 0 && !done" class="warnings" aria-label="Warnings">
      <li v-for="warning in warnings" :key="warning"><TriangleAlert :size="14" aria-hidden="true" />{{ warning }}</li>
    </ul>
  </section>
</template>

<style scoped>
.schedule {
  display: grid;
  gap: 0.6rem;
  padding: 0.85rem;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
  font-size: 0.875rem;
}
h3 {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  margin: 0;
  font-size: 0.9375rem;
  font-weight: 700;
}
.fields {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
}
label {
  display: grid;
  gap: 0.25rem;
  color: var(--color-muted-foreground);
  font-weight: 600;
}
input {
  min-height: 2.25rem;
  padding: 0 0.5rem;
  border: 1px solid var(--color-line-strong);
  border-radius: var(--radius-sm);
  font: inherit;
  color: var(--color-foreground);
}
.slots {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
}
.slot {
  min-height: 2rem;
  font-size: 0.8125rem;
}
.hint {
  margin: 0;
  color: var(--color-muted-foreground);
}
.confirm,
.unschedule {
  justify-self: start;
}
.problems,
.warnings {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.35rem;
}
.problems li,
.warnings li {
  display: flex;
  align-items: flex-start;
  gap: 0.4rem;
  line-height: 1.35;
}
.problems li {
  color: var(--color-destructive);
  font-weight: 600;
}
.warnings li {
  color: var(--color-accent-strong);
}
.problems svg,
.warnings svg {
  flex: none;
  margin-top: 0.1rem;
}
.done {
  margin: 0;
  color: var(--color-primary-strong);
  font-weight: 600;
}
code {
  font-family: inherit;
  font-size: 0.8125rem;
  padding: 0.05rem 0.3rem;
  border-radius: 4px;
  background: var(--color-muted);
}
</style>
