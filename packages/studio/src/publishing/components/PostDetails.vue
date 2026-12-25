<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { CalendarPlus, ExternalLink, TriangleAlert, X } from 'lucide-vue-next'
import { POSTPONE_REASON_TEXTS, type CalendarPost } from '../../../shared/calendar'
import { dateSourceLabels, formatDay, formatLabels } from '../calendar/labels'
import { hasReminder, remindersUrl } from '../../../shared/reminders'
import { api } from '../../shell/profile'
import { nextStep, postState } from '../../../shared/postStates'
import FormatIcon from './FormatIcon.vue'
import StateBadge from './StateBadge.vue'
import SeriesEditor from './SeriesEditor.vue'
import ScheduleControl from './ScheduleControl.vue'
import PublishingOptionsSummary from './PublishingOptionsSummary.vue'
import RecordPublication from './RecordPublication.vue'
import PlanControls from './PlanControls.vue'
import PostPreview from './PostPreview.vue'
import CaptionPreview from './CaptionPreview.vue'
import ExportByHand from './ExportByHand.vue'
import { usePostMedia } from '../calendar/usePostMedia'

const props = defineProps<{
  post: CalendarPost
  /** The same-theme warnings of this post, one sentence each. */
  signals?: string[]
  /** Present when the server can schedule posts. */
  scheduling?: { times: string[] }
  /** The configured times of day (`STUDIO_SCHEDULE_TIMES`), queue or not: the first is the default slot. */
  slotTimes?: string[]
  /** Present when a post published outside Studio can be recorded in the project. */
  recording?: true
  instagramSync?: boolean
  /** ISO date of today, `YYYY-MM-DD`, for the schedule control. */
  today?: string
}>()
defineEmits<{ close: []; changed: [result?: { id: string; date?: string; readiness: 'draft' | 'approved' }] }>()

const closeButton = ref<HTMLButtonElement>()
onMounted(() => nextTick(() => closeButton.value?.focus()))

/** A preview that fails to load is hidden rather than shown broken. */
const previewFailed = ref(false)
/** The whole post: every slide, the reel and the caption. Until it loads, or if it cannot, the first still stands in. */
const { media, failed: mediaFailed } = usePostMedia(() => props.post)

const failed = computed(() => props.post.lastRound?.status === 'failed')
/** What the post offers, decided on the server; none without them. */
const offers = computed(() => props.post.offers)
/** Publish, or prepare it while the queue is missing, or change the queued item. */
const schedules = computed(() => {
  const publish = offers.value?.publish
  return Boolean(publish && (publish.ok || publish.prepare)) || offers.value?.unschedule.ok === true
})
/** How the publication is recorded, when the post offers it: from the queue, as Instagram detected it, or by a pasted link. */
const recordBy = computed(() => (offers.value?.markPublished.ok ? offers.value.markPublished.by : undefined))
/** The planning changes the post offers; PlanControls shows only those. */
const plans = computed(() => {
  const offer = offers.value
  return Boolean(offer && ((offer.move.ok && offer.move.by === 'plan') || offer.approve.ok || offer.returnToDraft.ok || offer.unplan.ok))
})
const permalink = computed(() => props.post.published?.permalink ?? props.post.permalink)
const state = computed(() => postState(props.post))
const step = computed(() => nextStep(props.post, { queue: Boolean(props.scheduling), instagramSync: props.instagramSync }))
/** A carousel that needs to be exported and posted by hand. */
const byHand = computed(() => offers.value?.export.ok === true)
const planned = computed(() => state.value === 'draft' || state.value === 'ready')
/** The time of a post not yet queued is the default slot, the one Publish proposes. */
const defaultSlot = computed(() => (planned.value ? (props.scheduling?.times ?? props.slotTimes)?.[0] : undefined))
const when = computed(() => {
  const day = formatDay(props.post.date)
  if (props.post.time) return `${day}, ${props.post.time}`
  if (defaultSlot.value) return `${day}, ${defaultSlot.value} (default slot)`
  return planned.value ? `${day}, no time set` : day
})
const alsoIn = computed(() =>
  (props.post.alsoIn ?? []).map((entry) => `${dateSourceLabels[entry.dateSource]} (${entry.cf})`).join(', '),
)
</script>

