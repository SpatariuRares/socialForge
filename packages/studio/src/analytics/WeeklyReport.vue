<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, CircleAlert, Copy } from 'lucide-vue-next'
import type { AnalyticsFormat, AnalyticsProblem } from '../../shared/analytics'
import { MIN_BASELINE, noMedianWarning, showMetric, showRatio, WEEKLY_METRICS, withoutMedian, type WeeklyMetric, type WeeklyReport } from '../../shared/weeklyReport'
import { api } from '../shell/profile'
import FormatIcon from '../publishing/components/FormatIcon.vue'

/**
 * The weekly report of the open profile, from `GET /api/analytics/week`:
 * each post of one week beside the account's median, the week before and
 * after one click away, and the brief that hands the week to an AI model.
 */
interface WeekAnswer {
  configured: boolean
  reason?: string
  report: WeeklyReport
  brief: string
  problems: AnalyticsProblem[]
}

const answer = ref<WeekAnswer>()
/** Why the week asked for did not load; the arrows stay, to try another. */
const failed = ref<string>()
/** Why the brief was not copied; the report stays shown. */
const copyFailed = ref<string>()
const copied = ref(false)
/** The Monday of the week shown or asked for last, so the arrows move from it even after a failed load. */
const current = ref<string>()

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const dayMonth = (day: string) => `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`
const title = computed(() => {
  const start = current.value ?? answer.value?.report.week.start
  if (!start) return ''
  const [year, month, day] = start.split('-').map(Number)
  const end = new Date(Date.UTC(year, month - 1, day + 6, 12)).toISOString().slice(0, 10)
  return `${dayMonth(start)} – ${dayMonth(end)} ${end.slice(0, 4)}`
})

/** The Monday `weeks` weeks away from the week shown. */
function shifted(weeks: number): string | undefined {
  const start = current.value ?? answer.value?.report.week.start
  if (!start) return undefined
  const [year, month, day] = start.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day + 7 * weeks, 12)).toISOString().slice(0, 10)
}

const missing = computed(() => (answer.value ? withoutMedian(answer.value.report) : 0))

const plural: Record<AnalyticsFormat, string> = { reel: 'reels', carousel: 'carousels', image: 'images' }
const basis = (format: AnalyticsFormat, day: number, baseline: number) =>
  baseline >= MIN_BASELINE ? `Day ${day} · ${baseline} earlier ${plural[format]} read that day` : `Day ${day} · ${baseline} earlier ${plural[format]}, a median needs ${MIN_BASELINE}`

/** Above, below or about the account's usual: within 10% reads as usual. */
function tone(metric: WeeklyMetric): string {
  if (metric.ratio === undefined) return 'none'
  return metric.ratio >= 1.1 ? 'above' : metric.ratio <= 0.9 ? 'below' : 'usual'
}

async function load(week?: string) {
  failed.value = undefined
  copyFailed.value = undefined
  copied.value = false
  if (week) current.value = week
  try {
    const response = await fetch(api(week ? `/api/analytics/week?week=${week}` : '/api/analytics/week'))
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error ?? `status ${response.status}`)
    answer.value = (await response.json()) as WeekAnswer
    current.value = answer.value.report.week.start
  } catch (error) {
    failed.value = (error as Error).message
  }
}

async function copyBrief() {
  if (!answer.value) return
  try {
    await navigator.clipboard.writeText(answer.value.brief)
    copied.value = true
    copyFailed.value = undefined
  } catch (error) {
    copyFailed.value = (error as Error).message
  }
}

onMounted(() => load())
</script>

