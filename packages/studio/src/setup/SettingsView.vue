<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, CircleAlert, CircleX, Plus, Search } from 'lucide-vue-next'
import type { ProfileSummary } from '../../shared/calendar'
import { publicUrlProblem, type SetupState, type StoredProfile } from '../../shared/setup'
import ProfileForm from './ProfileForm.vue'
import SeriesSettings from './SeriesSettings.vue'
import { removeProfile } from './api'

/**
 * Settings: every profile of this Studio, to edit, add or remove. Built for
 * many accounts: a compact ruled list, searched once there are more than a few.
 */
const props = defineProps<{
  setup: SetupState
  /** The profiles served, with their problems (a folder gone). */
  profiles: ProfileSummary[]
}>()
const emit = defineEmits<{ changed: [state: SetupState]; open: [id: string] }>()

/** The profile open in the form: an id, `new`, or none for the list. `/settings?edit=<id>` opens that profile's form. */
const asked = new URLSearchParams(window.location.search).get('edit') ?? undefined
const editing = ref<string | undefined>(asked && props.setup.profiles.some((profile) => profile.id === asked) ? asked : undefined)
const seriesId = ref(new URLSearchParams(window.location.search).get('series') ?? '')
const channel = computed(() => props.profiles.find((profile) => profile.id === seriesId.value))
const query = ref('')
const confirming = ref<string>()
const busy = ref(false)
const error = ref('')
const notice = ref('')

const SEARCH_FROM = 6
const problemOf = (id: string) => props.profiles.find((profile) => profile.id === id)?.problem
const edited = computed(() => props.setup.profiles.find((profile) => profile.id === editing.value))
const shown = computed(() => {
  const words = query.value.trim().toLowerCase().replace(/^@/, '')
  if (!words) return props.setup.profiles
  return props.setup.profiles.filter((profile) => `${profile.handle} ${profile.project}`.toLowerCase().includes(words))
})

/** A path as the list shows it: the home folder as `~`, a long one by its last two folders (the name that tells projects apart). */
function short(path: string): string {
  const home = path.replace(/^(\/Users\/[^/]+|\/home\/[^/]+|[A-Za-z]:\\Users\\[^\\]+)/, '~')
  if (home.length <= 40) return home
  const parts = home.split(/[\\/]/).filter(Boolean)
  return `…/${parts.slice(-2).join('/')}`
}

function queueOf(profile: StoredProfile) {
  return profile.queue ? profile.queue.privateBucket : undefined
}

async function remove(id: string) {
  busy.value = true
  error.value = ''
  const handle = props.setup.profiles.find((entry) => entry.id === id)?.handle
  notice.value = ''
  const answer = await removeProfile(id)
  busy.value = false
  confirming.value = undefined
  if (!answer.ok) {
    error.value = answer.error
    return
  }
  editing.value = undefined
  if (handle) notice.value = `@${handle} removed`
  emit('changed', answer.data)
}

function saved(state: SetupState) {
  emit('changed', state)
}
/** The form is finished (saved, keys entered or skipped): back to the list. */
function done() {
  editing.value = undefined
  emit('changed', props.setup)
}
</script>

