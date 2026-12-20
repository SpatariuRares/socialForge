<script setup lang="ts">
import { useArea } from './shell/useArea'
import AreaNav from './shell/AreaNav.vue'
import ComingArea from './shell/ComingArea.vue'
import PublishingView from './publishing/PublishingView.vue'

const { area, go } = useArea()
</script>

<template>
  <AreaNav :current="area" @go="go" />
  <PublishingView v-if="area.id === 'publishing'" />
  <ComingArea v-else :key="area.id" :area="area" />
</template>
