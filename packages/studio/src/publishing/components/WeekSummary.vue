<script setup lang="ts">
import { computed } from 'vue'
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
    <span class="period" aria-hidden="true">This week</span>
    <dl>
      <div>
        <dt>Done</dt>
        <dd>{{ done }}</dd>
      </div>
      <div>
        <dt>Planned</dt>
        <dd>{{ planned }}</dd>
      </div>
      <div v-if="signals">
        <dt>Target</dt>
        <dd>{{ signals.postsPerDay * 7 }}</dd>
      </div>
      <div v-if="signals" :class="{ short: reels < signals.reelQuota }">
        <dt>Reels</dt>
        <dd>{{ reels }}/{{ signals.reelQuota }}</dd>
      </div>
      <div class="until">
        <dt>Covered until</dt>
        <dd>{{ coveredUntil }}</dd>
      </div>
      <div v-if="emptyInHorizon" class="empty" :class="{ short: !emptyInHorizon.startsWith('0 ') }">
        <dt>Empty days</dt>
        <dd>{{ emptyInHorizon }}</dd>
      </div>
    </dl>
  </div>
</template>

<style scoped>
.week-summary,
dl {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.35rem 1.35rem;
  margin: 0;
}
.period {
  padding: 0.15rem 0.45rem;
  background: var(--ink);
  color: var(--on-ink);
  font-size: 0.6875rem;
  font-weight: 750;
  font-stretch: var(--stretch-label);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  align-self: center;
}
dl > div {
  display: inline-flex;
  align-items: baseline;
  gap: 0.4rem;
}
dt {
  color: var(--ink-soft);
  font-size: 0.6875rem;
  font-weight: 700;
  font-stretch: var(--stretch-label);
  letter-spacing: 0.07em;
  text-transform: uppercase;
}
dd {
  margin: 0;
  font-size: 1.375rem;
  font-weight: 850;
  font-stretch: var(--stretch-display);
  line-height: 1;
  font-variant-numeric: tabular-nums;
}
.until dd,
.empty dd {
  font-size: 1.125rem;
}
.short dd {
  color: var(--warn);
}
</style>