<template>
  <main class="settings">
    <header class="head">
      <h1>Settings</h1>
      <p class="summary">
        <template v-if="setup.managed === 'studio'">The Instagram profiles of this Studio, each with its own project, queue and keys.</template>
        <template v-else>These profiles come from the environment settings (<code>STUDIO_*</code>, <code>STUDIO_PROFILES</code>): change them there and restart Studio.</template>
      </p>
    </header>

    <section v-if="channel" class="editor" aria-labelledby="series-title">
      <button type="button" class="back link series-back" @click="seriesId = ''">← {{ editing ? 'Profile settings' : 'All profiles' }}</button>
      <SeriesSettings
        :key="channel.id" :profile="channel" :multiple="profiles.length > 1" :from-editor="!!editing"
        @open="emit('open', channel.id)"
      />
    </section>

    <section v-if="!editing && !channel" class="profiles" aria-labelledby="profiles-title">
      <div class="bar">
        <h2 id="profiles-title">Profiles <span class="count">{{ setup.managed === 'studio' ? setup.profiles.length : profiles.length }}</span></h2>
        <label v-if="setup.profiles.length > SEARCH_FROM" class="search">
          <Search :size="16" aria-hidden="true" />
          <span class="sr-only">Find a profile</span>
          <input v-model="query" type="search" placeholder="Find a profile" spellcheck="false" autocapitalize="off" />
        </label>
        <button v-if="setup.managed === 'studio'" type="button" class="button primary add" @click="editing = 'new'"><Plus :size="16" aria-hidden="true" />Add profile</button>
      </div>
      <p v-if="notice" role="status" class="notice"><Check :size="14" aria-hidden="true" />{{ notice }}</p>
      <p v-if="error" role="alert" class="error"><CircleX :size="14" aria-hidden="true" />{{ error }}</p>

      <ul v-if="setup.managed === 'studio'" class="list">
        <li v-for="profile in shown" :key="profile.id" :class="{ broken: problemOf(profile.id) }">
          <button type="button" class="handle" :title="`Open @${profile.handle}'s calendar`" @click="emit('open', profile.id)">@{{ profile.handle }}</button>
          <span class="project" :title="profile.project"><code>{{ short(profile.project) }}</code></span>
          <span class="zone">{{ profile.timeZone }}</span>
          <span class="tags">
            <span v-if="problemOf(profile.id)" class="tag alert" :title="problemOf(profile.id)"><CircleAlert :size="12" aria-hidden="true" />Cannot be read</span>
            <span v-else-if="profile.queue && publicUrlProblem(profile.queue.publicUrl)" class="tag alert" :title="publicUrlProblem(profile.queue.publicUrl)"><CircleAlert :size="12" aria-hidden="true" />Media address unusable</span>
            <span v-else-if="queueOf(profile)" class="tag">Queue {{ queueOf(profile) }}</span>
            <span v-else class="tag faint">No queue</span>
          </span>
          <span class="row-actions">
            <template v-if="confirming === profile.id">
              <span class="confirm-text">Remove @{{ profile.handle }}{{ profile.queue ? ' and its keys' : '' }}? To erase a saved voice, remove it in Voice first.</span>
              <button type="button" class="button danger confirm-remove" :disabled="busy" @click="remove(profile.id)">Remove</button>
              <button type="button" class="button" :disabled="busy" @click="confirming = undefined">Keep</button>
            </template>
            <template v-else>
              <button type="button" class="button" :aria-label="`Series for @${profile.handle}`" @click="seriesId = profile.id">Series</button>
              <button type="button" class="button edit" :aria-label="`Edit @${profile.handle}`" @click="editing = profile.id">Edit</button>
              <button type="button" class="button remove" :aria-label="`Remove @${profile.handle}`" @click="confirming = profile.id">Remove</button>
            </template>
          </span>
        </li>
        <li v-if="shown.length === 0" class="none">No profile matches “{{ query }}”.</li>
      </ul>
      <ul v-else class="list">
        <li v-for="profile in profiles" :key="profile.id">
          <button type="button" class="handle" @click="emit('open', profile.id)">{{ profile.label }}</button>
          <span class="project"><code>{{ profile.id }}</code></span>
          <span class="row-actions">
            <button type="button" class="button" :aria-label="`Series for ${profile.label}`" @click="seriesId = profile.id">Series</button>
          </span>
        </li>
      </ul>
    </section>

    <section v-else-if="editing" v-show="!channel" class="editor" aria-labelledby="editor-title">
      <button type="button" class="back link" @click="editing = undefined">← All profiles</button>
      <div class="editor-head">
        <h2 id="editor-title">{{ edited ? `@${edited.handle}` : 'New profile' }}</h2>
        <button v-if="edited" type="button" class="button" :aria-label="`Series for @${edited.handle}`" @click="seriesId = edited.id">Series</button>
      </div>
      <p v-if="edited && problemOf(edited.id)" role="alert" class="error"><CircleAlert :size="14" aria-hidden="true" />{{ problemOf(edited.id) }}</p>
      <ProfileForm :key="editing" :profile="edited" :time-zone="setup.timeZone" :idea-lake-defaults="setup.ideaLakeDefaults" @saved="saved" @done="done" @cancel="editing = undefined" />
    </section>
  </main>
</template>

