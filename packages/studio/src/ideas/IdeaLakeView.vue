<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { CircleAlert, FileWarning, Plus } from 'lucide-vue-next'
import type { IdeaCard, IdeaDetails, IdeaLakeData } from '../../shared/ideaLake'
import { stageLabel, stageQuestions, type IdeaStage, type StageQuestion } from '../../shared/ideaStages'
import { api, profileSettingsUrl } from '../shell/profile'
import IdeaBoard from './IdeaBoard.vue'
import IdeaCaptureForm from './IdeaCaptureForm.vue'
import IdeaDetailsPanel from './IdeaDetailsPanel.vue'
import IdeaFilters from './IdeaFilters.vue'
import IdeaShelf from './IdeaShelf.vue'
import StageChangeDialog from './StageChangeDialog.vue'
import { moveIdea } from './stageMove'
import { filterIdeas, formatsOf, noFilter } from './ideaFilter'

/**
 * The Idea Lake of the open profile: its ideas on a board, one column per
 * stage of the flow, read from `GET /api/ideas`. A card's title opens the
 * idea's details in a side panel; a save there loads the board anew. A card
 * dragged onto another column or shelf changes its stage, asking first what
 * the change needs (`stageQuestions`); the panel does the same from the
 * keyboard. Keyed
 * by the profile's API in the shell, so switching profile loads anew.
 */
const emit = defineEmits<{ settings: [] }>()

const lake = ref<IdeaLakeData>()
const failed = ref<string>()
const filter = ref(noFilter())
const ideas = computed(() => (lake.value?.configured ? lake.value.ideas : []))
const shown = computed(() => filterIdeas(ideas.value, filter.value))
const showDiscarded = ref(false)
const discarded = computed(() => shown.value.filter((idea) => idea.stage === 'Scartata'))
const onHold = computed(() => shown.value.filter((idea) => idea.stage === 'In attesa di novità'))

/** A plain click opens Settings in this page; a modified click is left to the browser. */
function openSettings(event: MouseEvent) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  emit('settings')
}

/** The idea whose details are open, by its path. */
const opened = ref<string>()

/** A card's title button (`button.idea-open`, in IdeaCard) opens its idea; mouse and keyboard both click it. */
function openIdea(event: MouseEvent) {
  const button = (event.target as Element | null)?.closest?.('button.idea-open')
  const path = button?.getAttribute('data-path')
  if (path) opened.value = path
}

/** Closes the details, focus back on the card that opened them. */
function closeIdea() {
  const path = opened.value
  opened.value = undefined
  void nextTick(() => {
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('button.idea-open')]
    buttons.find((button) => button.dataset.path === path)?.focus()
  })
}

/** Whether the New idea form is open, and what the last capture said. */
const capturing = ref(false)
const captured = ref<string>()
const newIdeaButton = ref<HTMLButtonElement>()

async function onCaptured(idea: IdeaDetails) {
  captured.value = `"${idea.title}" is in the Idea column.`
  await loadLake()
}

function closeCapture() {
  capturing.value = false
  void nextTick(() => newIdeaButton.value?.focus())
}

async function loadLake() {
  try {
    const response = await fetch(api('/api/ideas'))
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error ?? `status ${response.status}`)
    lake.value = (await response.json()) as IdeaLakeData
  } catch (error) {
    failed.value = (error as Error).message
  }
}

/** A dropped card waiting for the answers its stage change asks. */
const pending = ref<{ idea: IdeaCard; stage: IdeaStage; questions: StageQuestion[] }>()
const moveNotice = ref<string>()
const moveFailed = ref<string>()

/** A card dropped on the column or shelf of `stage`. */
function dropIdea(path: string, stage: IdeaStage) {
  const idea = ideas.value.find((entry) => entry.path === path)
  if (!idea || idea.stage === stage) return
  const questions = stageQuestions(stage, idea.stage)
  if (questions.length) pending.value = { idea, stage, questions }
  else void changeStage(idea, stage, {})
}

function confirmPending(answers: Record<string, string>) {
  const move = pending.value
  pending.value = undefined
  if (move) void changeStage(move.idea, move.stage, answers)
}