<template>
  <aside
    id="post-details"
    class="details"
    :class="[post.kind, post.state]"
    aria-label="Post details"
    @keydown.esc.stop="$emit('close')"
  >
    <header>
      <span class="kind"><FormatIcon :kind="post.kind" :size="16" />{{ formatLabels[post.kind] }}</span>
      <button ref="closeButton" type="button" class="button icon-only close" aria-label="Close details" @click="$emit('close')">
        <X :size="18" aria-hidden="true" />
      </button>
    </header>
    <h2>{{ post.name }}</h2>
    <SeriesEditor :item="post" />
    <p v-if="post.hook" class="hook">{{ post.hook }}</p>
    <section class="next-step" :class="`is-${state}`" aria-label="Next step">
      <div class="next-head"><StateBadge :state="state" :size="13" /><span class="next-label">Next step</span></div>
      <p class="next-text">{{ step.text }}</p>
      <PlanControls
        v-if="plans"
        :id="post.id" :date="post.date" :current="post.readiness === 'approved' ? 'approved' : 'draft'" :offers="offers" :today="today" :unrendered="post.unrendered"
        @changed="$emit('changed', $event)"
      />
      <PublishingOptionsSummary v-if="post.options" :options="post.options" />
      <template v-if="byHand">
        <ExportByHand v-if="media" :post="post" :media="media" :instagram-sync="instagramSync" />
        <p v-else class="next-hint">The export needs the post's slides, which have not loaded.</p>
      </template>
      <ScheduleControl
        v-else-if="today && schedules"
        :key="post.id" :post="post" :today="today" :default-time="defaultSlot" :media="media" :connected="Boolean(scheduling)"
        @changed="$emit('changed')"
      />
      <RecordPublication
        v-if="recordBy === 'queue'"
        :key="`record-${post.id}`"
        :post="post"
        @changed="$emit('changed')"
      />
      <template v-else-if="recordBy">
        <details v-if="instagramSync" :key="recordBy === 'detected' ? 'save' : 'link'" class="record-option">
          <summary>{{ recordBy === 'detected' ? 'Save publication to project (optional)' : 'Link a post manually' }}</summary>
          <RecordPublication :post="post" :manual="recordBy === 'manual'" @changed="$emit('changed')" />
        </details>
        <RecordPublication v-else :post="post" :manual="recordBy === 'manual'" @changed="$emit('changed')" />
      </template>
      <a v-if="permalink" class="button permalink" :href="permalink" target="_blank" rel="noopener noreferrer">
        Open on Instagram<ExternalLink :size="14" aria-hidden="true" />
      </a>
      <a v-if="today && hasReminder(post, today)" class="button reminder" :href="api(remindersUrl(post.id))" download>
        <CalendarPlus :size="14" aria-hidden="true" />Calendar reminder (.ics)
      </a>
    </section>
    <PostPreview v-if="media" :media="media" :name="post.name" />
    <template v-else>
      <img
        v-if="post.preview && !previewFailed"
        class="preview"
        :src="post.preview"
        :alt="`Preview of ${post.name}`"
        @error="previewFailed = true"
      />
      <p v-if="mediaFailed" class="note media-failed">
        The whole post could not be loaded: only its first still is shown.
      </p>
    </template>
    <CaptionPreview v-if="media" :caption="media.caption" />
    <p v-else-if="post.caption" class="caption">{{ post.caption }}</p>
    <p v-if="post.publishedElsewhere" class="note elsewhere-note">
      Published elsewhere. Studio matched this Instagram post automatically by date, format and caption.
    </p>
    <p v-if="post.offPlan" class="note">Found only on Instagram: no known post matches it.</p>
    <p v-if="post.overdue" class="note overdue-note">Overdue: dated before today and not published.</p>
    <p v-if="post.lastRound?.status === 'failed'" class="note failed-note">
      Failed in the publisher round of {{ post.lastRound.at }}: {{ post.lastRound.error }}. The next round tries again.
    </p>
    <ExportByHand v-if="failed && media" :post="post" :media="media" />
    <p v-if="post.lastRound?.status === 'postponed'" class="note postponed-note">
      Postponed by the publisher round of {{ post.lastRound.at }}: {{ POSTPONE_REASON_TEXTS[post.lastRound.reason] }}. The next round tries again.
    </p>
    <p v-if="post.overSlideLimit && post.state !== 'published'" class="note over-slides-note">
      Over 10 slides ({{ post.slides }}): the Instagram API publishes at most 10, so Studio cannot publish it automatically.{{ byHand ? '' : ' Publish it by hand with the export below.' }}
    </p>
    <ExportByHand v-if="post.overSlideLimit && !byHand && !failed && media && post.state !== 'published'" :post="post" :media="media" :instagram-sync="instagramSync" />
    <ul v-if="signals?.length" class="signals">
      <li v-for="signal in signals" :key="signal" class="signal">
        <TriangleAlert :size="14" :stroke-width="2.5" aria-hidden="true" />{{ signal }}
      </li>
    </ul>
    <dl>
      <dt>Format</dt>
      <dd>{{ formatLabels[post.kind] }}</dd>
      <dt>State</dt>
      <dd><StateBadge :state="state" :size="12" /></dd>
      <dt>Date</dt>
      <dd>{{ when }}</dd>
      <template v-if="post.dateSource">
        <dt>Date source</dt>
        <dd class="date-source">{{ dateSourceLabels[post.dateSource] }}</dd>
      </template>
      <dt>Folder</dt>
      <dd><code>{{ post.cf || 'none' }}</code></dd>
      <template v-if="alsoIn">
        <dt>Also in</dt>
        <dd>{{ alsoIn }}</dd>
      </template>
      <template v-if="post.published">
        <dt>Media</dt>
        <dd class="media">{{ post.published.media }}</dd>
      </template>
      <template v-if="post.themes?.length">
        <dt>Themes</dt>
        <dd>{{ post.themes.join(', ') }}</dd>
      </template>
    </dl>
    <section v-if="post.themeHistory?.length" class="theme-history" aria-labelledby="theme-history-title">
      <h3 id="theme-history-title">Same theme</h3>
      <template v-for="history in post.themeHistory" :key="history.theme">
        <h4>{{ history.theme }}</h4>
        <ul>
          <li v-for="other in history.posts" :key="other.id">
            {{ other.name }} · {{ formatLabels[other.kind] }} · {{ formatDay(other.date) }}
          </li>
        </ul>
      </template>
    </section>
  </aside>
