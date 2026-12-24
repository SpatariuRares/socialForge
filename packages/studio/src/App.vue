<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { CircleAlert } from 'lucide-vue-next'
import type { ProfileSummary } from '../shared/calendar'
import { DEFAULT_AREA } from '../shared/areas'
import type { SetupState } from '../shared/setup'
import { useArea } from './shell/useArea'
import { activeProfile, loadProfiles, openProfile, storedProfile } from './shell/profile'
import AreaNav from './shell/AreaNav.vue'
import ComingArea from './shell/ComingArea.vue'
import PublishingView from './publishing/PublishingView.vue'
import IdeaLakeView from './ideas/IdeaLakeView.vue'
import AnalyticsView from './analytics/AnalyticsView.vue'
import VoiceView from './voice/VoiceView.vue'
import SetupView from './setup/SetupView.vue'
import SettingsView from './setup/SettingsView.vue'
import { loadSetup } from './setup/api'

const { area, settings, go, goSettings } = useArea()

/** The profiles, read once a built area or Settings opens: an area coming next loads nothing. */
const profiles = ref<ProfileSummary[]>([])
const setup = ref<SetupState>()
const profile = ref<string>()
const ready = ref(false)
let loading: Promise<void> | undefined

/** Read the profiles again and open `prefer`, the one open before, or the one chosen last time. */
async function reload(prefer?: string) {
  const [list, state] = await Promise.all([loadProfiles(), loadSetup()])
  profiles.value = list
  setup.value = state
  const wanted = prefer ?? profile.value
  profile.value = list.some((entry) => entry.id === wanted) ? wanted : storedProfile(list)
  openProfile(profile.value, list)
  ready.value = true
}

watch(
  () => area.value.built || settings.value,
  (needed) => {
    if (!needed || loading) return
    loading = reload()
  },
  { immediate: true },
)

/** No profile yet and Studio keeps them: the first run, setup before anything else. */
const firstRun = computed(() => ready.value && setup.value?.managed === 'studio' && setup.value.profiles.length === 0)
const selected = computed(() => profiles.value.find((entry) => entry.id === profile.value))
const problem = computed(() => selected.value?.problem)

function choose(id: string) {
  profile.value = id
  openProfile(id, profiles.value)
}

/** The first profile is set up: its calendar opens. */
async function setUp(id: string) {
  await reload(id)
  go(DEFAULT_AREA)
}

async function settingsChanged(state: SetupState) {
  setup.value = state
  await reload()
}

function openFromSettings(id: string) {
  choose(id)
  go(DEFAULT_AREA)
}
</script>

<template>
  <AreaNav :current="area" :profiles="profiles" :profile="profile" :settings="settings" @go="go" @profile="choose" @settings="goSettings" />
  <SetupView v-if="firstRun && setup" :setup="setup" @done="setUp" />
  <template v-else-if="settings">
    <SettingsView v-if="ready && setup" :setup="setup" :profiles="profiles" @changed="settingsChanged" @open="openFromSettings" />
  </template>
  <template v-else-if="area.built">
    <p v-if="problem" role="alert" class="profile-problem">
      <CircleAlert :size="16" aria-hidden="true" />This profile cannot be read: {{ problem }}.
      <a href="/settings" @click.prevent="goSettings">Fix it in Settings</a>
    </p>
    <!-- Keyed by the profile's API: switching profile reloads that profile's ideas, or its calendar and queue, only. -->
    <template v-if="ready">
      <IdeaLakeView v-if="area.id === 'ideas'" :key="activeProfile.apiBase" @settings="goSettings" />
      <AnalyticsView v-else-if="area.id === 'analytics'" :key="activeProfile.apiBase" />
      <template v-else-if="area.id === 'voice'">
        <VoiceView v-if="selected" :key="selected.id" :profile="selected" />
        <p v-else role="alert" class="profile-problem">Choose a Studio profile to use Voice.</p>
      </template>
      <PublishingView v-else :key="activeProfile.apiBase" />
    </template>
  </template>
  <ComingArea v-else :key="area.id" :area="area" />
</template>

<style scoped>
.profile-problem {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
  max-width: calc(1440px - 2 * clamp(1rem, 3vw, 2rem));
  margin: 1rem clamp(1rem, 3vw, 2rem) 0;
  padding: 0.75rem 1rem;
  border: 1.5px solid var(--alert);
  border-radius: var(--radius-md);
  background: var(--alert-soft);
  color: var(--alert-ink);
  font-weight: 650;
}
.profile-problem a {
  color: var(--alert-ink);
  text-decoration-thickness: 1.5px;
}
</style>
