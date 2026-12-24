<script setup lang="ts">
import { ref, watch } from 'vue'
import { AudioLines, CalendarDays, ChartNoAxesCombined, Lightbulb, Menu, MessagesSquare, Search, Send, Settings, X } from 'lucide-vue-next'
import { AREAS, DEFAULT_AREA, SETTINGS_PATH, type Area } from '../../shared/areas'
import type { ProfileSummary } from '../../shared/calendar'
import ProfilePicker from './ProfilePicker.vue'

/** Served from public/ as it is: a bound src keeps the build (and the tests on Windows) from importing it as a module. */
const LOGO = '/favicon.svg'

const props = defineProps<{
  current: Area
  /** The profiles of this Studio: a selector appears when there are several. */
  profiles?: ProfileSummary[]
  /** The id of the open profile. */
  profile?: string
  /** Settings is open, not an area. */
  settings?: boolean
}>()
const emit = defineEmits<{ go: [area: Area]; profile: [id: string]; settings: [] }>()

const icons = {
  ideas: Lightbulb,
  publishing: CalendarDays,
  analytics: ChartNoAxesCombined,
  voice: AudioLines,
  community: MessagesSquare,
  research: Search,
  distribution: Send,
}
const expanded = ref(false)
const toggle = ref<HTMLButtonElement>()

function dismiss() {
  if (!expanded.value) return
  expanded.value = false
  toggle.value?.focus()
}

watch([() => props.current.id, () => props.settings], dismiss)

/** A plain click opens the area here; a modified click (new tab, new window) is left to the browser. */
const plain = (event: MouseEvent) => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
function open(event: MouseEvent, area: Area) {
  if (!plain(event)) return
  event.preventDefault()
  dismiss()
  emit('go', area)
}
function openSettings(event: MouseEvent) {
  if (!plain(event)) return
  event.preventDefault()
  dismiss()
  emit('settings')
}
</script>

<template>
  <header class="masthead" @keydown.esc="dismiss">
    <div class="brand-row">
      <a class="wordmark" href="/" aria-label="Social Forge Studio, Publishing" @click="open($event, DEFAULT_AREA)">
        <img :src="LOGO" alt="" width="31" height="31" />
        Social Forge
      </a>
      <button
        ref="toggle"
        type="button"
        class="button icon-only toggle"
        :aria-label="expanded ? 'Close navigation' : 'Open navigation'"
        aria-controls="area-links"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        <component :is="expanded ? X : Menu" :size="20" aria-hidden="true" />
      </button>
    </div>

    <div v-if="profiles?.length" class="account">
      <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
        <rect x="3" y="3" width="18" height="18" rx="5" />
        <circle cx="12" cy="12" r="4.25" />
        <circle cx="17.5" cy="6.5" r="1.15" fill="currentColor" stroke="none" />
      </svg>
      <ProfilePicker v-if="profiles.length > 1" :profiles="profiles" :profile="profile" @choose="emit('profile', $event)" />
      <span v-else class="only-profile" :title="profiles[0].label">{{ profiles[0].label }}</span>
    </div>

    <div id="area-links" :class="{ expanded }">
      <nav aria-label="Areas">
        <span class="section-title">Workspace</span>
        <ul>
          <li v-for="area in AREAS" :key="area.id">
            <a
              :href="area.path"
              :aria-current="!settings && area.id === current.id ? 'page' : undefined"
              @click="open($event, area)"
            >
              <component :is="icons[area.id]" :size="18" aria-hidden="true" />
              <span>{{ area.label }}</span>
              <template v-if="!area.built">{{ " " }}<span class="next">Next</span></template>
            </a>
          </li>
        </ul>
      </nav>
      <a
        class="settings-link"
        :href="SETTINGS_PATH"
        aria-label="Settings"
        :aria-current="settings ? 'page' : undefined"
        @click="openSettings"
      >
        <Settings :size="18" aria-hidden="true" />Settings
      </a>
    </div>
  </header>
</template>

