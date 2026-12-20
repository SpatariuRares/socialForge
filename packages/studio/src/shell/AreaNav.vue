<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue'
import { Settings } from 'lucide-vue-next'
import { AREAS, SETTINGS_PATH, type Area } from '../../shared/areas'
import type { ProfileSummary } from '../../shared/calendar'
import ProfilePicker from './ProfilePicker.vue'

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

/** On a phone the areas scroll sideways: keep the open one in view. */
const nav = ref<HTMLElement>()
async function revealOpen() {
  await nextTick()
  const open = nav.value?.querySelector<HTMLElement>('a[aria-current="page"]')
  open?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
}
onMounted(revealOpen)
watch(() => props.current.id, revealOpen)

/** A plain click opens the area here; a modified click (new tab, new window) is left to the browser. */
const plain = (event: MouseEvent) => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
function open(event: MouseEvent, area: Area) {
  if (!plain(event)) return
  event.preventDefault()
  emit('go', area)
}
function openSettings(event: MouseEvent) {
  if (!plain(event)) return
  event.preventDefault()
  emit('settings')
}
</script>

<template>
  <header class="masthead">
    <a class="wordmark" href="/" aria-label="Studio, Publishing" @click="open($event, AREAS[0])">
      <span class="mark" aria-hidden="true" />Studio
    </a>
    <nav ref="nav" aria-label="Areas">
      <ul>
        <li v-for="area in AREAS" :key="area.id">
          <a
            :href="area.path"
            :class="{ open: !settings && area.id === current.id, unbuilt: !area.built }"
            :aria-current="!settings && area.id === current.id ? 'page' : undefined"
            @click="open($event, area)"
          >
            <span class="label">{{ area.label }}</span>
            <template v-if="!area.built">{{ " " }}<span class="next">Next</span></template>
          </a>
        </li>
      </ul>
    </nav>
    <div class="tools">
      <ProfilePicker v-if="profiles && profiles.length > 1" :profiles="profiles" :profile="profile" @choose="emit('profile', $event)" />
      <span v-else-if="profiles && profiles.length === 1" class="only-profile" title="The profile you are working on">
        {{ profiles[0].label }}
      </span>
      <a
        class="settings-link"
        :class="{ open: settings }"
        :href="SETTINGS_PATH"
        aria-label="Settings"
        title="Settings: profiles, folders, queue"
        :aria-current="settings ? 'page' : undefined"
        @click="openSettings"
      >
        <Settings :size="20" aria-hidden="true" />
      </a>
    </div>
  </header>
</template>

<style scoped>
.masthead {
  position: sticky;
  z-index: 5;
  top: 0;
  display: flex;
  align-items: stretch;
  gap: 0 2rem;
  min-height: 3.5rem;
  padding: 0 clamp(1rem, 3vw, 2rem);
  background: var(--ink);
  color: var(--on-ink);
}
.wordmark {
  display: inline-flex;
  align-items: center;
  gap: 0.55rem;
  color: var(--on-ink);
  font-size: 1.625rem;
  font-weight: 900;
  font-stretch: var(--stretch-display);
  letter-spacing: 0.01em;
  line-height: 1;
  text-decoration: none;
  text-transform: uppercase;
}
.mark {
  width: 0.85rem;
  height: 0.85rem;
  background: var(--signal);
  /* A highlighter swatch: square, set slightly off the baseline. */
  transform: translateY(-0.05rem) rotate(-6deg);
}
nav {
  display: flex;
  min-width: 0;
}
ul {
  display: flex;
  align-items: stretch;
  gap: 0.25rem;
  margin: 0;
  padding: 0;
  list-style: none;
}
li {
  display: flex;
}
nav a {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0 0.85rem;
  color: var(--on-ink-soft);
  font-size: 0.9375rem;
  font-weight: 700;
  font-stretch: var(--stretch-label);
  letter-spacing: 0.06em;
  text-decoration: none;
  text-transform: uppercase;
  white-space: nowrap;
  transition: color var(--duration) var(--ease);
}
nav a::after {
  /* The highlighter bar under the open area. */
  content: '';
  position: absolute;
  inset: auto 0.85rem 0;
  height: 0.3rem;
  background: var(--signal);
  transform: scaleX(0);
  transform-origin: left;
  transition: transform 260ms var(--ease);
}
nav a:hover {
  color: var(--on-ink);
}
nav a.open {
  color: var(--on-ink);
}
nav a.open::after {
  transform: scaleX(1);
}
.next {
  padding: 0.1rem 0.35rem;
  border: 1px solid color-mix(in srgb, var(--on-ink-soft) 55%, transparent);
  border-radius: var(--radius-sm);
  color: var(--on-ink-soft);
  font-size: 0.625rem;
  font-weight: 650;
  letter-spacing: 0.08em;
}
nav a:focus-visible {
  outline-color: var(--signal);
  outline-offset: -4px;
  box-shadow: none;
}
.wordmark:focus-visible {
  outline-color: var(--signal);
  box-shadow: none;
}
/* The tools at the right: the open profile, then Settings. */
.tools {
  display: inline-flex;
  align-items: center;
  gap: 0.75rem;
  margin-left: auto;
}
/* One profile: its handle, in the selector's highlighter, with nothing to pick. */
.only-profile {
  color: var(--signal);
  font-size: 0.9375rem;
  font-weight: 700;
}
.settings-link {
  display: inline-grid;
  place-items: center;
  width: 2.25rem;
  height: 2.25rem;
  border: 1.5px solid transparent;
  border-radius: var(--radius-sm);
  color: var(--on-ink-soft);
  transition: color var(--duration) var(--ease), border-color var(--duration) var(--ease);
}
.settings-link:hover {
  color: var(--on-ink);
  border-color: var(--on-ink-soft);
}
.settings-link.open {
  border-color: var(--signal);
  background: var(--signal);
  color: var(--ink);
}
.settings-link:focus-visible {
  outline: 2px solid var(--signal);
  outline-offset: 2px;
  box-shadow: none;
}

@media (max-width: 899px) {
  .masthead {
    flex-direction: column;
    padding: 0;
  }
  .wordmark {
    padding: 0.7rem clamp(1rem, 3vw, 2rem) 0.2rem;
    font-size: 1.375rem;
  }
  nav {
    overflow-x: auto;
    scrollbar-width: none;
    padding: 0 calc(clamp(1rem, 3vw, 2rem) - 0.7rem);
  }
  nav a {
    min-height: 2.75rem;
    padding: 0 0.7rem;
    font-size: 0.8125rem;
  }
  nav a::after {
    inset: auto 0.7rem 0;
  }
  .tools {
    order: -1;
    position: absolute;
    top: 0.55rem;
    right: clamp(1rem, 3vw, 2rem);
    gap: 0.4rem;
  }
}
</style>
