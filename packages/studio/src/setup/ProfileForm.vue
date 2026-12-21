<script setup lang="ts">
import { computed, nextTick, reactive, ref } from 'vue'
import { Check, CircleAlert, CircleX, ExternalLink, FolderOpen, KeyRound } from 'lucide-vue-next'
import { DEFAULT_PUBLISH_TIMES, DEFAULT_SCHEDULE, FOLDER_ROLES, IDEA_LAKE_PATHS, publicUrlProblem, READING_SCHEDULE_OPTIONS, type ReadingSchedule, type FolderRole, type IdeaLakePath, type IdeaLakePaths, type ProfileInput, type SetupState, type StoredProfile } from '../../shared/setup'
import type { CredentialsStatus } from '../../shared/credentials'
import KeysForm from '../publishing/components/KeysForm.vue'
import { postTo } from '../publishing/components/api'
import FolderPicker from './FolderPicker.vue'
import { addProfile, CLOUDFLARE, detectProject, updateProfile } from './api'

/**
 * One profile's form: the first-run setup, Add profile and Edit in Settings
 * all use it. Account, project folder (with the folders Studio found in it),
 * queue; once saved, the R2 keys of the queue.
 */
const props = defineProps<{
  /** The profile edited; a new profile without it. */
  profile?: StoredProfile
  /** The time zone a new profile starts with: this machine's. */
  timeZone: string
  /** The first-run setup has nothing to go back to. */
  first?: boolean
  /** The Idea Lake paths of the ideas settings Studio was started with: a profile without Idea Lake paths starts with them. */
  ideaLakeDefaults?: IdeaLakePaths
}>()
const emit = defineEmits<{ saved: [state: SetupState, id: string]; done: [id: string]; cancel: [] }>()

const editing = props.profile !== undefined
// The paths the profile keeps win; without any, the ideas settings Studio was started with, saved with the profile.
const storedLake = props.profile?.ideaLake && Object.keys(props.profile.ideaLake).length > 0 ? props.profile.ideaLake : undefined
const startLake: IdeaLakePaths = storedLake ?? props.ideaLakeDefaults ?? {}
const form = reactive({
  handle: props.profile?.handle ?? '',
  timeZone: props.profile?.timeZone ?? props.timeZone,
  publishTimes: (props.profile?.publishTimes ?? DEFAULT_PUBLISH_TIMES).join(', '),
  project: props.profile?.project ?? '',
  folders: { ...(props.profile?.folders ?? {}) } as Partial<Record<FolderRole, string>>,
  accountId: props.profile?.queue?.accountId ?? '',
  privateBucket: props.profile?.queue?.privateBucket ?? '',
  publicBucket: props.profile?.queue?.publicBucket ?? '',
  publicUrl: props.profile?.queue?.publicUrl ?? '',
  ideaLake: Object.fromEntries(IDEA_LAKE_PATHS.map(({ key }) => [key, startLake[key] ?? ''])) as Record<IdeaLakePath, string>,
  readingSchedule: (props.profile?.readingSchedule ?? DEFAULT_SCHEDULE) as ReadingSchedule,
})
const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []

/** What the picker is choosing now: the project folder, one detected folder, or nothing. */
const picking = ref<'project' | FolderRole>()
const detecting = ref(false)
const busy = ref(false)
const error = ref('')
/** The input the server's refusal is about, read from its message, so the reason sits next to it. */
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const FIELD_OF: [RegExp, string][] = [
  // An Idea Lake path's refusal opens with its label ("Reel scripts folder not found", "Reel template file not found", "Vault: ...").
  ...IDEA_LAKE_PATHS.map(({ key, label }): [RegExp, string] => [new RegExp(`^${escaped(label)}( folder| file|:)`, 'i'), `ideaLake.${key}`]),
  // A folder's refusal opens with its label ("Posts folder not found", "Posts: ...") or asks to "Choose the Posts folder".
  ...FOLDER_ROLES.map(({ role, label }): [RegExp, string] => [new RegExp(`^(choose the )?${escaped(label)}( folder|:)`, 'i'), role]),
  [/^publish times/i, 'publishTimes'],
  [/^reading schedule/i, 'readingSchedule'],
  [/time zone/i, 'timeZone'],
  [/project folder/i, 'project'],
  [/handle|profile for @/i, 'handle'],
  [/account id/i, 'accountId'],
  // The public address first: its messages also name the media bucket.
  [/public (media )?(url|address)/i, 'publicUrl'],
  [/private bucket|queue bucket/i, 'privateBucket'],
  [/public bucket|media bucket/i, 'publicBucket'],
]
const refusedField = computed(() => FIELD_OF.find(([pattern]) => pattern.test(error.value))?.[1])
/** A public media address Instagram cannot download from, named as soon as the form shows it. */
const urlProblem = computed(() => publicUrlProblem(form.publicUrl.trim()))
const invalid = computed(() => refusedField.value ?? (urlProblem.value ? 'publicUrl' : undefined))
/** The profile saved, with its keys still to enter: the form's last step. */
const savedId = ref<string | undefined>(props.profile?.id)
const keys = ref<CredentialsStatus>()
const keysStep = ref(false)

