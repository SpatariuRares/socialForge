<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { CalendarClock, CircleX, TriangleAlert } from 'lucide-vue-next'
import type { CalendarPost } from '../../../shared/calendar'
import type { PostMedia } from '../../../shared/postMedia'
import type { PublishingOptions } from '../../../shared/publishingOptions'
import PublishingOptionsEditor from './PublishingOptionsEditor.vue'
import { formatDay } from '../calendar/labels'
import { api, profileSettingsUrl } from '../../shell/profile'
import { loadDraftOptions, saveDraftOptions } from '../calendar/draftOptions'
import { moveQueuedItem } from '../calendar/queueMove'

const props = withDefaults(defineProps<{
  post: CalendarPost
  /** ISO date of today, `YYYY-MM-DD`. */
  today: string
  /** The time proposed for a post not yet queued: the first suggested slot. */
  defaultTime?: string
  /** The post's media, for the slides the publishing options name. */
  media?: PostMedia
  /**
   * Whether a queue is connected. Without one the day, the time and the
   * publishing options can still be prepared; only Publish waits for it.
   */
  connected?: boolean
}>(), { connected: true })
const emit = defineEmits<{ changed: [] }>()

/** A queued item that has not gone out can be unscheduled; an approved post not yet queued can be scheduled. */
const queued = computed(() => props.post.queueItem !== undefined && props.post.state !== 'published')
const schedulable = computed(() => !props.post.queueItem && props.post.state !== 'published' && props.post.readiness === 'approved')

const date = ref(props.post.date >= props.today ? props.post.date : props.today)
const time = ref(props.post.time ?? props.defaultTime ?? '')
const slots = ref<string[]>([])
const problems = ref<string[]>([])
const warnings = ref<string[]>([])
const checked = ref(false)
const busy = ref(false)
const done = ref('')
/** The publishing options the owner set; undefined when none. Kept in this browser until the post is scheduled. */
const options = ref<PublishingOptions | undefined>(schedulable.value ? loadDraftOptions(props.post) : undefined)
watch(options, (value) => {
  if (schedulable.value && !done.value) saveDraftOptions(props.post, value)
}, { deep: true })

/** The slot as a day and a time: the server writes it with the offset of the profile's time zone on that day. */
const at = computed(() =>
  /^\d{4}-\d{2}-\d{2}$/.test(date.value) && /^\d{2}:\d{2}$/.test(time.value) ? { day: date.value, time: time.value } : undefined,
)
/** A queued item moves only to a slot other than its own. */
const moveTarget = computed(() => (at.value && (date.value !== props.post.date || time.value !== props.post.time) ? at.value : undefined))

const slotLabel = (slot: { day: string; time: string }) => `${formatDay(slot.day)}, ${slot.time}`
/** A slot the server suggested (an ISO 8601 moment), as the day and time it is written with. */
const slotOf = (moment: string) => ({ day: moment.slice(0, 10), time: moment.slice(11, 16) })

async function send(path: string, body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const response = await fetch(api(path), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { ok: response.ok, data: await response.json().catch(() => ({})) }
}

const list = (value: unknown) => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [])

async function loadSlots() {
  if (!props.connected || !schedulable.value || !/^\d{4}-\d{2}-\d{2}$/.test(date.value)) return
  try {
    const response = await fetch(api(`/api/schedule/slots?post=${encodeURIComponent(props.post.id)}&from=${date.value}`))
    slots.value = response.ok ? list((await response.json()).slots) : []
  } catch {
    slots.value = []
  }
}

async function check() {
  checked.value = false
  if (!props.connected || !schedulable.value || at.value === undefined) return
  const slot = at.value
  try {
    const { data } = await send('/api/schedule/check', { post: props.post.id, ...slot })
    if (slot !== at.value) return
    problems.value = list(data.problems)
    warnings.value = list(data.warnings)
    checked.value = true
  } catch {
    problems.value = ['Could not check the slot.']
    warnings.value = []
  }
}

function pick(moment: string) {
  const slot = slotOf(moment)
  date.value = slot.day
  time.value = slot.time
}

