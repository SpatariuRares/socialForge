<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import { Check, ChevronDown, Search } from 'lucide-vue-next'
import type { ProfileSummary } from '../../shared/calendar'

/**
 * The open profile, in highlighter on ink. With a few profiles it is a plain
 * select; with many, a list to search by handle, so ten accounts are as quick
 * to switch as two.
 */
const props = defineProps<{ profiles: ProfileSummary[]; profile?: string }>()
const emit = defineEmits<{ choose: [id: string] }>()

const MANY = 5
const open = ref(false)
const query = ref('')
const active = ref(0)
const root = ref<HTMLElement>()
const search = ref<HTMLInputElement>()

const current = computed(() => props.profiles.find((entry) => entry.id === props.profile))
const shown = computed(() => {
  const words = query.value.trim().toLowerCase().replace(/^@/, '')
  return words ? props.profiles.filter((entry) => entry.label.toLowerCase().replace(/^@/, '').includes(words)) : props.profiles
})

function close() {
  open.value = false
  query.value = ''
}
async function toggle() {
  if (open.value) return close()
  open.value = true
  active.value = Math.max(0, shown.value.findIndex((entry) => entry.id === props.profile))
  await nextTick()
  search.value?.focus()
}
function pick(id: string) {
  close()
  emit('choose', id)
}
function key(event: KeyboardEvent) {
  if (event.key === 'ArrowDown') active.value = Math.min(active.value + 1, shown.value.length - 1)
  else if (event.key === 'ArrowUp') active.value = Math.max(active.value - 1, 0)
  else if (event.key === 'Enter' && shown.value[active.value]) pick(shown.value[active.value].id)
  else if (event.key === 'Escape') close()
  else return
  event.preventDefault()
}
const outside = (event: MouseEvent) => {
  if (open.value && !root.value?.contains(event.target as Node)) close()
}
document.addEventListener('mousedown', outside)
onBeforeUnmount(() => document.removeEventListener('mousedown', outside))
</script>

<template>
  <label v-if="profiles.length <= MANY" class="profile">
    <span class="profile-label" aria-hidden="true">Profile</span>
    <select aria-label="Profile" :value="profile" @change="emit('choose', ($event.target as HTMLSelectElement).value)">
      <option v-for="entry in profiles" :key="entry.id" :value="entry.id">{{ entry.label }}</option>
    </select>
  </label>
  <div v-else ref="root" class="profile many">
    <span class="profile-label" aria-hidden="true">Profile</span>
    <button type="button" class="current" aria-haspopup="listbox" :aria-expanded="open" aria-label="Profile" @click="toggle">
      {{ current?.label ?? 'Choose' }}<ChevronDown :size="14" aria-hidden="true" />
    </button>
    <div v-if="open" class="menu">
      <label class="find">
        <Search :size="14" aria-hidden="true" />
        <span class="sr-only">Find a profile</span>
        <input ref="search" v-model="query" type="search" placeholder="Find a profile" spellcheck="false" autocapitalize="off" @input="active = 0" @keydown="key" />
      </label>
      <ul role="listbox" aria-label="Profiles">
        <li
          v-for="(entry, index) in shown"
          :key="entry.id"
          role="option"
          :aria-selected="entry.id === profile"
          :class="{ active: index === active }"
          @mouseenter="active = index"
          @click="pick(entry.id)"
        >
          <span>{{ entry.label }}</span><Check v-if="entry.id === profile" :size="14" aria-hidden="true" />
        </li>
        <li v-if="shown.length === 0" class="none">No match</li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.profile {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 0.6rem;
}
.profile-label {
  color: var(--on-ink-soft);
  font-size: 0.6875rem;
  font-weight: 700;
  font-stretch: var(--stretch-label);
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.profile select,
.current {
  min-height: 2.25rem;
  border: 1.5px solid var(--signal);
  border-radius: var(--radius-sm);
  background: var(--ink);
  color: var(--signal);
  font: inherit;
  font-size: 0.9375rem;
  font-weight: 700;
  cursor: pointer;
}
.profile select {
  padding: 0 1.9rem 0 0.7rem;
  background: var(--ink)
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%23ffd400' stroke-width='1.5'/%3E%3C/svg%3E")
    no-repeat right 0.65rem center;
  appearance: none;
}
.current {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  max-width: 14rem;
  padding: 0 0.6rem 0 0.7rem;
  white-space: nowrap;
}
.profile select:focus-visible,
.current:focus-visible {
  outline: 2px solid var(--signal);
  outline-offset: 2px;
  box-shadow: none;
}
.menu {
  position: absolute;
  z-index: 10;
  top: calc(100% + 0.4rem);
  right: 0;
  width: min(18rem, calc(100vw - 2rem));
  border: 1.5px solid var(--ink);
  border-radius: var(--radius-md);
  background: var(--sheet);
  color: var(--ink);
  box-shadow: var(--shadow-panel);
}
.find {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0 0.6rem;
  border-bottom: 1.5px solid var(--ink);
}
.find input {
  flex: 1;
  min-width: 0;
  min-height: 2.5rem;
  border: 0;
  background: none;
}
.find input:focus-visible {
  outline: none;
  box-shadow: none;
}
ul {
  max-height: 20rem;
  margin: 0;
  padding: 0.25rem 0;
  overflow-y: auto;
  list-style: none;
}
li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.5rem 0.75rem;
  font-weight: 600;
  cursor: pointer;
}
li.active {
  background: var(--signal-soft);
}
li[aria-selected='true'] {
  font-weight: 800;
}
.none {
  color: var(--ink-soft);
  cursor: default;
}
@media (max-width: 899px) {
  .profile-label {
    display: none;
  }
}
</style>