const queueGiven = computed(() => [form.accountId, form.privateBucket, form.publicBucket, form.publicUrl].some((value) => value.trim() !== ''))

/** A folder as the form shows it: inside the project, relative to it. */
function shown(path: string | undefined): string {
  if (!path) return ''
  const root = form.project.replace(/[\\/]+$/, '')
  return path.startsWith(root) && /[\\/]/.test(path.charAt(root.length)) ? path.slice(root.length + 1) : path
}

async function chooseProject(path: string) {
  picking.value = undefined
  form.project = path
  detecting.value = true
  error.value = ''
  const found = await detectProject(path)
  detecting.value = false
  if (found.ok) form.folders = { ...found.data.folders }
  else error.value = found.error
}

function choose(path: string) {
  if (picking.value === 'project') return void chooseProject(path)
  if (picking.value) form.folders[picking.value] = path
  picking.value = undefined
}

function input(): ProfileInput {
  const queue = queueGiven.value
    ? { accountId: form.accountId.trim(), privateBucket: form.privateBucket.trim(), publicBucket: form.publicBucket.trim(), publicUrl: form.publicUrl.trim() }
    : undefined
  const publishTimes = form.publishTimes.split(/[\s,]+/).filter((time) => time !== '')
  const ideaLake = Object.fromEntries(IDEA_LAKE_PATHS.map(({ key }) => [key, form.ideaLake[key].trim()]).filter(([, path]) => path !== ''))
  return { handle: form.handle.trim(), timeZone: form.timeZone.trim(), project: form.project, folders: { ...form.folders }, ...(queue && { queue }), publishTimes, ...(Object.keys(ideaLake).length > 0 && { ideaLake }), readingSchedule: form.readingSchedule }
}

async function loadKeys(id: string) {
  try {
    const response = await fetch(`/api/p/${encodeURIComponent(id)}/credentials`)
    keys.value = response.ok ? await response.json() : undefined
  } catch {
    keys.value = undefined
  }
}

async function submit() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  const answer = editing ? await updateProfile(props.profile!.id, input()) : await addProfile(input())
  busy.value = false
  if (!answer.ok) {
    error.value = answer.error
    await nextTick()
    if (refusedField.value) document.querySelector<HTMLInputElement>(`.profile-form [name="${refusedField.value}"]`)?.focus()
    return
  }
  const id = answer.data.saved
  savedId.value = id
  emit('saved', answer.data, id)
  if (!queueGiven.value) return emit('done', id)
  await loadKeys(id)
  // The queue has no keys yet: ask for them now. Keys already kept (an edit): the profile is ready.
  if (keys.value?.r2 && !keys.value.connected) keysStep.value = true
  else emit('done', id)
}

async function removeKeys() {
  if (!savedId.value) return
  const { ok, data } = await postTo(`/api/p/${encodeURIComponent(savedId.value)}/credentials/remove`, {})
  if (ok) keys.value = data as unknown as CredentialsStatus
  else error.value = typeof data.error === 'string' ? data.error : 'Studio could not remove the keys.'
}

// An edited profile with a queue shows where its keys are, to replace or remove them.
if (editing && props.profile?.queue) void loadKeys(props.profile.id)
</script>

