<script setup lang="ts">
import { computed } from 'vue'
import type { PublishingOptions } from '../../../shared/publishingOptions'

/** The publishing options a queued item carries, read only: changing them is unschedule, change, schedule again. */
const props = defineProps<{ options: PublishingOptions }>()

const altTexts = computed(() =>
  (props.options.alt_text ?? []).flatMap((text, index) => (text === null ? [] : [`Slide ${index + 1}: ${text}`])),
)
</script>

<template>
  <dl class="options" aria-label="Publishing options">
    <template v-if="altTexts.length > 0">
      <dt>Alt text</dt>
      <dd><span v-for="text in altTexts" :key="text">{{ text }}</span></dd>
    </template>
    <template v-if="options.collaborators">
      <dt>Collaborators</dt>
      <dd>{{ options.collaborators.map((name) => `@${name}`).join(', ') }}</dd>
    </template>
    <template v-if="options.location_id">
      <dt>Location id</dt>
      <dd>{{ options.location_id }}</dd>
    </template>
    <template v-if="options.cover_url">
      <dt>Cover</dt>
      <dd>{{ options.cover_url }}</dd>
    </template>
    <template v-else-if="options.thumb_offset !== undefined">
      <dt>Cover frame</dt>
      <dd>{{ options.thumb_offset }} ms</dd>
    </template>
    <template v-if="options.share_to_feed === false">
      <dt>Feed</dt>
      <dd>Reels tab only</dd>
    </template>
  </dl>
</template>

<style scoped>
.options {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 0.45rem 1rem;
  margin: 0;
  font-size: 0.875rem;
  padding: .75rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-sm);
  background: var(--sheet);
}
dt {
  color: var(--ink-soft);
  font-size: 0.75rem;
  font-weight: 600;
  padding-top: 0.15rem;
}
dd {
  display: grid;
  gap: 0.2rem;
  margin: 0;
  overflow-wrap: anywhere;
}
</style>
