<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref } from 'vue'
import { Archive, CalendarDays, Pencil, Plus, RotateCcw } from 'lucide-vue-next'
import type { CalendarData, ProfileSummary } from '../../shared/calendar'
import { useEditorialSeries } from '../publishing/calendar/editorialSeries'
import { useCardColors } from '../publishing/calendar/useCardColors'
import CardColors from '../publishing/components/CardColors.vue'

const props = defineProps<{ profile: ProfileSummary; multiple: boolean; fromEditor: boolean }>()
defineEmits<{ open: [] }>()

const calendar = reactive<Pick<CalendarData, 'posts' | 'candidatePool' | 'candidates'>>({ posts: [] })
const { names, available, label, archived, toggleArchive, saveName } = useEditorialSeries(calendar, props.profile.id)
const { colors, assigned, setColor, saved, resetSeries } = useCardColors(names, props.profile.id)
const inactive = computed(() => names.value.filter(archived))
const loading = ref(true)
const unavailable = ref(false)
const adding = ref('')
const editing = ref('')
const replacement = ref('')
const editField = ref<HTMLInputElement>()
const error = ref('')
const notice = ref('')

// Read this channel without changing the open calendar or writing profile settings.
onMounted(async () => {
  const base = props.multiple ? `/api/p/${encodeURIComponent(props.profile.id)}` : '/api'
  try {
    const response = await fetch(`${base}/calendar`)
    if (!response.ok) throw new Error()
    const data: CalendarData = await response.json()
    if (!Array.isArray(data.posts)) throw new Error()
    calendar.posts = data.posts
    calendar.candidatePool = data.candidatePool
    calendar.candidates = data.candidates
  } catch {
    unavailable.value = true
  } finally {
    loading.value = false
  }
})

function add() {
  error.value = saveName(adding.value)
  if (error.value) return
  adding.value = ''
  notice.value = 'Series added.'
}

async function rename(name: string) {
  editing.value = name
  replacement.value = label(name)
  error.value = ''
  notice.value = ''
  await nextTick()
  editField.value?.select()
}

function save() {
  error.value = saveName(replacement.value, editing.value)
  if (error.value) return
  editing.value = ''
  notice.value = 'Series renamed. Existing cards now show the new name.'
}

function archive(name: string) {
  error.value = toggleArchive(name)
  if (error.value) return
  notice.value = archived(name) ? 'Series archived. Existing cards keep their series.' : 'Series restored.'
}
</script>

<template>
  <div class="series-settings">
    <header>
      <h2 id="series-title">Series for {{ profile.label }}</h2>
      <button v-if="!fromEditor" type="button" class="button open-calendar" @click="$emit('open')">
        <CalendarDays :size="16" aria-hidden="true" />Open calendar
      </button>
    </header>
    <p>Manage the series available in post and candidate details. Changes apply to this profile in this browser.</p>
    <p v-if="unavailable" class="warning">Couldn’t load the calendar. Some series may be missing.</p>
    <form v-if="editing" class="rename-series" @submit.prevent="save" @keydown.esc.prevent="rename('')">
      <label>Rename {{ label(editing) }}
        <input ref="editField" v-model="replacement" aria-label="Series name" required />
      </label>
      <button type="submit" class="button primary">Save name</button>
      <button type="button" class="button" @click="rename('')">Cancel</button>
    </form>
    <form v-else class="add-series" @submit.prevent="add">
      <label>New series
        <input v-model="adding" aria-label="New series name" placeholder="Series name" required />
      </label>
      <button type="submit" class="button primary" :disabled="loading || !adding.trim()">
        <Plus :size="16" aria-hidden="true" />Add series
      </button>
    </form>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else-if="notice" role="status">{{ notice }}</p>
    <CardColors
      v-if="available.length" manage :colors="colors" :series="available" :label="label"
      :assigned="assigned" :saved="saved" @change="setColor" @reset="resetSeries"
    >
      <template #actions="{ series: name }">
        <div class="actions">
          <button type="button" class="button" :aria-label="`Rename ${label(name)}`" :disabled="!!editing" @click="rename(name)">
            <Pencil :size="14" aria-hidden="true" />Rename
          </button>
          <button type="button" class="button" :aria-label="`Archive ${label(name)}`" :disabled="!!editing" @click="archive(name)">
            <Archive :size="14" aria-hidden="true" />Archive
          </button>
        </div>
      </template>
    </CardColors>
    <p v-else-if="!loading">No active series. Add one above or restore an archived series.</p>
    <section v-if="inactive.length" class="archived">
      <h3>Archived series ({{ inactive.length }})</h3>
      <p>Archived series stay on existing posts and are hidden from new assignments.</p>
      <div v-for="name in inactive" :key="name" class="archived-row">
        <strong>{{ label(name) }}</strong>
        <button type="button" class="button" :aria-label="`Restore ${label(name)}`" @click="archive(name)">
          <RotateCcw :size="14" aria-hidden="true" />Restore
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.series-settings { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.85rem; container-type: inline-size; }
header, form, .actions, .archived-row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.55rem; }
header, .archived-row { justify-content: space-between; }
h2, h3, p { margin: 0; overflow-wrap: anywhere; }
h2 { font-size: 1.5rem; letter-spacing: -0.035em; }
h3 { font-size: 1rem; }
p { font-size: 0.875rem; color: var(--ink-soft); }
[role="status"] { color: var(--state-published); }
[role="alert"], .warning { color: var(--alert-ink); }
form { align-items: flex-end; max-width: 41rem; }
label { display: grid; flex: 1 1 14rem; min-width: 0; gap: 0.35rem; font-size: 0.875rem; font-weight: 600; overflow-wrap: anywhere; }
input { width: 100%; min-width: 0; padding: 0.55rem 0.75rem; background: var(--sheet); border: 1px solid var(--rule-strong); border-radius: var(--radius-sm); }
.actions { margin-left: auto; }
.actions button { font-size: 0.8rem; padding-inline: 0.55rem; border-color: transparent; box-shadow: none; }
.archived { display: grid; gap: 0.55rem; }
.archived-row { border-top: 1px solid var(--rule); padding: 0.5rem 0; font-size: 0.875rem; overflow-wrap: anywhere; }
@container (max-width: 51rem) {
  .actions { margin-left: 0; }
}
</style>
