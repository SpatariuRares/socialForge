<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ArrowUp, CircleX, Folder, FolderSearch } from 'lucide-vue-next'
import type { FolderListing } from '../../shared/setup'
import { listFolders } from './api'

/**
 * The folder picker: Studio lists the folders of this machine, from the home
 * folder down; the owner opens one, goes up, or types a path, then chooses.
 */
const props = defineProps<{
  /** Where the picker opens: a folder chosen before, else home. */
  start?: string
  /** What the choice is for, on the choose button: `project folder`. */
  what: string
}>()
const emit = defineEmits<{ choose: [path: string]; cancel: [] }>()

const listing = ref<FolderListing>()
const typed = ref('')
const error = ref('')
const busy = ref(false)
/** The owner typed a path outside home: going on from there is still their choice. */
let outside = false

async function open(path?: string, byHand = false) {
  busy.value = true
  error.value = ''
  const answer = await listFolders(path, byHand || outside)
  busy.value = false
  if (!answer.ok) {
    error.value = answer.error
    return
  }
  if (byHand) outside = true
  listing.value = answer.data
  typed.value = answer.data.path
}

onMounted(async () => {
  await open(props.start)
  // A folder chosen before may have moved: open home instead.
  if (!listing.value && props.start) await open()
})

const name = computed(() => listing.value?.path.split(/[\\/]/).filter(Boolean).pop() ?? '')
</script>

<template>
  <div class="picker" role="group" :aria-label="`Choose the ${what}`">
    <form class="path" @submit.prevent="open(typed.trim(), true)">
      <button type="button" class="button icon-only" aria-label="Up one folder" :disabled="!listing?.parent || busy" @click="open(listing?.parent)">
        <ArrowUp :size="16" aria-hidden="true" />
      </button>
      <label class="sr-only" for="picker-path">Folder path</label>
      <input id="picker-path" v-model="typed" name="path" type="text" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="/Users/you/dev/my-page" />
      <button type="submit" class="button" :disabled="busy || !typed.trim()">Open</button>
    </form>
    <p v-if="error" role="alert" class="error"><CircleX :size="14" aria-hidden="true" />{{ error }}</p>
    <ul v-if="listing" class="folders" :aria-busy="busy">
      <li v-for="folder in listing.folders" :key="folder.path">
        <button type="button" class="folder" @click="open(folder.path)">
          <Folder :size="16" aria-hidden="true" />
          <span class="folder-name">{{ folder.name }}</span>
          <span v-if="folder.project" class="project-tag">Project</span>
        </button>
        <button v-if="folder.project" type="button" class="button choose-row" @click="emit('choose', folder.path)">Choose</button>
      </li>
      <li v-if="listing.folders.length === 0" class="empty"><FolderSearch :size="16" aria-hidden="true" />No folders in here.</li>
    </ul>
    <div class="actions">
      <button type="button" class="button primary" :disabled="!listing || busy" @click="emit('choose', listing!.path)">
        Use <strong>{{ name || listing?.path }}</strong> as the {{ what }}
      </button>
      <button type="button" class="button" @click="emit('cancel')">Cancel</button>
    </div>
  </div>
</template>

<style scoped>
.picker {
  display: grid;
  gap: 0.75rem;
  padding: 1rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-md);
  background: var(--sheet);
}
.path {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: 0.5rem;
}
.path input {
  min-width: 0;
  min-height: 2.75rem;
  padding: 0 0.75rem;
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  background: var(--sheet);
  font-size: 1rem;
  font-variant-numeric: tabular-nums;
}
.path input:focus {
  border-color: var(--brand);
}
.folders {
  max-height: 18rem;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  border: 1px solid var(--rule);
  border-radius: var(--radius-sm);
  list-style: none;
}
.folders li {
  display: flex;
  align-items: center;
  border-bottom: 1px solid var(--rule);
}
.folder {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 0.55rem;
  min-width: 0;
  min-height: 2.75rem;
  padding: 0.25rem 0.65rem;
  border: 0;
  background: none;
  text-align: left;
  transition: background var(--duration) var(--ease);
}
.folder:hover {
  background: var(--signal-soft);
}
.folder-name {
  overflow: hidden;
  font-weight: 550;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.project-tag {
  padding: 0.2rem 0.5rem;
  border-radius: var(--radius-sm);
  background: var(--signal);
  color: var(--brand-strong);
  font-size: 0.75rem;
  font-weight: 650;
}
.choose-row {
  min-height: 2.25rem;
  margin: 0.25rem;
}
.empty {
  gap: 0.5rem;
  min-height: 2.5rem;
  padding: 0 0.5rem;
  color: var(--ink-soft);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.actions strong {
  max-width: 16rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.folder:focus-visible { outline: 2px solid var(--brand); outline-offset: -2px; }
@media (max-width: 480px) {
  .path { grid-template-columns: auto minmax(0, 1fr); }
  .path > button[type='submit'] { grid-column: 1 / -1; }
  .actions > .button.primary { flex: 1 1 100%; }
}
.error {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  margin: 0;
  color: var(--alert-ink);
  font-weight: 650;
}
</style>
