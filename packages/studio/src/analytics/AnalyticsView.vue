<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ArrowDown, ArrowUpRight, CircleAlert, FileWarning } from 'lucide-vue-next'
import type { AnalyticsData, AnalyticsFormat, AnalyticsPost } from '../../shared/analytics'
import { api } from '../shell/profile'
import FormatIcon from '../publishing/components/FormatIcon.vue'
import WeeklyReport from './WeeklyReport.vue'

/**
 * The Analytics of the open profile: the Instagram readings of its posts,
 * read from `GET /api/analytics`, each post with its latest checkpoint. The
 * totals sum the posts shown; the table sorts by any number. Keyed by the
 * profile's API in the shell, so switching profile loads anew.
 */
const data = ref<AnalyticsData>()
const failed = ref<string>()
const format = ref<AnalyticsFormat | 'all'>('all')
/** The tab shown: every post's latest reading, or one week beside the account's median. */
const tab = ref<'posts' | 'weekly'>('posts')

interface Column {
  key: string
  label: string
  /** The value of a post for this column, undefined when Instagram had none. */
  value: (post: AnalyticsPost) => number | undefined
  /** How the value reads in a cell. */
  show?: (value: number) => string
}

const metric = (name: string) => (post: AnalyticsPost) => post.metrics[name] ?? undefined
/** Likes, comments, saves and shares: Instagram's total when it gave one, else their sum. */
function interactions(post: AnalyticsPost): number | undefined {
  const total = post.metrics.total_interactions
  if (typeof total === 'number') return total
  const parts = ['likes', 'comments', 'saved', 'shares'].map((name) => post.metrics[name])
  return parts.some((part) => typeof part === 'number') ? parts.reduce<number>((sum, part) => sum + (part ?? 0), 0) : undefined
}
function rate(post: AnalyticsPost): number | undefined {
  const reach = post.metrics.reach
  const total = interactions(post)
  return typeof reach === 'number' && reach > 0 && total !== undefined ? (total / reach) * 100 : undefined
}
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 })
const percent = (value: number) => `${value.toFixed(1)}%`

const columns: Column[] = [
  { key: 'views', label: 'Views', value: metric('views') },
  { key: 'reach', label: 'Reach', value: metric('reach') },
  { key: 'likes', label: 'Likes', value: metric('likes') },
  { key: 'comments', label: 'Comments', value: metric('comments') },
  { key: 'saved', label: 'Saves', value: metric('saved') },
  { key: 'shares', label: 'Shares', value: metric('shares') },
  { key: 'interactions', label: 'Interactions', value: interactions },
  { key: 'rate', label: 'Engagement', value: rate, show: percent },
  { key: 'watch', label: 'Avg watch', value: (post) => { const ms = post.metrics.ig_reels_avg_watch_time; return typeof ms === 'number' ? ms / 1000 : undefined }, show: (value) => `${value.toFixed(1)} s` },
  { key: 'skip', label: 'Skip rate', value: metric('reels_skip_rate'), show: percent },
]
const sortKey = ref('views')

const posts = computed(() => (data.value?.posts ?? []).filter((post) => format.value === 'all' || post.format === format.value))
const formats = computed(() => {
  const all = data.value?.posts ?? []
  return (['reel', 'carousel', 'image'] as const).filter((kind) => all.some((post) => post.format === kind))
})
const sorted = computed(() => {
  const column = columns.find((entry) => entry.key === sortKey.value) ?? columns[0]
  return [...posts.value].sort((a, b) => (column.value(b) ?? -1) - (column.value(a) ?? -1))
})
const measured = computed(() => posts.value.filter((post) => post.day !== undefined))
const sum = (name: string) => measured.value.reduce((total, post) => total + (post.metrics[name] ?? 0), 0)
const totals = computed(() => {
  const reach = sum('reach')
  const engaged = measured.value.reduce((total, post) => total + (interactions(post) ?? 0), 0)
  return [
    { label: 'Posts measured', value: number.format(measured.value.length), note: `of ${posts.value.length}` },
    { label: 'Views', value: number.format(sum('views')) },
    { label: 'Reach', value: number.format(reach) },
    { label: 'Interactions', value: number.format(engaged) },
    { label: 'Engagement', value: reach > 0 ? percent((engaged / reach) * 100) : '–', note: 'interactions ÷ reach' },
  ]
})

