<script setup lang="ts">
import { computed } from 'vue'
import type { Candidate, CalendarPost, CalendarSignals, DateSource, DayCandidates, SameThemePair } from '../../shared/calendar'
import { monthGrid } from '../calendar/monthGrid'

/** How each source that can give a post its date is named on the calendar. */
const dateSourceLabels: Record<DateSource, string> = {
  publication: 'publication.json',
  instagram: 'Instagram',
  queue: 'queue',
  folder: 'folder name',
}

function alsoInTitle(post: CalendarPost): string {
  const others = (post.alsoIn ?? []).map((entry) => `${dateSourceLabels[entry.dateSource]} (${entry.cf})`)
  return others.length === 0 ? 'The source of this date' : `The source of this date; also in ${others.join(', ')}`
}

const props = withDefaults(
  defineProps<{
    year: number
    /** 1-12 */
    month: number
    /** ISO date of today, `YYYY-MM-DD`. */
    today: string
    posts?: CalendarPost[]
    /** Planning signals from the server; none are shown without them. */
    signals?: CalendarSignals
    /** Same-theme pairs to flag on their posts. */
    sameTheme?: SameThemePair[]
    /** Undated posts listed under each empty day; none are shown without them. */
    candidates?: DayCandidates[]
  }>(),
  { posts: () => [], sameTheme: () => [] },
)

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const title = computed(() =>
  new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(props.year, props.month - 1, 1)),
  ),
)

const weeks = computed(() => monthGrid(props.year, props.month))

const postsByDate = computed(() => {
  const byDate = new Map<string, CalendarPost[]>()
  for (const post of props.posts) {
    const day = byDate.get(post.date)
    if (day) day.push(post)
    else byDate.set(post.date, [post])
  }
  return byDate
})

const sameThemeFlags = computed(() => {
  const names = new Map(props.posts.map((post) => [post.id, post.name]))
  const apart = (days: number) => (days === 0 ? 'on the same day' : days === 1 ? '1 day apart' : `${days} days apart`)
  const flags = new Map<string, string[]>()
  for (const pair of props.sameTheme) {
    pair.posts.forEach((id, index) => {
      const other = names.get(pair.posts[1 - index]) ?? pair.posts[1 - index]
      const flag = `Same theme "${pair.theme}" as ${other}, ${apart(pair.days)}`
      flags.set(id, [...(flags.get(id) ?? []), flag])
    })
  }
  return flags
})

const emptyDays = computed(() => new Map(props.signals?.emptyDays.map((day) => [day.date, day.count])))

const reelsByWeek = computed(() => new Map(props.signals?.weeklyReels.map((week) => [week.week, week.reels])))

const candidatesByDate = computed(() => new Map(props.candidates?.map((day) => [day.date, day.candidates])))

function candidateMeta(candidate: Candidate): string {
  const origin =
    candidate.origin === 'brief'
      ? candidate.briefStatus === 'in-progress'
        ? 'brief in progress'
        : 'brief'
      : candidate.origin === 'plan'
        ? 'plan'
        : candidate.state === 'approved'
          ? 'approved'
          : 'draft'
  const parts = [origin]
  if (candidate.formats?.length) parts.push(candidate.formats.join(', '))
  if (candidate.blockedBy?.length) parts.push(`blocked by ${candidate.blockedBy.join(', ')}`)
  return parts.join(' · ')
}

function emptyNote(count: number): string {
  return count === 0 ? 'No post' : `${count} of ${props.signals?.postsPerDay} posts`
}

const postsInMonth = computed(() => {
  const prefix = `${props.year}-${String(props.month).padStart(2, '0')}-`
  return props.posts.filter((post) => post.date.startsWith(prefix))
})
</script>

