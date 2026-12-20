<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import { Check, ChevronDown, Search } from 'lucide-vue-next'
import type { ProfileSummary } from '../../shared/calendar'

/**
 * The open profile. With a few profiles it is a plain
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
    <select aria-label="Profile" :value="profile" @change="emit('choose', ($event.target as HTMLSelectElement).value)">
      <option v-for="entry in profiles" :key="entry.id" :value="entry.id">{{ entry.label }}</option>
    </select>
    <ChevronDown class="indicator" :size="14" aria-hidden="true" />
  </label>
  <div v-else ref="root" class="profile many">
    <button type="button" class="current" aria-haspopup="listbox" :aria-expanded="open" aria-label="Profile" @click="toggle">
      <span>{{ current?.label ?? 'Choose' }}</span><ChevronDown :size="14" aria-hidden="true" />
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
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
}
select, .current {
  width: 100%;
  min-height: 2.75rem;
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
}
select, .current span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
select {
  padding-right: 1.15rem;
  appearance: none;
}
.indicator {
  position: absolute;
  right: 0;
  pointer-events: none;
}
.current {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.25rem;
}
.menu {
  position: absolute;
  z-index: 10;
  top: calc(100% + 0.4rem);
  right: -0.7rem;
  width: calc(var(--sidebar) - 2rem);
  border: 1px solid var(--rule);
  border-radius: var(--radius-md);
  background: var(--sheet);
  color: var(--ink);
  box-shadow: 0 8px 24px rgb(23 26 65 / 12%);
}
.find {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0 0.6rem;
  border-bottom: 1px solid var(--rule);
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
  max-height: min(45vh, 20rem);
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
  min-height: 2.75rem;
  padding: 0.5rem 0.75rem;
  overflow-wrap: anywhere;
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
.find:focus-within {
  box-shadow: inset 0 -2px var(--brand);
}
@media (max-width: 1149px) {
  .menu {
    right: 0;
    width: min(18rem, calc(100vw - 5.5rem));
  }
}
</style>