<style scoped>
.settings {
  display: grid;
  gap: 1.5rem;
  max-width: 1100px;
  margin: 0 auto;
  padding: clamp(1.5rem, 4vw, 3rem) clamp(1rem, 3vw, 2rem) 4rem;
}
h1 {
  margin: 0;
  font-size: clamp(2.25rem, 4vw, 3.25rem);
  font-weight: 700;
  line-height: 1.05;
  letter-spacing: -0.04em;
}
.summary {
  max-width: 60ch;
  margin: 0.75rem 0 0;
  color: var(--ink-soft);
  font-size: 1rem;
  line-height: 1.55;
}
code {
  font-family: inherit;
  font-weight: 650;
  font-size: 0.8125rem;
  overflow-wrap: anywhere;
}
.bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
  padding: 1rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-md);
  background: var(--sheet);
}
h2 {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
  margin: 0;
  font-size: 1.1rem;
  font-weight: 650;
}
.editor h2 {
  padding-bottom: 0.75rem;
  border-bottom: 1px solid var(--rule);
  font-size: 1.75rem;
  font-weight: 700;
  letter-spacing: 0;
  text-transform: none;
}
.count {
  font-size: 1.25rem;
  font-weight: 900;
  font-stretch: var(--stretch-display);
  font-variant-numeric: tabular-nums;
}
.search {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 0.4rem;
  max-width: 22rem;
  margin-left: auto;
  padding: 0 0.6rem;
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  background: var(--sheet);
}
.search input {
  flex: 1;
  min-width: 0;
  min-height: 2.25rem;
  border: 0;
  background: none;
}
.search input:focus-visible {
  outline: none;
  box-shadow: none;
}
.search:focus-within {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
  box-shadow: 0 0 0 5px var(--signal);
}
.add {
  margin-left: auto;
}
.search + .add {
  margin-left: 0;
}
.list {
  display: grid;
  gap: 0.75rem;
  margin: 0.75rem 0 0;
  padding: 0;
  list-style: none;
}
.list li {
  display: grid;
  grid-template-columns: minmax(9rem, 1fr) minmax(0, 1.6fr) minmax(7rem, 0.7fr) auto auto;
  align-items: center;
  gap: 0.5rem 1rem;
  min-height: 4rem;
  padding: 0.6rem 0.75rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-sm);
  background: var(--sheet);
}
.list li:hover {
  border-color: var(--rule-strong);
}
.handle {
  justify-self: start;
  overflow-wrap: anywhere;
  padding: 0.2rem 0;
  border: 0;
  background: none;
  font-size: 1rem;
  font-weight: 700;
  text-align: left;
  text-decoration: underline transparent;
  text-decoration-thickness: 1.5px;
  text-underline-offset: 3px;
  transition: text-decoration-color var(--duration) var(--ease);
}
.handle:hover {
  text-decoration-color: var(--ink);
}
.project,
.zone {
  overflow: hidden;
  color: var(--ink-soft);
  font-size: 0.875rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tag {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.15rem 0.4rem;
  border: 1px solid var(--ink);
  border-radius: var(--radius-sm);
  font-size: 0.75rem;
  font-weight: 600;
  white-space: nowrap;
}
.tag.faint {
  border-color: var(--rule-strong);
  color: var(--ink-faint);
}
.tag.alert {
  border-color: var(--alert);
  background: var(--alert-soft);
  color: var(--alert-ink);
}
.row-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.4rem;
}
.confirm-text {
  font-size: 0.875rem;
  font-weight: 650;
}
.button.danger {
  border-color: var(--alert);
  color: var(--alert-ink);
}
.button.danger:hover {
  background: var(--alert);
  color: #fff;
}
.none {
  color: var(--ink-soft);
}
.editor {
  display: grid;
  gap: 1rem;
  min-width: 0;
}
.editor-head { display: flex; align-items: center; flex-wrap: wrap; gap: 1rem; }
.editor-head h2 { overflow-wrap: anywhere; }
.link {
  justify-self: start;
  padding: 0.25rem 0;
  border: 0;
  background: none;
  font-weight: 650;
  text-decoration: underline;
  text-decoration-thickness: 1.5px;
  text-underline-offset: 2px;
}
.error,
.notice {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  margin: 0;
  color: var(--alert-ink);
  font-weight: 650;
}
.notice {
  color: var(--ink);
}
button:focus-visible, input:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
@media (max-width: 899px) {
  .search {
    order: 3;
    max-width: none;
    flex-basis: 100%;
    margin-left: 0;
  }
  .list li {
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 0.15rem 0.75rem;
    padding: 0.85rem;
  }
  .handle {
    grid-column: 1;
  }
  .tags {
    grid-column: 2;
    grid-row: 1;
    justify-self: end;
  }
  .project {
    grid-column: 1 / -1;
  }
  .zone {
    display: none;
  }
  .row-actions {
    grid-column: 1 / -1;
    justify-content: flex-start;
    flex-wrap: wrap;
    padding-top: 0.25rem;
  }
}
@media (max-width: 480px) {
  .bar { padding: 0.85rem; }
  .add { flex: 1 1 100%; margin-left: 0; }
  .list li { padding: 0.7rem; }
  .confirm-text { flex-basis: 100%; }
}
</style>
