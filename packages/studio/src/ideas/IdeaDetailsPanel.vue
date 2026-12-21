<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { ArrowRight, CircleAlert, ExternalLink, Save, X } from 'lucide-vue-next'
import type { IdeaDetails, IdeaFields, IdeaRefusal, IdeaUpdate } from '../../shared/ideaLake'
import { IDEA_STAGES, stageLabel, stageQuestions, type IdeaStage } from '../../shared/ideaStages'
import { api } from '../shell/profile'
import IdeaPostLinks from './IdeaPostLinks.vue'
import StageQuestions from './StageQuestions.vue'
import { moveIdea } from './stageMove'

/**
 * The details of one idea in a side panel: its proposed format, source,
 * priority and hook, and the note's Markdown body in a plain text editor,
 * read from `GET /api/ideas/note` and saved with `PUT /api/ideas/note`. A
 * save sends the version read; when the note changed outside Studio the
 * save is refused and the panel reloads the note. Its stage control moves the
 * idea to another stage from the keyboard (`POST /api/ideas/stage`), asking
 * what the change needs, with the same refusal. Below, the posts the idea
 * links (`IdeaPostLinks`). Its section is one of the board's `sections`:
 * saving another one moves the note to that section's folder, and the panel
 * follows the note to its new path.
 */
const props = withDefaults(defineProps<{ path: string; sections?: string[] }>(), { sections: () => [] })
const emit = defineEmits<{ close: []; saved: [] }>()

type Draft = Required<IdeaFields> & { body: string }
type DraftField = Exclude<keyof Draft, 'body'>

const idea = ref<IdeaDetails>()
const draft = ref<Draft>({ format: '', source: '', priority: '', hook: '', section: '', body: '' })
const failed = ref<string>()
const notice = ref<string>()
const saving = ref(false)
const closeButton = ref<HTMLButtonElement>()

const where = computed(() => {
  if (!idea.value) return ''
  const stage = IDEA_STAGES.find((entry) => entry.value === idea.value!.stage)?.label ?? idea.value.stage
  return idea.value.section ? `${idea.value.section} · ${stage}` : stage
})

/** The fields that differ from the note as read: only those are sent. */
const changedFields = computed(() => {
  const read = idea.value
  if (!read) return {}
  const as = (key: DraftField) => (key === 'section' ? (read.section ?? '') : read[key])
  return Object.fromEntries((['format', 'source', 'priority', 'hook', 'section'] as const).filter((key) => draft.value[key] !== as(key)).map((key) => [key, draft.value[key]])) as IdeaFields
})
const bodyChanged = computed(() => idea.value !== undefined && draft.value.body !== idea.value.body)
const changed = computed(() => Object.keys(changedFields.value).length > 0 || bodyChanged.value)

/** The stage the stage control would move the idea to, and the answers that change asks. */
const nextStage = ref<IdeaStage>('Idea')
const answers = ref<Record<string, string>>({})
const questions = computed(() => (idea.value ? stageQuestions(nextStage.value, idea.value.stage) : []))
const moving = ref(false)
watch(questions, (asked) => (answers.value = Object.fromEntries(asked.map((question) => [question.id, answers.value[question.id] ?? '']))))

async function changeStage() {
  if (!idea.value || nextStage.value === idea.value.stage || moving.value) return
  moving.value = true
  failed.value = undefined
  notice.value = undefined
  const asked = questions.value.length ? { answers: { ...answers.value } } : {}
  const moved = await moveIdea({ path: idea.value.path, version: idea.value.version, stage: nextStage.value, ...asked })
  moving.value = false
  if (moved.ok) {
    show(moved.details)
    notice.value = `Moved to ${stageLabel(moved.details.stage)}.`
    emit('saved')
  } else if (moved.conflict) {
    failed.value = 'This note changed outside Studio, so its stage was not changed. It has been reloaded: try again.'
    await load()
  } else failed.value = `The stage cannot be changed: ${moved.error.replace(/\.$/, '')}.`
}

function show(details: IdeaDetails) {
  idea.value = details
  nextStage.value = details.stage
  answers.value = {}
  draft.value = { format: details.format, source: details.source, priority: details.priority, hook: details.hook, section: details.section ?? '', body: details.body }
}

async function load() {
  try {
    // The note's own path once read: a save that moved it to another section gave it a new one.
    const response = await fetch(api(`/api/ideas/note?path=${encodeURIComponent(idea.value?.path ?? props.path)}`))
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error((body as IdeaRefusal).error ?? `status ${response.status}`)
    show(body as IdeaDetails)
  } catch (error) {
    failed.value = `The idea cannot be loaded: ${(error as Error).message}.`
  }
}

async function save() {
  if (!idea.value || !changed.value || saving.value) return
  saving.value = true
  failed.value = undefined
  notice.value = undefined
  const update: IdeaUpdate = {
    path: idea.value.path,
    version: idea.value.version,
    fields: changedFields.value,
    ...(bodyChanged.value && { body: draft.value.body }),
  }
  try {
    const response = await fetch(api('/api/ideas/note'), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(update) })
    const body = await response.json().catch(() => ({}))
    if ((body as IdeaRefusal).code === 'changed-outside-studio') {
      failed.value = 'This note changed outside Studio, so it was not saved. It has been reloaded: make your changes again.'
      await load()
      return
    }
    if (!response.ok) throw new Error((body as IdeaRefusal).error ?? `status ${response.status}`)
    const movedFrom = idea.value.path
    show(body as IdeaDetails)
    notice.value = idea.value.path !== movedFrom && idea.value.section ? `Saved to the note, now in ${idea.value.section}.` : 'Saved to the note.'
    emit('saved')
  } catch (error) {
    failed.value = `The idea cannot be saved: ${(error as Error).message.replace(/\.$/, '')}.`
  } finally {
    saving.value = false
  }
}