</template>

<style scoped>
.record-option > summary {
  cursor: pointer;
  color: var(--ink-soft);
  font-size: 0.875rem;
}
.record-option[open] > summary {
  margin-bottom: 0.5rem;
}
.details {
  --fmt: var(--format-reel);
  display: flex;
  flex-direction: column;
  gap: 1.125rem;
  padding: 1.25rem;
  border-top: 0;
  background: var(--sheet);
  overflow-y: auto;
}
.details.carousel {
  --fmt: var(--format-carousel);
}
.details.image {
  --fmt: var(--format-image);
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.kind {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  color: var(--brand);
  font-size: .75rem;
  font-weight: 650;
  font-stretch: var(--stretch-label);
  letter-spacing: .02em;
  text-transform: none;
}
.close {
  border-color: var(--rule);
  border-radius: var(--radius-sm);
}
.preview {
  display: block;
  width: 100%;
  max-height: 15rem;
  aspect-ratio: 4 / 5;
  object-fit: contain;
  border-radius: var(--radius-sm);
  background: var(--sheet-sunk);
}
h2 {
  margin: 0;
  font-size: clamp(1.5rem, 5vw, 1.85rem);
  font-weight: 700;
  font-stretch: var(--stretch-display);
  line-height: 1.12;
  text-wrap: balance;
  overflow-wrap: anywhere;
}
.hook {
  margin: -.5rem 0 0;
  font-size: 0.9375rem;
  font-weight: 500;
  line-height: 1.5;
  color: var(--ink-soft);
}
.caption {
  margin: -0.5rem 0 0;
  color: var(--ink-soft);
  font-size: 0.875rem;
  line-height: 1.45;
}
.note {
  margin: 0;
  color: var(--warn);
  font-size: 0.875rem;
}
.signals {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.4rem;
}
.signal {
  display: flex;
  align-items: flex-start;
  gap: 0.4rem;
  padding: 0.5rem 0.65rem;
  border-radius: var(--radius-sm);
  background: var(--warn-soft);
  color: var(--warn);
  font-size: 0.8125rem;
  font-weight: 600;
  line-height: 1.35;
}
.signal svg {
  flex: none;
  margin-top: 0.1rem;
}
dl {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: .65rem 1rem;
  margin: 0;
  font-size: 0.875rem;
}
dt {
  color: var(--ink-soft);
  padding-top: 0.15rem;
  color: var(--ink-soft);
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.015em;
}
dd {
  margin: 0;
  font-weight: 500;
  overflow-wrap: anywhere;
}
code {
  font-family: inherit;
  font-size: 0.8125rem;
  padding: 0.05rem 0.3rem;
  border-radius: 2px;
  background: var(--sheet-sunk);
}
.next-step {
  display: grid;
  gap: .875rem;
  padding: 1rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-md);
  background: var(--paper);
}
.next-step.is-failed {
  border-color: var(--alert);
}
.next-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding-bottom: .65rem;
  border-bottom: 1px solid var(--rule);
}
.next-label {
  color: var(--ink-soft);
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.015em;
}
.next-text {
  margin: 0;
  font-size: 0.9375rem;
  font-weight: 600;
  line-height: 1.5;
}
.next-hint {
  margin: 0;
  color: var(--ink-soft);
  font-size: 0.8125rem;
}
/* The controls sit inside the step: no second frame around them. */
.next-step :deep(.plan-controls),
.next-step :deep(.schedule) {
  padding: 0;
  border: 0;
  background: none;
}
/* The badge and the sentence already name the step: the control's own heading stays for screen readers. */
.next-step :deep(.schedule h3) {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
}
.next-step :deep(.plan-controls + .schedule) {
  padding-top: 0.875rem;
  border-top: 1px solid var(--rule);
}
.theme-history {
  display: grid;
  gap: 0.35rem;
  font-size: 0.875rem;
}
.theme-history h3 {
  margin: 0;
  padding-bottom: 0.3rem;
  border-bottom: 1px solid var(--rule);
  font-size: .9rem;
  font-weight: 650;
  font-stretch: var(--stretch-label);
  letter-spacing: 0;
  text-transform: none;
  border-color: var(--rule);
}
.theme-history h4 {
  margin: 0.25rem 0 0;
  color: var(--ink-soft);
  font-size: 0.8125rem;
  font-weight: 600;
}
.theme-history ul {
  margin: 0;
  padding-left: 1.1rem;
}
.theme-history li {
  overflow-wrap: anywhere;
}
.reminder {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  justify-self: start;
  min-height: 2.5rem;
  padding: 0 0.9rem;
  text-decoration: none;
}
.permalink {
  justify-self: start;
  min-height: 2.5rem;
  padding: 0 1rem;
  background: var(--signal-soft);
  color: var(--brand-strong);
  text-decoration: none;
  border-radius: var(--radius-sm);
}
.permalink:hover {
  background: var(--brand);
  color: var(--on-ink);
}

</style>