async function confirm() {
  if (at.value === undefined) return
  busy.value = true
  try {
    const { ok, data } = await send('/api/schedule', { post: props.post.id, ...at.value, ...(options.value && { options: options.value }) })
    problems.value = list(data.problems)
    warnings.value = list(data.warnings)
    if (ok) {
      saveDraftOptions(props.post, undefined)
      done.value = `Queued for ${slotLabel(at.value)}.`
      emit('changed')
    }
  } catch {
    problems.value = ['Could not schedule the post.']
  } finally {
    busy.value = false
  }
}

/** Unschedule and schedule again as one action; the server runs the checks first and the item stays when they fail. */
async function move() {
  const target = moveTarget.value
  if (!target || !props.post.queueItem) return
  busy.value = true
  try {
    const result = await moveQueuedItem(props.post.queueItem, target)
    problems.value = result.problems
    warnings.value = result.warnings
    if (result.moved) {
      done.value = `Moved to ${slotLabel(target)}.`
      emit('changed')
    }
  } catch {
    problems.value = ['Could not move the item.']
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
    <h3 id="schedule-title"><CalendarClock :size="15" aria-hidden="true" />{{ queued ? 'Queued' : 'Publish' }}</h3>
    <p v-if="done" class="done" role="status">{{ done }}</p>
    <template v-else-if="queued">
      <p class="hint">In the publishing queue as <code>{{ post.queueItem }}</code>.</p>
      <div class="fields">
        <label>Day <input v-model="date" type="date" :min="today" /></label>
        <label>Time <input v-model="time" type="time" /></label>
      </div>
      <button type="button" class="button move" :disabled="busy || !moveTarget" @click="move">
        Move{{ moveTarget ? ` to ${slotLabel(moveTarget)}` : '' }}
      </button>
      <button type="button" class="button unschedule" :disabled="busy" @click="unschedule">Unschedule</button>
    </template>
    <template v-else>
      <div class="fields">
        <label>Day <input v-model="date" type="date" :min="today" /></label>
        <label>Time <input v-model="time" type="time" /></label>
      </div>
      <div v-if="slots.length > 0" class="slots">
        <span class="hint">Free slots</span>
        <button v-for="slot in slots" :key="slot" type="button" class="button slot" @click="pick(slot)">{{ slotLabel(slotOf(slot)) }}</button>
      </div>
      <PublishingOptionsEditor v-model="options" :format="post.kind" :media="media" />
      <button type="button" class="button primary confirm" :disabled="!connected || busy || !checked || problems.length > 0" @click="confirm">
        Publish{{ at ? ` on ${slotLabel(at)}` : '' }}
      </button>
      <p v-if="!connected" class="publish-blocked">Publish needs the queue: <a :href="profileSettingsUrl()">Connect the queue in Settings</a>.</p>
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
  gap: .75rem;
  padding: 1rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-md);
  font-size: 0.875rem;
  border-color: var(--rule);
  background: var(--sheet);
}
h3 {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  margin: 0;
  font-size: 0.9375rem;
  font-weight: 650;
}
.fields {
  display: flex;
  flex-wrap: wrap;
  gap: .75rem;
}
label {
  display: grid;
  gap: .375rem;
  color: var(--ink-soft);
  font-weight: 600;
  min-width: min(100%, 8rem);
  flex: 1;
}
input {
  min-height: 2.625rem;
  padding: .5rem .65rem;
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  font: inherit;
  color: var(--ink);
  width: 100%;
  min-width: 0;
  border-color: var(--rule);
  background: var(--sheet);
}
.slots {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
}
.slot {
  min-height: 2.5rem;
  font-size: 0.8125rem;
  border-radius: var(--radius-sm);
}
.hint {
  margin: 0;
  color: var(--ink-soft);
}
.publish-blocked {
  margin: 0;
  color: var(--ink-soft);
  font-size: 0.8125rem;
}
.publish-blocked a {
  color: var(--ink);
  font-weight: 650;
  text-underline-offset: 0.2em;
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
  color: var(--alert);
  font-weight: 600;
}
.warnings li {
  color: var(--warn);
}
.problems svg,
.warnings svg {
  flex: none;
  margin-top: 0.1rem;
}
.done {
  margin: 0;
  color: var(--ink);
  font-weight: 600;
}
code {
  font-family: inherit;
  font-size: 0.8125rem;
  padding: 0.05rem 0.3rem;
  border-radius: 2px;
  background: var(--sheet-sunk);
}

.confirm, .unschedule {
  min-height: 2.75rem;
  border-radius: var(--radius-sm);
}
</style>
