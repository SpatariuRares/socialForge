<script setup lang="ts">
import { computed } from 'vue'
import { CalendarCheck2, CalendarDays, CalendarMinus2, CircleCheck, Clapperboard, Clock3, Target } from 'lucide-vue-next'
import type { CalendarPost, CalendarSignals } from '../../../shared/calendar'
import { formatDay } from '../calendar/labels'

const props = defineProps<{
  posts: CalendarPost[]
  signals?: CalendarSignals
  /** ISO date of today, `YYYY-MM-DD`. */
  today: string
}>()

/** ISO date `days` after `iso`, read as a calendar day. */
function addDays(iso: string, days: number): string {
  const [year, month, day] = iso.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}

/** The Monday and Sunday of the week of today. */
const week = computed(() => {
  const [year, month, day] = props.today.split('-').map(Number)
  const monday = addDays(props.today, -((new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7))
  return { monday, sunday: addDays(monday, 6) }
})

const thisWeek = computed(() => props.posts.filter((post) => post.date >= week.value.monday && post.date <= week.value.sunday))
const done = computed(() => thisWeek.value.filter((post) => post.state === 'published').length)
const planned = computed(() => thisWeek.value.length - done.value)
const reels = computed(() => props.signals?.weeklyReels.find((entry) => entry.week === week.value.monday)?.reels ?? 0)

/** A day, with its year only when it is not this year's. */
const shortDay = (iso: string) => (iso.slice(0, 4) === props.today.slice(0, 4) ? formatDay(iso).replace(/ \d{4}$/, '') : formatDay(iso))

const periodLabel = computed(() => {
  const { monday, sunday } = week.value
  const label = (day: string) => formatDay(day).split(' ').slice(1, 3).join(' ')
  return `${label(monday)} – ${label(sunday)}`
})

/** The last day from today on that holds a post (the server's `coveredUntil`, else from the posts). */
const coveredUntil = computed(() => {
  const last =
    props.signals?.coveredUntil ??
    props.posts
      .filter((post) => post.date >= props.today)
      .reduce<string | undefined>((latest, post) => (latest === undefined || post.date > latest ? post.date : latest), undefined)
  return last ? shortDay(last) : 'nothing planned'
})

/** The empty days from today to the end of the horizon, every month included. */
const emptyInHorizon = computed(() => {
  const end = props.signals?.horizonEnd
  if (!props.signals?.horizonDays || !end) return undefined
  const count = props.signals.emptyDays.filter((day) => day.date >= props.today && day.date <= end).length
  return `${count} until ${shortDay(end)}`
})
</script>

<template>
  <div class="week-summary" role="group" aria-label="This week">
    <div class="period">
      <CalendarDays :size="20" aria-hidden="true" />
      <div>This week<span>{{ periodLabel }}</span></div>
    </div>
    <dl>
      <div>
        <dt><CircleCheck :size="15" aria-hidden="true" />Done</dt>
        <dd>{{ done }}</dd>
      </div>
      <div>
        <dt><Clock3 :size="15" aria-hidden="true" />Planned</dt>
        <dd>{{ planned }}</dd>
      </div>
      <div v-if="signals">
        <dt><Target :size="15" aria-hidden="true" />Target</dt>
        <dd>{{ signals.postsPerDay * 7 }}</dd>
      </div>
      <div v-if="signals" :class="{ short: reels < signals.reelQuota }">
        <dt><Clapperboard :size="15" aria-hidden="true" />Reels</dt>
        <dd>{{ reels }}/{{ signals.reelQuota }}</dd>
      </div>
      <div class="until">
        <dt><CalendarCheck2 :size="15" aria-hidden="true" />Covered until</dt>
        <dd>{{ coveredUntil }}</dd>
      </div>
      <div v-if="emptyInHorizon" class="empty" :class="{ short: !emptyInHorizon.startsWith('0 ') }">
        <dt><CalendarMinus2 :size="15" aria-hidden="true" />Empty days</dt>
        <dd>{{ emptyInHorizon }}</dd>
      </div>
    </dl>
  </div>
</template>

<style scoped>
.week-summary {
  display: flex;
  align-items: center;
  min-width: 0;
  padding: 1.05rem 0;
  border: 1px solid var(--rule);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
  background: var(--sheet);
}
.period, dt {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}
.period {
  padding: 0 clamp(0.9rem, 1.6vw, 2rem);
  gap: 0.7rem;
  font-size: 0.9375rem;
  line-height: 1.5;
  font-weight: 650;
}
.period svg {
  background: var(--signal-soft);
  color: var(--brand);
  box-sizing: content-box;
  padding: 0.65rem;
  border-radius: 12px;
}
.period span, dt {
  font-size: 0.8125rem;
  color: var(--ink-soft);
  font-weight: 500;
}
.period span { display: block; }
dl {
  margin: 0;
  display: flex;
  align-items: stretch;
  flex: 1;
}
dl > div {
  padding: 0 clamp(0.75rem, 1.5vw, 2rem);
  border-left: 1px solid var(--rule);
  flex: 1 1 auto;
  display: grid;
  align-content: space-between;
  gap: 0.3rem;
}
dt svg { color: var(--ink-faint); }
dl > :first-child svg { color: var(--state-published); }
dl > :nth-child(2) svg { color: var(--brand); }
dd {
  margin: 0;
  font-size: 1.35rem;
  font-weight: 650;
  letter-spacing: -0.035em;
  font-variant-numeric: tabular-nums;
  line-height: 1.15;
}
.until dd, .empty dd {
  font-size: 1rem;
  letter-spacing: -0.015em;
  line-height: 1.45;
}
.short dd, .short svg { color: var(--warn); }
@media (max-width: 1250px) {
  .period svg { display: none; }
}
@media (max-width: 899px) {
  .week-summary { display: block; padding: 0.9rem 1rem; }
  .period { padding: 0; margin-bottom: 0.65rem; }
  .period div { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.5rem; }
  dl { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0.8rem; }
  dl > div { border: 0; padding: 0; gap: 0.1rem; align-content: start; }
  .until, .empty { grid-column: span 2; }
  .until dd, .empty dd { font-size: 0.875rem; }
  dd { font-size: 1.125rem; }
}
@media (max-width: 479px) {
  .week-summary { padding: 0.8rem; }
  dt svg { display: none; }
  dt { font-size: 0.75rem; }
  dl { gap: 0.55rem 0.35rem; }
}
</style>
