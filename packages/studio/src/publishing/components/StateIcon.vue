<script setup lang="ts">
import { CircleCheck, CircleDashed, Clock } from 'lucide-vue-next'
import type { ReleaseState } from '../../../shared/calendar'

defineProps<{ state: ReleaseState; size?: number }>()
const icons = { published: CircleCheck, queued: Clock, planned: CircleDashed }
</script>

<template>
  <component :is="icons[state]" :size="size ?? 12" :stroke-width="2.5" aria-hidden="true" />
</template>