/** Moves an idea as the board shows it: a note no longer at that stage changed outside Studio. */
async function changeStage(idea: IdeaCard, stage: IdeaStage, answers: Record<string, string>) {
  moveNotice.value = undefined
  moveFailed.value = undefined
  const conflict = () => `${idea.title} changed outside Studio, so its stage was not changed. The board has been reloaded.`
  try {
    const response = await fetch(api(`/api/ideas/note?path=${encodeURIComponent(idea.path)}`))
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error ?? `status ${response.status}`)
    const note = (await response.json()) as IdeaDetails
    if (note.stage !== idea.stage) {
      moveFailed.value = conflict()
      return
    }
    const moved = await moveIdea({ path: idea.path, version: note.version, stage, ...(Object.keys(answers).length && { answers }) })
    if (moved.ok) moveNotice.value = `${idea.title} moved to ${stageLabel(stage)}.`
    else moveFailed.value = moved.conflict ? conflict() : `${idea.title} cannot be moved: ${moved.error.replace(/\.$/, '')}.`
  } catch (error) {
    moveFailed.value = `${idea.title} cannot be moved: ${(error as Error).message}.`
  } finally {
    await loadLake()
  }
}

onMounted(loadLake)
</script>

<template>
  <main class="idea-lake">
    <header>
      <h1>Idea Lake</h1>
      <p class="summary">Every idea of the profile, from the first spark to the post out.</p>
    </header>

    <p v-if="moveFailed" role="alert" class="notice alert"><CircleAlert :size="16" aria-hidden="true" />{{ moveFailed }}</p>
    <p v-if="moveNotice" role="status" class="notice ok">{{ moveNotice }}</p>

    <p v-if="failed" role="alert" class="notice alert">
      <CircleAlert :size="16" aria-hidden="true" />The ideas cannot be loaded: {{ failed }}.
    </p>
    <section v-else-if="lake && !lake.configured" class="idea-unconfigured" aria-labelledby="idea-unconfigured-title">
      <h2 id="idea-unconfigured-title">No ideas source yet</h2>
      <p>{{ lake.reason }}</p>
      <p class="where"><a :href="profileSettingsUrl()" @click="openSettings">Open this profile's Settings</a></p>
    </section>
    <template v-else-if="lake?.configured">
      <section v-if="lake.problems.length" class="notice warn idea-problems" aria-labelledby="idea-problems-title">
        <h2 id="idea-problems-title"><FileWarning :size="16" aria-hidden="true" />{{ lake.problems.length }} {{ lake.problems.length === 1 ? 'note' : 'notes' }} cannot be read</h2>
        <ul>
          <li v-for="problem in lake.problems" :key="problem.path">{{ problem.path }}: {{ problem.reason }}</li>
        </ul>
      </section>
      <div class="capture">
        <button v-if="!capturing" ref="newIdeaButton" type="button" class="button primary new-idea" @click="(capturing = true), (captured = undefined)">
          <Plus :size="16" aria-hidden="true" />New idea
        </button>
        <p v-if="captured" role="status" class="captured">{{ captured }}</p>
      </div>
      <IdeaCaptureForm v-if="capturing" :sections="lake.sections" @captured="onCaptured" @close="closeCapture" />
      <IdeaFilters v-model="filter" v-model:discarded="showDiscarded" :sections="lake.sections" :formats="formatsOf(ideas)" />
      <div class="board-area" @click="openIdea">
        <IdeaBoard :stages="lake.stages" :ideas="shown" @move="dropIdea" />
        <IdeaShelf id="stage-on-hold" class="idea-on-hold" label="On hold" stage="In attesa di novità" :ideas="onHold" @move="dropIdea" />
        <IdeaShelf v-if="showDiscarded" id="stage-discarded" class="idea-discarded" label="Discarded" stage="Scartata" :ideas="discarded" @move="dropIdea" />
      </div>
      <StageChangeDialog v-if="pending" :title="pending.idea.title" :stage="pending.stage" :questions="pending.questions" @confirm="confirmPending" @cancel="pending = undefined" />
      <IdeaDetailsPanel v-if="opened" :key="opened" :path="opened" :sections="lake.sections" @close="closeIdea" @saved="loadLake" />
    </template>
    <p v-else class="loading" aria-live="polite">Loading the ideas…</p>
  </main>
</template>

<style scoped>
.idea-lake {
  max-width: 1800px;
  margin: 0 auto;
  padding: 1.75rem var(--gutter) 3rem;
}
header {
  margin-bottom: 1.25rem;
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
.notice.ok {
  border-color: var(--state-published);
  background: var(--published-soft);
  color: var(--state-published);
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
.idea-unconfigured {
  max-width: 44rem;
  padding: 1.25rem 1.5rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-md);
  background: var(--sheet);
  box-shadow: var(--shadow-sm);
}
.idea-unconfigured h2 {
  margin: 0 0 0.5rem;
  font-size: 1.1rem;
}
.idea-unconfigured p {
  margin: 0.4rem 0 0;
}
.where {
  color: var(--ink-soft);
}
.loading {
  color: var(--ink-soft);
}
.capture {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 0.9rem;
  margin: 0 0 1rem;
}
.captured {
  margin: 0;
  color: var(--state-published);
  font-weight: 650;
}
</style>