<template>
  <section class="weekly" aria-labelledby="weekly-title">
    <section v-if="answer && !answer.configured" class="empty">
      <h2 id="weekly-title">No posts to read yet</h2>
      <p>{{ answer.reason }}</p>
    </section>
    <template v-else-if="answer">
      <header class="bar">
        <div class="week">
          <button type="button" class="button icon" aria-label="Previous week" @click="load(shifted(-1))"><ChevronLeft :size="16" aria-hidden="true" /></button>
          <h2 id="weekly-title">{{ title }}</h2>
          <button type="button" class="button icon" aria-label="Next week" @click="load(shifted(1))"><ChevronRight :size="16" aria-hidden="true" /></button>
        </div>
        <button type="button" class="button copy-brief" :disabled="!!failed" @click="copyBrief">
          <Check v-if="copied" :size="16" aria-hidden="true" /><Copy v-else :size="16" aria-hidden="true" />{{ copied ? 'Copied: paste it to your AI model' : 'Copy for AI' }}
        </button>
      </header>
      <p v-if="failed" role="alert" class="notice alert"><CircleAlert :size="16" aria-hidden="true" />This week cannot be loaded: {{ failed }}.</p>
      <p v-if="copyFailed" role="alert" class="notice alert"><CircleAlert :size="16" aria-hidden="true" />The brief was not copied: {{ copyFailed }}.</p>
      <template v-if="!failed">
      <p class="summary">Each post beside the median of the earlier posts of its format, read on the same day after publishing.</p>
      <p v-if="missing" role="status" class="notice warn no-median">
        <CircleAlert :size="16" aria-hidden="true" />{{ noMedianWarning(missing) }} Until then, read those numbers alone.
      </p>

      <p v-if="answer.report.rows.length === 0" class="empty">No post of this week has a reading yet.</p>
      <ul v-else class="rows">
        <li v-for="row in answer.report.rows" :key="`${row.path}#${row.format}`" class="row" :data-post="row.path">
          <div class="head">
            <span class="format" :class="row.format"><FormatIcon :kind="row.format" /><span class="visually-hidden">{{ row.format }}</span></span>
            <a v-if="row.permalink" :href="row.permalink" target="_blank" rel="noopener" :title="row.path">{{ row.hook || row.path }}<ArrowUpRight :size="12" aria-hidden="true" /></a>
            <span v-else :title="row.path">{{ row.hook || row.path }}</span>
            <small>{{ basis(row.format, row.day, row.baseline) }}</small>
          </div>
          <dl class="metrics">
            <template v-for="metric in WEEKLY_METRICS" :key="metric.key">
              <div v-if="row.metrics[metric.key]" class="metric" :class="tone(row.metrics[metric.key]!)" :data-metric="metric.key">
                <dt>{{ metric.label }}</dt>
                <dd>
                  <strong>{{ showMetric(metric.key, row.metrics[metric.key]!.value) }}</strong>
                  <span v-if="row.metrics[metric.key]!.ratio !== undefined" class="ratio">{{ showRatio(row.metrics[metric.key]!.ratio!) }}</span>
                  <small v-if="row.metrics[metric.key]!.median !== undefined">median {{ showMetric(metric.key, row.metrics[metric.key]!.median!) }}</small>
                  <small v-else>no median</small>
                </dd>
              </div>
            </template>
          </dl>
        </li>
      </ul>

      <p v-if="answer.report.unread.length" class="unread">
        Not read yet: {{ answer.report.unread.map((post) => post.path).join(', ') }}. Their first reading comes two days after publishing.
      </p>
      </template>
    </template>
    <p v-else-if="failed" role="alert" class="notice alert"><CircleAlert :size="16" aria-hidden="true" />The weekly report cannot be loaded: {{ failed }}.</p>
    <p v-else class="loading" aria-live="polite">Loading the week…</p>
  </section>
</template>

<style scoped>
.bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}
.week {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
.week h2 {
  margin: 0;
  font-size: 1.2rem;
  font-weight: 700;
  letter-spacing: -0.02em;
}
.button {
  gap: 0.35rem;
}
.summary {
  margin: 0.4rem 0 1rem;
  color: var(--ink-soft);
}
.rows {
  display: grid;
  gap: 0.75rem;
  margin: 0;
  padding: 0;
  list-style: none;
}
.row {
  padding: 0.9rem 1rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-md);
  background: var(--sheet);
  box-shadow: var(--shadow-sm);
}
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  font-weight: 650;
}
.head a {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  color: var(--ink);
  text-decoration: none;
}
.head a:hover {
  color: var(--brand-strong);
  text-decoration: underline;
}
.head small {
  color: var(--ink-faint);
  font-weight: 500;
}
.format {
  display: inline-flex;
}
.format.reel {
  color: var(--format-reel);
}
.format.carousel {
  color: var(--format-carousel);
}
.format.image {
  color: var(--format-image);
}
.metrics {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(8.5rem, 1fr));
  gap: 0.5rem;
  margin: 0.75rem 0 0;
}
.metric {
  padding: 0.5rem 0.65rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-sm);
  background: var(--sheet-sunk);
}
.metric dt {
  color: var(--ink-soft);
  font-size: 0.78rem;
  font-weight: 600;
}
.metric dd {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.35rem;
  margin: 0.15rem 0 0;
  font-variant-numeric: tabular-nums;
}
.metric strong {
  font-size: 1.1rem;
}
.metric small {
  flex-basis: 100%;
  color: var(--ink-faint);
  font-size: 0.75rem;
}
.ratio {
  font-size: 0.8rem;
  font-weight: 700;
}
.metric.above {
  border-color: var(--state-published);
}
.metric.above .ratio {
  color: var(--state-published);
}
.metric.below {
  border-color: var(--alert);
}
.metric.below .ratio {
  color: var(--alert-ink);
}
.unread,
.loading {
  margin-top: 1rem;
  color: var(--ink-soft);
}
.empty {
  padding: 1.25rem 1.5rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-md);
  background: var(--sheet);
  color: var(--ink-soft);
}
.empty h2 {
  margin: 0 0 0.4rem;
  font-size: 1.05rem;
  color: var(--ink);
}
.notice.warn {
  display: flex;
  align-items: flex-start;
  gap: 0.4rem;
  margin: 0 0 1rem;
  padding: 0.75rem 1rem;
  border: 1.5px solid var(--warn);
  border-radius: var(--radius-md);
  background: var(--warn-soft);
  color: var(--warn);
  font-weight: 600;
}
.notice.warn svg {
  flex: none;
  margin-top: 0.15rem;
}
.notice.alert {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.75rem 1rem;
  border: 1.5px solid var(--alert);
  border-radius: var(--radius-md);
  background: var(--alert-soft);
  color: var(--alert-ink);
  font-weight: 650;
}
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
</style>