const cell = (column: Column, post: AnalyticsPost) => {
  const value = column.value(post)
  return value === undefined ? '–' : (column.show ?? number.format)(value)
}
const title = (post: AnalyticsPost) => post.hook?.split('\n')[0] || post.path.split('/').at(-1) || post.path
const published = (post: AnalyticsPost) => (post.published ? post.published.slice(0, 10) : '–')

async function load() {
  try {
    const response = await fetch(api('/api/analytics'))
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error ?? `status ${response.status}`)
    data.value = (await response.json()) as AnalyticsData
  } catch (error) {
    failed.value = (error as Error).message
  }
}

onMounted(load)
</script>

<template>
  <main class="analytics">
    <header>
      <h1>Analytics</h1>
      <p class="summary">How each post performs, from its latest Instagram reading.</p>
    </header>

    <div class="tabs" role="tablist" aria-label="Analytics views">
      <button id="posts-tab" type="button" role="tab" :aria-selected="tab === 'posts'" aria-controls="posts-panel" @click="tab = 'posts'">Posts</button>
      <button id="weekly-tab" type="button" role="tab" :aria-selected="tab === 'weekly'" aria-controls="weekly-panel" @click="tab = 'weekly'">Weekly report</button>
    </div>

    <div v-if="tab === 'weekly'" id="weekly-panel" role="tabpanel" aria-labelledby="weekly-tab">
      <WeeklyReport />
    </div>
    <div v-else id="posts-panel" role="tabpanel" aria-labelledby="posts-tab">

    <p v-if="failed" role="alert" class="notice alert"><CircleAlert :size="16" aria-hidden="true" />The readings cannot be loaded: {{ failed }}.</p>
    <section v-else-if="data && !data.configured" class="empty">
      <h2>No posts to read yet</h2>
      <p>{{ data.reason }}</p>
    </section>
    <template v-else-if="data">
      <section v-if="data.problems.length" class="notice warn" aria-labelledby="analytics-problems-title">
        <h2 id="analytics-problems-title"><FileWarning :size="16" aria-hidden="true" />{{ data.problems.length }} {{ data.problems.length === 1 ? 'file' : 'files' }} cannot be read</h2>
        <ul>
          <li v-for="problem in data.problems" :key="problem.path">{{ problem.path }}: {{ problem.reason }}</li>
        </ul>
      </section>

      <section v-if="data.posts.length === 0" class="empty">
        <h2>No readings yet</h2>
        <p>Readings appear here once a published post has an <code>insights.json</code> with its Instagram numbers.</p>
      </section>
      <template v-else>
        <div v-if="formats.length > 1" class="formats" role="group" aria-label="Format">
          <button type="button" class="button" :aria-pressed="format === 'all'" @click="format = 'all'">All</button>
          <button v-for="kind in formats" :key="kind" type="button" class="button" :aria-pressed="format === kind" @click="format = kind">
            <FormatIcon :kind="kind" />{{ kind[0].toUpperCase() + kind.slice(1) }}
          </button>
        </div>

        <dl class="totals">
          <div v-for="total in totals" :key="total.label" class="total">
            <dt>{{ total.label }}</dt>
            <dd>{{ total.value }}<small v-if="total.note">{{ total.note }}</small></dd>
          </div>
        </dl>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col" class="post-col">Post</th>
                <th scope="col">Published</th>
                <th scope="col">Day</th>
                <th v-for="column in columns" :key="column.key" scope="col" class="num" :aria-sort="sortKey === column.key ? 'descending' : 'none'">
                  <button type="button" class="sort" :class="{ active: sortKey === column.key }" @click="sortKey = column.key">
                    {{ column.label }}<ArrowDown v-if="sortKey === column.key" :size="12" aria-hidden="true" />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="post in sorted" :key="`${post.path}#${post.format}`">
                <th scope="row" class="post-col">
                  <span class="post-cell">
                  <span class="format" :class="post.format"><FormatIcon :kind="post.format" /><span class="visually-hidden">{{ post.format }}</span></span>
                  <a v-if="post.permalink" :href="post.permalink" target="_blank" rel="noopener" :title="post.path">{{ title(post) }}<ArrowUpRight :size="12" aria-hidden="true" /></a>
                  <span v-else :title="post.path">{{ title(post) }}</span>
                  </span>
                </th>
                <td class="date">{{ published(post) }}</td>
                <td class="date">{{ post.day === undefined ? 'not read' : `day ${post.day}` }}</td>
                <td v-for="column in columns" :key="column.key" class="num">{{ cell(column, post) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </template>
    <p v-else class="loading" aria-live="polite">Loading the readings…</p>
    </div>
  </main>
</template>

<style scoped>
.analytics {
  max-width: 1800px;
  margin: 0 auto;
  padding: 1.75rem var(--gutter) 3rem;
}
header {
  margin-bottom: 1rem;
}
.tabs {
  display: flex;
  gap: 0.25rem;
  margin-bottom: 1.25rem;
  border-bottom: 1px solid var(--rule);
}
.tabs [role='tab'] {
  margin-bottom: -1px;
  padding: 0.5rem 0.9rem;
  border: 0;
  border-bottom: 2px solid transparent;
  background: none;
  color: var(--ink-soft);
  font: inherit;
  font-weight: 650;
  cursor: pointer;
}
.tabs [role='tab'][aria-selected='true'] {
  border-bottom-color: var(--brand);
  color: var(--brand-strong);
}
h1 {
  margin: 0;
  font-size: 1.75rem;
  font-weight: 720;
  letter-spacing: -0.03em;
}
.summary {
  margin: 0.25rem 0 0;
  color: var(--ink-soft);
}
.notice {
  margin: 0 0 1rem;
  padding: 0.75rem 1rem;
  border: 1.5px solid;
  border-radius: var(--radius-md);
}
.notice.alert {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  border-color: var(--alert);
  background: var(--alert-soft);
  color: var(--alert-ink);
  font-weight: 650;
}
.notice.warn {
  border-color: var(--warn);
  background: var(--warn-soft);
  color: var(--warn);
}
.notice h2 {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  margin: 0;
  font-size: 0.95rem;
}
.notice ul {
  margin: 0.4rem 0 0;
  padding-left: 1.4rem;
  overflow-wrap: anywhere;
}
.empty {
  max-width: 44rem;
  padding: 1.25rem 1.5rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-md);
  background: var(--sheet);
}
.empty h2 {
  margin: 0 0 0.4rem;
  font-size: 1.05rem;
}
.empty p {
  margin: 0;
  color: var(--ink-soft);
}
.formats {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-bottom: 1rem;
}
.formats .button {
  gap: 0.35rem;
}
.formats .button[aria-pressed='true'] {
  border-color: var(--brand);
  background: var(--signal);
  color: var(--brand-strong);
}
.totals {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
  gap: 0.75rem;
  margin: 0 0 1.25rem;
}
.total {
  padding: 0.9rem 1rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-md);
  background: var(--sheet);
  box-shadow: var(--shadow-sm);
}
.total dt {
  color: var(--ink-soft);
  font-size: 0.85rem;
  font-weight: 600;
}
.total dd {
  display: flex;
  align-items: baseline;
  gap: 0.4rem;
  margin: 0.2rem 0 0;
  font-size: 1.6rem;
  font-weight: 720;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
}
.total small {
  color: var(--ink-faint);
  font-size: 0.8rem;
  font-weight: 500;
  letter-spacing: 0;
}
.table-wrap {
  overflow-x: auto;
  border: 1px solid var(--rule);
  border-radius: var(--radius-md);
  background: var(--sheet);
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.9rem;
}
th,
td {
  padding: 0.55rem 0.75rem;
  border-bottom: 1px solid var(--rule);
  text-align: left;
  white-space: nowrap;
}
tbody tr:last-child > * {
  border-bottom: 0;
}
thead th {
  position: sticky;
  top: 0;
  background: var(--sheet-sunk);
  color: var(--ink-soft);
  font-size: 0.8rem;
  font-weight: 650;
}
tbody th {
  font-weight: 600;
}
.post-col {
  min-width: 18rem;
  max-width: 32rem;
  white-space: normal;
}
.post-cell {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
.post-col a {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  color: var(--ink);
  text-decoration: none;
}
.post-col a:hover {
  color: var(--brand-strong);
  text-decoration: underline;
}
.format {
  display: inline-flex;
  flex: none;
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
.num,
.date {
  font-variant-numeric: tabular-nums;
}
.num {
  text-align: right;
}
.date {
  color: var(--ink-soft);
}
.sort {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.sort.active {
  color: var(--brand-strong);
}
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
.loading {
  color: var(--ink-soft);
}
</style>