<style scoped>
.masthead {
  position: fixed;
  inset: 0 auto 0 0;
  z-index: 5;
  display: flex;
  flex-direction: column;
  width: var(--sidebar);
  overflow-y: auto;
  padding: 1.5rem 1rem 0;
  border-right: 1px solid var(--rule);
  background: var(--sheet);
}
.masthead::after {
  content: '';
  margin: auto -1rem 0;
  flex: none;
  height: clamp(7rem, 26vh, 12rem);
  background: url('/horizon.jpg') center bottom / 125% auto no-repeat;
  mask-image: linear-gradient(transparent, black 30%);
}
.brand-row, .wordmark, .account, #area-links a {
  display: flex;
  align-items: center;
}
.wordmark {
  gap: 0.6rem;
  padding-inline: 0.48rem;
  color: var(--ink);
  font-size: 1.35rem;
  font-weight: 780;
  letter-spacing: -0.055em;
  text-decoration: none;
  white-space: nowrap;
}
.toggle {
  display: none;
}
.account {
  gap: 0.5rem;
  margin-top: 1.65rem;
  min-height: 2.85rem;
  padding: 0 0.65rem;
  border: 1px solid var(--rule);
  border-radius: 10px;
  color: var(--ink);
  font-size: 0.875rem;
  font-weight: 600;
  box-shadow: var(--shadow-sm);
}
.account > svg {
  color: var(--brand);
  flex-shrink: 0;
}
.only-profile {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
#area-links {
  padding-block: 2.25rem 1rem;
}
.section-title {
  display: block;
  margin: 0 0 0.75rem 0.75rem;
  color: var(--ink-faint);
  font-size: 0.6875rem;
  font-weight: 650;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}
ul {
  list-style: none;
  display: grid;
  gap: 0.3rem;
  margin: 0 0 1rem;
  padding: 0 0 1rem;
  border-bottom: 1px solid var(--rule);
}
#area-links a {
  gap: 0.7rem;
  min-height: 2.75rem;
  padding: 0.45rem 0.7rem;
  border-radius: 9px;
  text-decoration: none;
  color: var(--ink-soft);
  font-size: 0.9rem;
  font-weight: 540;
  transition: background-color var(--duration) var(--ease);
}
#area-links a:hover {
  background: var(--sheet-sunk);
}
#area-links a[aria-current] {
  background: var(--signal-soft);
  color: var(--brand-strong);
  font-weight: 650;
}
.next {
  margin-left: auto;
  padding: 0.1rem 0.38rem;
  border-radius: 5px;
  background: var(--sheet-sunk);
  font-size: 0.6875rem;
  color: var(--ink-faint);
  font-weight: 550;
}
@media (max-width: 1149px) {
  .masthead {
    position: relative;
    inset: auto;
    width: auto;
    padding: 0.65rem var(--gutter);
    border-right: 0;
    border-bottom: 1px solid var(--rule);
    overflow: visible;
  }
  .masthead::after, #area-links:not(.expanded), .section-title {
    display: none;
  }
  .brand-row { justify-content: space-between; }
  .toggle { display: inline-flex; min-width: 2.75rem; min-height: 2.75rem; }
  .wordmark { font-size: 1.15rem; padding: 0; }
  .wordmark img { width: 26px; height: 26px; }
  .account {
    position: absolute;
    top: 0.65rem;
    right: calc(var(--gutter) + 3.4rem);
    max-width: calc(100% - 15rem);
    min-height: 2.75rem;
    margin-top: 0;
    border: 0;
    box-shadow: none;
    padding: 0;
  }
  #area-links { padding: 0.65rem 0 0; }
  ul { padding-bottom: 0.4rem; margin-bottom: 0.4rem; }
}
@media (max-width: 440px) {
  .account > svg { display: none; }
  .account { max-width: calc(100% - 15rem); font-size: 0.8125rem; }
}
@media (max-width: 359px) {
  .wordmark { gap: 0.4rem; font-size: 1rem; }
  .account { max-width: calc(100% - 13.75rem); }
}
</style>
