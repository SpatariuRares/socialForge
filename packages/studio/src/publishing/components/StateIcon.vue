<script setup lang="ts">
import { CircleCheck, CircleDashed, CircleDot, CircleX, Clock, ExternalLink } from 'lucide-vue-next'
import type { PostState } from '../../../shared/postStates'

defineProps<{ state: PostState; size?: number }>()
const icons = {
  draft: CircleDashed,
  ready: CircleDot,
  queued: Clock,
  published: CircleCheck,
  'published-elsewhere': ExternalLink,
  failed: CircleX,
}
</script>

<template>
  <component :is="icons[state]" :size="size ?? 12" :stroke-width="2.5" aria-hidden="true" />
</template>