<template>
  <form v-if="!keysStep" class="profile-form" autocomplete="off" novalidate @submit.prevent="submit">
    <section aria-labelledby="account-title">
      <h2 id="account-title">Instagram account</h2>
      <div class="row">
        <label class="field handle">
          <span>Handle</span>
          <span class="at-input"><span aria-hidden="true">@</span><input v-model="form.handle" name="handle" :aria-invalid="invalid === 'handle' || undefined" type="text" spellcheck="false" autocapitalize="off" placeholder="spat.i00" required /></span>
          <small v-if="invalid === 'handle'" class="field-error" role="alert">{{ error }}</small>
        </label>
        <label class="field">
          <span>Time zone</span>
          <input v-model="form.timeZone" name="timeZone" :aria-invalid="invalid === 'timeZone' || undefined" type="text" list="time-zones" spellcheck="false" required />
          <small v-if="invalid === 'timeZone'" class="field-error" role="alert">{{ error }}</small>
          <datalist id="time-zones"><option v-for="zone in zones" :key="zone" :value="zone" /></datalist>
          <small>Days and times of this profile are counted in it.</small>
        </label>
      </div>
      <label class="field publish-times">
        <span>Publish times</span>
        <input v-model="form.publishTimes" name="publishTimes" :aria-invalid="invalid === 'publishTimes' || undefined" type="text" inputmode="numeric" spellcheck="false" />
        <small v-if="invalid === 'publishTimes'" class="field-error" role="alert">{{ error }}</small>
        <small>The times of day, HH:MM, separated by commas (for example 12:30, 18:30): Publish suggests the free ones as slots. A planned post starts at the first time of its day. When that slot is taken, or too close to another post, Publish offers the next time of the same day instead.</small>
      </label>
    </section>

    <section aria-labelledby="project-title">
      <h2 id="project-title">Project folder</h2>
      <p class="hint">The folder of the page's ReelForge project. Studio finds the posts, the renders and the scheduled folders inside it.</p>
      <div class="project">
        <code v-if="form.project" class="project-path">{{ form.project }}</code>
        <span v-else class="project-path empty">No folder chosen</span>
        <button type="button" name="project" class="button" :class="{ primary: !form.project && picking !== 'project' }" :aria-invalid="invalid === 'project' || undefined" @click="picking = 'project'">
          <FolderOpen :size="16" aria-hidden="true" />{{ form.project ? 'Change' : 'Choose folder' }}
        </button>
      </div>
      <p v-if="invalid === 'project'" class="field-error" role="alert">{{ error }}</p>
      <FolderPicker v-if="picking === 'project'" :start="form.project || undefined" what="project folder" @choose="choose" @cancel="picking = undefined" />
      <p v-if="detecting" class="hint" role="status">Looking inside…</p>
      <table v-if="form.project && !detecting" class="folders">
        <caption class="sr-only">Folders found in the project</caption>
        <tbody>
          <template v-for="info in FOLDER_ROLES" :key="info.role">
            <tr :class="{ missing: !form.folders[info.role] }">
              <th scope="row">{{ info.label }}</th>
              <td class="where">
                <template v-if="form.folders[info.role]"><Check :size="14" aria-hidden="true" /><code>{{ shown(form.folders[info.role]) }}</code></template>
                <template v-else><CircleAlert :size="14" aria-hidden="true" />Not found <span class="usual">(usually <code>{{ info.usual }}</code>)</span></template>
              </td>
              <td class="folder-actions">
                <button type="button" class="link" :name="info.role" :aria-invalid="invalid === info.role || undefined" :aria-label="`Choose the ${info.label.toLowerCase()} folder`" @click="picking = info.role">{{ form.folders[info.role] ? 'Change' : 'Choose' }}</button>
                <button v-if="form.folders[info.role]" type="button" class="link" :aria-label="`Do not use a ${info.label.toLowerCase()} folder`" @click="delete form.folders[info.role]">Clear</button>
              </td>
            </tr>
            <tr v-if="invalid === info.role" class="error-row">
              <td colspan="3"><p class="field-error" role="alert">{{ error }}</p></td>
            </tr>
            <tr v-if="picking === info.role" class="picker-row">
              <td colspan="3">
                <FolderPicker :start="form.folders[info.role] ?? form.project" :what="`${info.label.toLowerCase()} folder`" @choose="choose" @cancel="picking = undefined" />
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </section>

    <section aria-labelledby="idea-lake-title">
      <h2 id="idea-lake-title">Idea Lake</h2>
      <p class="hint">
        Where the page's ideas live in its Obsidian vault, as absolute paths. The Idea Lake reads and writes the idea notes in the ideas folder, makes the scripts
        from the templates, and rewrites the links to a renamed note across the whole vault. Leave them empty until you use it.
      </p>
      <div class="grid">
        <label v-for="info in IDEA_LAKE_PATHS" :key="info.key" class="field" :class="{ wide: info.key === 'vault' || info.key === 'ideas' }">
          <span>{{ info.label }} {{ info.kind }}</span>
          <input
            v-model="form.ideaLake[info.key]"
            :name="`ideaLake.${info.key}`"
            :aria-invalid="invalid === `ideaLake.${info.key}` || undefined"
            type="text"
            spellcheck="false"
            autocapitalize="off"
            :placeholder="info.kind === 'file' ? '/path/to/template.md' : '/path/to/folder'"
          />
          <small v-if="invalid === `ideaLake.${info.key}`" class="field-error" role="alert">{{ error }}</small>
        </label>
      </div>
    </section>

    <section aria-labelledby="queue-title">
      <h2 id="queue-title">Publishing queue</h2>
      <p class="hint">
        The Cloudflare R2 buckets the publisher reads, so a post goes out even with this computer off. Leave them empty to set the queue up later:
        planning and approvals work without it.
      </p>
      <div class="grid">
        <label class="field wide">
          <span>Cloudflare account ID</span>
          <input v-model="form.accountId" name="accountId" :aria-invalid="invalid === 'accountId' || undefined" type="text" spellcheck="false" autocapitalize="off" placeholder="32 characters, 0-9 and a-f" />
          <small v-if="invalid === 'accountId'" class="field-error" role="alert">{{ error }}</small>
          <small>
            In <a :href="CLOUDFLARE.accountId" target="_blank" rel="noopener noreferrer">Workers &amp; Pages<ExternalLink :size="12" aria-hidden="true" /></a>, under
            <strong>Account Details</strong>, copy <strong>Account ID</strong>.
            <a :href="CLOUDFLARE.accountIdDocs" target="_blank" rel="noopener noreferrer">Cloudflare's guide<ExternalLink :size="12" aria-hidden="true" /></a>
          </small>
        </label>
        <label class="field">
          <span>Queue bucket (private)</span>
          <input v-model="form.privateBucket" name="privateBucket" :aria-invalid="invalid === 'privateBucket' || undefined" type="text" spellcheck="false" autocapitalize="off" placeholder="social-forge-queue" />
          <small v-if="invalid === 'privateBucket'" class="field-error" role="alert">{{ error }}</small>
        </label>
        <label class="field">
          <span>Media bucket (public)</span>
          <input v-model="form.publicBucket" name="publicBucket" :aria-invalid="invalid === 'publicBucket' || undefined" type="text" spellcheck="false" autocapitalize="off" placeholder="social-forge-media" />
          <small v-if="invalid === 'publicBucket'" class="field-error" role="alert">{{ error }}</small>
        </label>
        <label class="field wide">
          <span>Public media address</span>
          <input v-model="form.publicUrl" name="publicUrl" :aria-invalid="invalid === 'publicUrl' || undefined" type="url" spellcheck="false" autocapitalize="off" placeholder="https://media.example.com" />
          <small v-if="invalid === 'publicUrl'" class="field-error" role="alert">{{ refusedField === 'publicUrl' ? error : urlProblem }}</small>
          <small>
            Both buckets are listed in <a :href="CLOUDFLARE.buckets" target="_blank" rel="noopener noreferrer">R2<ExternalLink :size="12" aria-hidden="true" /></a>; the media bucket's
            address is in its <strong>Settings</strong>, under <strong>Custom Domains</strong> or <strong>Public access</strong>.
            <a :href="CLOUDFLARE.publicBucketDocs" target="_blank" rel="noopener noreferrer">Cloudflare's guide<ExternalLink :size="12" aria-hidden="true" /></a>
          </small>
        </label>
      </div>
      <div v-if="editing && keys?.r2" class="keys-line">
        <KeyRound :size="16" aria-hidden="true" />
        <span v-if="keys.connected">Keys {{ keys.source === 'env' ? 'from the environment' : `in the ${keys.store.name}` }}</span>
        <span v-else>No keys yet: scheduling is off</span>
        <button type="button" class="link" @click="keysStep = true">{{ keys.connected ? 'Replace keys' : 'Enter keys' }}</button>
        <button v-if="keys.connected && keys.source === 'store'" type="button" class="link" @click="removeKeys">Remove keys</button>
      </div>
    </section>

    <section aria-labelledby="insights-title">
      <h2 id="insights-title">Insights</h2>
      <p class="hint">
        When the Insights collector reads each published post's views, reach, saves and shares, counted from its publication. Day 7 belongs to both schedules
        and is read once; switching keeps the readings already taken. The collector reads through the publishing queue.
      </p>
      <fieldset class="schedules" :aria-invalid="invalid === 'readingSchedule' || undefined">
        <legend>Reading schedule</legend>
        <label v-for="option in READING_SCHEDULE_OPTIONS" :key="option.value" class="schedule">
          <input v-model="form.readingSchedule" type="radio" name="readingSchedule" :value="option.value" />
          {{ option.label }}
        </label>
        <small v-if="invalid === 'readingSchedule'" class="field-error" role="alert">{{ error }}</small>
      </fieldset>
    </section>

    <p v-if="error && !refusedField" role="alert" class="error"><CircleX :size="14" aria-hidden="true" />{{ error }}</p>
    <div class="actions">
      <button type="submit" class="button" :class="{ primary: form.project && !picking }" :disabled="busy">{{ busy ? 'Checking the folders…' : editing ? 'Save changes' : 'Create profile' }}</button>
      <button v-if="!first" type="button" class="button" :disabled="busy" @click="emit('cancel')">Cancel</button>
    </div>
  </form>

  <section v-else class="profile-form keys-step" aria-labelledby="keys-title">
    <h2 id="keys-title">R2 keys for @{{ form.handle.replace(/^@/, '') }}</h2>
    <template v-if="keys?.store.available">
      <p class="hint">
        Studio tests them on <code>{{ keys.buckets?.queue }}</code> and <code>{{ keys.buckets?.media }}</code>, then keeps them in the {{ keys.store.name }}, never in a
        file. Scheduling turns on as soon as they are saved.
      </p>
      <KeysForm :url="`/api/p/${encodeURIComponent(savedId!)}/credentials`" :buckets="keys.buckets" cancellable @saved="emit('done', savedId!)" @cancel="emit('done', savedId!)" />
    </template>
    <template v-else>
      <p class="hint">
        {{ keys?.store.reason ?? 'There is no credential store' }}, so Studio cannot keep the keys. Set <code>{{ keys?.variables.accessKeyId }}</code> and
        <code>{{ keys?.variables.secretAccessKey }}</code> in the environment and restart Studio.
      </p>
      <div class="actions"><button type="button" class="button primary" @click="emit('done', savedId!)">Open the calendar</button></div>
    </template>
  </section>