<template>
  <section class="calendar">
    <h1>{{ title }}</h1>
    <div role="grid" class="grid" :aria-label="title">
      <div role="row" class="row">
        <div v-for="weekday in weekdays" :key="weekday" role="columnheader" class="weekday">
          {{ weekday }}
        </div>
      </div>
      <template v-for="week in weeks" :key="week[0].date">
        <div role="row" class="row">
          <div
            v-for="day in week"
            :key="day.date"
            role="gridcell"
            class="day"
            :class="{ outside: !day.inMonth, today: day.date === today, 'empty-day': emptyDays.has(day.date) }"
            :data-date="day.date"
            :aria-current="day.date === today ? 'date' : undefined"
          >
            <span class="number">{{ day.day }}</span>
            <span v-if="emptyDays.has(day.date)" class="empty-note">{{ emptyNote(emptyDays.get(day.date)!) }}</span>
            <template v-if="emptyDays.has(day.date) && candidatesByDate.has(day.date)">
              <details v-if="candidatesByDate.get(day.date)!.length > 0" class="candidates">
                <summary>Candidates ({{ candidatesByDate.get(day.date)!.length }})</summary>
                <ul>
                  <li v-for="candidate in candidatesByDate.get(day.date)" :key="candidate.id" :title="candidate.hook ?? candidate.cf">
                    <span class="name">{{ candidate.name }}</span>
                    <span class="meta">{{ candidateMeta(candidate) }}</span>
                  </li>
                </ul>
              </details>
              <span v-else class="no-candidates">No undated draft</span>
            </template>
            <ul v-if="postsByDate.has(day.date)" class="posts">
              <li
                v-for="post in postsByDate.get(day.date)"
                :key="post.id"
                :title="post.cf"
                :class="['post', post.state, { 'same-theme': sameThemeFlags.has(post.id), 'off-plan': post.offPlan }]"
              >
                <span class="name">{{ post.name }}</span>
                <span class="meta">
                  <span v-if="post.time" class="time">{{ post.time }}</span>
                  <span class="format">{{ post.kind }}</span>
                  <span class="state">{{ post.state }}</span>
                  <span v-if="post.offPlan" class="off-plan" title="Found only on Instagram: no known post matches it">off-plan</span>
                </span>
                <template v-if="post.published">
                  <a v-if="post.published.permalink" class="media" :href="post.published.permalink" target="_blank" rel="noopener noreferrer">media {{ post.published.media }}</a>
                  <span v-else class="media">media {{ post.published.media }}</span>
                </template>
                <span v-if="post.dateSource" class="date-source" :title="alsoInTitle(post)">date: {{ dateSourceLabels[post.dateSource] }}</span>
                <span v-for="flag in sameThemeFlags.get(post.id)" :key="flag" class="signal">{{ flag }}</span>
              </li>
            </ul>
          </div>
        </div>
        <div
          v-if="signals"
          class="week-reels"
          :class="{ 'below-quota': (reelsByWeek.get(week[0].date) ?? 0) < signals.reelQuota }"
        >
          Reels this week: {{ reelsByWeek.get(week[0].date) ?? 0 }} / {{ signals.reelQuota }}
        </div>
      </template>
    </div>
    <p v-if="postsInMonth.length === 0" class="empty">No posts in this month.</p>
  </section>
</template>

<style scoped>
.calendar {
  max-width: 960px;
  margin: 0 auto;
  padding: 1.5rem;
}
h1 {
  font-size: 1.5rem;
  font-weight: 600;
  margin: 0 0 1rem;
}
.grid {
  display: grid;
  gap: 1px;
  background: #d9d9de;
  border: 1px solid #d9d9de;
}
.row {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 1px;
}
.weekday {
  background: #f4f4f6;
  padding: 0.5rem;
  font-size: 0.8rem;
  font-weight: 600;
  text-transform: uppercase;
  color: #55555f;
}
.day {
  background: #fff;
  min-height: 6rem;
  padding: 0.5rem;
}
.day.outside {
  background: #fafafb;
  color: #a0a0aa;
}
.day.today .number {
  display: inline-block;
  min-width: 1.6rem;
  padding: 0.1rem 0.3rem;
  border-radius: 999px;
  background: #2f5bea;
  color: #fff;
  text-align: center;
}
.posts {
  list-style: none;
  margin: 0.4rem 0 0;
  padding: 0;
  display: grid;
  gap: 0.3rem;
}
.post {
  padding: 0.25rem 0.4rem;
  border-left: 3px solid #2f5bea;
  background: #eef2fd;
  font-size: 0.8rem;
  line-height: 1.25;
}
.post.published {
  border-left-color: #1f8a4c;
  background: #eaf6ef;
}
.post.off-plan {
  border-left-style: dashed;
  border-left-color: #b4570b;
  background: #fdf3e8;
}
.post .off-plan {
  font-weight: 600;
  color: #b4570b;
}
.post .name {
  display: block;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.post .time {
  font-variant-numeric: tabular-nums;
}
.post .media {
  display: block;
  font-size: 0.7rem;
  color: #1f6a3c;
  overflow-wrap: anywhere;
}
.post .date-source {
  display: block;
  font-size: 0.7rem;
  color: #55555f;
}
.post .meta {
  display: flex;
  gap: 0.4rem;
  color: #55555f;
}
.post.same-theme {
  border-left-color: #c2410c;
}
.post .signal {
  display: block;
  margin-top: 0.2rem;
  color: #9a3412;
  font-size: 0.75rem;
}
.day.empty-day {
  background: #fff8e6;
  box-shadow: inset 0 0 0 2px #e8b84a;
}
.empty-note {
  display: block;
  margin-top: 0.2rem;
  font-size: 0.75rem;
  color: #8a5a00;
}
.candidates {
  margin-top: 0.3rem;
  font-size: 0.75rem;
}
.candidates summary {
  cursor: pointer;
  color: #8a5a00;
}
.candidates ul {
  list-style: none;
  margin: 0.3rem 0 0;
  padding: 0;
  display: grid;
  gap: 0.25rem;
}
.candidates li {
  padding: 0.2rem 0.35rem;
  border-left: 3px dashed #e8b84a;
  background: #fff;
  line-height: 1.25;
}
.candidates .name {
  display: block;
  overflow-wrap: anywhere;
}
.candidates .meta,
.no-candidates {
  display: block;
  color: #55555f;
  font-size: 0.7rem;
}
.week-reels {
  background: #f4f4f6;
  padding: 0.2rem 0.5rem;
  font-size: 0.75rem;
  color: #55555f;
  text-align: right;
}
.week-reels.below-quota {
  color: #8a5a00;
}
.empty {
  margin-top: 1rem;
  color: #55555f;
}
</style>
