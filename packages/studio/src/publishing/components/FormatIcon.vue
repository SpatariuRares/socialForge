<script setup lang="ts">
import { Film, GalleryHorizontalEnd, Image } from 'lucide-vue-next'
import type { Format } from '../../../shared/calendar'

defineProps<{ kind: Format; size?: number }>()
const icons = { reel: Film, carousel: GalleryHorizontalEnd, image: Image }
</script>

<template>
  <component :is="icons[kind]" :size="size ?? 14" :stroke-width="2.25" aria-hidden="true" />
</template>