</template>

<style scoped>
.profile-form {
  display: grid;
  gap: 1.75rem;
}
section {
  display: grid;
  gap: 0.9rem;
  padding: 1.15rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-md);
  background: var(--sheet);
}
h2 {
  margin: 0;
  padding-bottom: 0.65rem;
  border-bottom: 1px solid var(--rule);
  color: var(--ink);
  font-size: 1.05rem;
  font-weight: 650;
}
.hint {
  max-width: 68ch;
  margin: 0;
  color: var(--ink-soft);
  line-height: 1.45;
}
.row,
.grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1rem;
}
.wide {
  grid-column: 1 / -1;
}
.field {
  display: grid;
  align-content: start;
  gap: 0.4rem;
}
.field > span:first-child {
  color: var(--ink-soft);
  font-size: 0.875rem;
  font-weight: 600;
}
.field small {
  color: var(--ink-soft);
  font-size: 0.8125rem;
  line-height: 1.45;
}
input {
  min-width: 0;
  min-height: 2.75rem;
  padding: 0.55rem 0.7rem;
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  background: var(--sheet);
  font-variant-numeric: tabular-nums;
}
.schedules {
  display: grid;
  gap: 0.5rem;
  margin: 0;
  padding: 0;
  border: 0;
}
.schedules legend {
  margin-bottom: 0.4rem;
  color: var(--ink-soft);
  font-size: 0.875rem;
  font-weight: 600;
}
.schedule {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  min-height: 2.75rem;
}
.schedule input {
  min-height: auto;
  margin: 0;
}
.at-input {
  display: flex;
  align-items: stretch;
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  background: var(--sheet);
}
.at-input > span {
  display: grid;
  place-items: center;
  padding: 0 0.15rem 0 0.6rem;
  font-weight: 750;
}
.at-input input {
  flex: 1;
  border: 0;
  padding-left: 0.1rem;
}
.at-input:focus-within {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
  box-shadow: 0 0 0 5px var(--signal);
}
.at-input input:focus-visible {
  outline: none;
  box-shadow: none;
}
a,
.link {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  color: var(--ink);
  font-weight: 650;
  text-decoration: underline;
  text-decoration-thickness: 1.5px;
  text-underline-offset: 2px;
}
a:hover,
.link:hover {
  background: var(--signal-soft);
}
.link {
  padding: 0.25rem 0.1rem;
  border: 0;
  background: none;
  font-size: 0.875rem;
}
code {
  font-family: inherit;
  font-weight: 650;
  font-size: 0.8125rem;
  padding: 0.05rem 0.3rem;
  border-radius: 2px;
  background: var(--sheet-sunk);
  overflow-wrap: anywhere;
}
.project {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.6rem 0.9rem;
}
.project-path {
  padding: 0.45rem 0.6rem;
  font-size: 0.9375rem;
}
.project-path.empty {
  color: var(--ink-faint);
}
.folders {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.875rem;
}
.folders th,
.folders td {
  padding: 0.65rem 0.4rem;
  border-bottom: 1px solid var(--rule);
  text-align: left;
  vertical-align: middle;
}
.folders th {
  width: 14rem;
  font-weight: 650;
}
.where {
  color: var(--ink);
}
.where svg {
  margin-right: 0.35rem;
  vertical-align: -2px;
}
.missing .where {
  color: var(--warn);
  font-weight: 650;
}
.usual {
  color: var(--ink-soft);
  font-weight: 400;
}
.folder-actions {
  width: 1%;
  white-space: nowrap;
  text-align: right;
}
.folder-actions .link + .link {
  margin-left: 0.6rem;
}
.picker-row td {
  padding: 0.3rem 0 0.8rem;
}
.keys-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem 0.75rem;
  padding: 0.6rem 0.75rem;
  border: 1px solid var(--rule);
  background: var(--sheet-sunk);
  border-radius: var(--radius-sm);
  font-size: 0.875rem;
}
.field-error {
  color: var(--alert-ink);
  font-weight: 650;
}
[aria-invalid='true'] {
  border-color: var(--alert-ink);
  outline-color: var(--alert-ink);
}
.error {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  margin: 0;
  color: var(--alert-ink);
  font-weight: 650;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.actions .button {
  min-height: 2.75rem;
  padding: 0 1.15rem;
}
input:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
button:focus-visible, a:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
@media (max-width: 899px) {
  .row,
  .grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .folders th {
    width: auto;
  }
  .folders tr:not(.picker-row) {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    border-bottom: 1px solid var(--rule);
  }
  .folders tr:not(.picker-row) th,
  .folders tr:not(.picker-row) td {
    border: 0;
  }
  .folders tr:not(.picker-row) th {
    grid-column: 1;
    padding-bottom: 0;
  }
  .folders .where {
    grid-column: 1;
    padding-top: 0.15rem;
  }
  .folders .folder-actions {
    grid-column: 2;
    grid-row: 1 / span 2;
    align-self: center;
  }
  .usual {
    display: none;
  }
  .actions .button.primary {
    flex: 1;
  }
}
@media (max-width: 480px) {
  section { padding: 0.9rem; }
  .project { align-items: stretch; }
  .project-path { min-width: 100%; }
  .folder-actions .link + .link { margin-left: 0.25rem; }
}
</style>
