<script setup lang="ts">
import { ref, watch } from 'vue'
import type { ProfileSummary } from '../shared/calendar'
import { useArea } from './shell/useArea'
import { activeProfile, loadProfiles, openProfile, storedProfile } from './shell/profile'
import AreaNav from './shell/AreaNav.vue'
import ComingArea from './shell/ComingArea.vue'
import PublishingView from './publishing/PublishingView.vue'

const { area, go } = useArea()

/** The profiles, read once a built area opens: an area coming next loads nothing. */
const profiles = ref<ProfileSummary[]>([])
const profile = ref<string>()
const ready = ref(false)
let loading: Promise<void> | undefined
watch(
  () => area.value.built,
  (built) => {
    if (!built || loading) return
    loading = loadProfiles().then((list) => {
      profiles.value = list
      profile.value = storedProfile(list)
      openProfile(profile.value, list)
      ready.value = true
    })
  },
  { immediate: true },
)

function choose(id: string) {
  profile.value = id
  openProfile(id, profiles.value)
}
</script>

<template>
  <AreaNav :current="area" :profiles="profiles" :profile="profile" @go="go" @profile="choose" />
  <template v-if="area.id === 'publishing'">
    <!-- Keyed by the profile's API: switching profile reloads the calendar and the queue of that profile only. -->
    <PublishingView v-if="ready" :key="activeProfile.apiBase" />
  </template>
  <ComingArea v-else :key="area.id" :area="area" />
</template>