/** A post linked or unlinked: the note has a new version and links; unsaved edits of the fields stay. */
function linked(details: IdeaDetails) {
  idea.value = details
  failed.value = undefined
  emit('saved')
}

async function linkRefused() {
  failed.value = 'This note changed outside Studio, so the link was not saved. It has been reloaded: link the post again.'
  notice.value = undefined
  await load()
}

watch(
  () => props.path,
  () => {
    idea.value = undefined
    failed.value = undefined
    notice.value = undefined
    void load()
  },
)
onMounted(() => {
  void load()
  void nextTick(() => closeButton.value?.focus())
})
</script>

<template>
  <aside class="idea-details" aria-labelledby="idea-details-title" @keydown.esc="emit('close')">
    <header>
      <h2 id="idea-details-title">{{ idea?.title ?? 'Idea' }}</h2>
      <button ref="closeButton" type="button" class="button icon-only" aria-label="Close details" @click="emit('close')">
        <X :size="18" aria-hidden="true" />
      </button>
    </header>
    <p v-if="where" class="where">{{ where }}</p>

    <p v-if="failed" role="alert" class="notice alert"><CircleAlert :size="16" aria-hidden="true" />{{ failed }}</p>
    <p v-if="notice" role="status" class="notice ok">{{ notice }}</p>

    <form v-if="idea" class="fields" @submit.prevent="save">
      <label v-if="sections.length > 0">
        <span>Section</span>
        <select v-model="draft.section" name="section">
          <option v-if="!idea.section" value="" disabled>No section</option>
          <option v-for="section in sections" :key="section" :value="section">{{ section }}</option>
        </select>
      </label>
      <label>
        <span>Proposed format</span>
        <input v-model="draft.format" name="format" list="idea-formats" autocomplete="off" />
        <datalist id="idea-formats">
          <option value="Reel" />
          <option value="Carosello" />
        </datalist>
      </label>
      <label>
        <span>Source</span>
        <input v-model="draft.source" name="source" autocomplete="off" />
      </label>
      <label class="check">
        <input v-model="draft.priority" type="checkbox" name="priority" true-value="subito" false-value="" />
        <span>Subito: work on it first</span>
      </label>
      <label>
        <span>Hook</span>
        <textarea v-model="draft.hook" name="hook" rows="2" />
      </label>
      <label class="body">
        <span>Note</span>
        <textarea v-model="draft.body" name="body" rows="14" spellcheck="true" />
      </label>
      <div class="actions">
        <button type="submit" class="button primary" :disabled="!changed || saving"><Save :size="16" aria-hidden="true" />{{ saving ? 'Saving…' : 'Save' }}</button>
        <a v-if="idea.obsidian" class="button obsidian" :href="idea.obsidian"><ExternalLink :size="16" aria-hidden="true" />Open in Obsidian</a>
      </div>
      <p v-if="!idea.obsidian" class="no-obsidian">Set the Vault in this profile's Settings to open the note in Obsidian.</p>
    </form>
    <form v-if="idea" class="stage-change" @submit.prevent="changeStage">
      <label>
        <span>Stage</span>
        <select v-model="nextStage" name="stage">
          <option v-for="stage in IDEA_STAGES" :key="stage.value" :value="stage.value">{{ stage.label }}</option>
        </select>
      </label>
      <StageQuestions v-model="answers" :questions="questions" />
      <div class="actions">
        <button type="submit" class="button move" :disabled="nextStage === idea.stage || moving"><ArrowRight :size="16" aria-hidden="true" />{{ moving ? 'Moving…' : 'Move' }}</button>
      </div>
    </form>
    <p v-else-if="!failed" class="loading" aria-live="polite">Loading the idea…</p>
    <IdeaPostLinks v-if="idea" :idea="idea" @linked="linked" @stale="linkRefused" />
  </aside>
</template>

<style scoped>
.idea-details {
  position: fixed;
  inset: 0 0 0 auto;
  z-index: 20;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  width: min(32rem, 100%);
  padding: 1.25rem;
  background: var(--sheet);
  box-shadow: var(--shadow-panel);
  overflow-y: auto;
}
header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.75rem;
}
h2 {
  margin: 0;
  font-size: 1.25rem;
  font-weight: 700;
  letter-spacing: -0.02em;
  overflow-wrap: anywhere;
}
.where {
  margin: -0.5rem 0 0;
  color: var(--ink-soft);
  font-size: 0.875rem;
}
form {
  display: grid;
  gap: 0.85rem;
}
.stage-change {
  padding-top: 0.85rem;
  border-top: 1px solid var(--rule);
}
label {
  display: grid;
  gap: 0.3rem;
  font-size: 0.875rem;
  font-weight: 600;
}
label.check {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
input:not([type='checkbox']),
select,
textarea {
  width: 100%;
  padding: 0.5rem 0.6rem;
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  background: var(--sheet);
  color: var(--ink);
  font: inherit;
  font-weight: 400;
}
.body textarea {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.8125rem;
  line-height: 1.5;
  resize: vertical;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.obsidian {
  text-decoration: none;
}
.notice {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  margin: 0;
  padding: 0.6rem 0.8rem;
  border: 1.5px solid;
  border-radius: var(--radius-sm);
  font-size: 0.875rem;
  font-weight: 600;
}
.notice.alert {
  border-color: var(--alert);
  background: var(--alert-soft);
  color: var(--alert-ink);
}
.notice.ok {
  border-color: var(--state-published);
  background: var(--published-soft);
  color: var(--state-published);
}
.no-obsidian,
.loading {
  margin: 0;
  color: var(--ink-soft);
  font-size: 0.8125rem;
}
</style>
