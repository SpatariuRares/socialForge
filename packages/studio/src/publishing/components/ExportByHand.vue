<script setup lang="ts">
import { computed, ref } from 'vue'
import { ClipboardCopy, Download } from 'lucide-vue-next'
import type { CalendarPost } from '../../../shared/calendar'
import { exportUrl, type PostMedia } from '../../../shared/postMedia'
import { api } from '../../shell/profile'

/**
 * Plan B, when Studio cannot publish a post automatically (over 10 slides,
 * or a queued item that failed): download its slides in order as one ZIP,
 * or its reel or image, and copy its caption, to publish it by hand.
 */
const props = defineProps<{ post: CalendarPost; media: PostMedia; instagramSync?: boolean }>()

const own = computed(() => props.media.formats[0])
const problem = computed(() => {
  const format = own.value
  if (!format) return 'nothing to export.'
  return format.format === 'carousel' ? (format.problem ?? format.slides.find((slide) => slide.problem)?.problem) : format.problem
})
const label = computed(() => {
  const format = own.value
  if (format?.format === 'carousel') return `Download ${format.slides.length} slides (ZIP)`
  return format?.format === 'reel' ? 'Download the reel' : 'Download the image'
})
const href = computed(() => {
  const cfs = [props.post.cf, ...(props.post.alsoIn ?? []).map((entry) => entry.cf)].filter((cf) => cf !== '')
  return api(exportUrl([...new Set(cfs)], own.value?.format ?? props.post.kind))
})

const copied = ref<'copied' | 'failed'>()
async function copyCaption(): Promise<void> {
  try {
    await navigator.clipboard.writeText(props.media.caption?.text ?? '')
    copied.value = 'copied'
  } catch {
    copied.value = 'failed'
  }
}
</script>

<template>
  <section class="export" aria-labelledby="export-title">
    <h3 id="export-title">Publish by hand</h3>
    <p v-if="problem" class="export-problem">Cannot export: {{ problem }}</p>
    <div class="actions">
      <a v-if="!problem" class="button download" :href="href" download>
        <Download :size="15" aria-hidden="true" />{{ label }}
      </a>
      <button v-if="media.caption" type="button" class="button copy-caption" @click="copyCaption">
        <ClipboardCopy :size="15" aria-hidden="true" />{{ copied === 'copied' ? 'Caption copied' : 'Copy caption' }}
      </button>
    </div>
    <p v-if="copied === 'failed'" class="export-problem" role="alert">The browser refused the clipboard: select the caption above and copy it.</p>
    <p v-if="instagramSync" class="after">Post on the planned day and keep the first line of the caption so Studio can match it.</p>
    <p v-else class="after">After publishing by hand, mark it as published with its link.</p>
  </section>
</template>

<style scoped>
.export {
  display: grid;
  gap: .75rem;
  padding: 1rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-md);
  background: var(--sheet);
}
h3 {
  margin: 0;
  padding-bottom: 0.3rem;
  border-bottom: 1px solid var(--rule);
  font-size: 0.9rem;
  font-weight: 650;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: .5rem;
}
.actions .button {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  min-height: 2.5rem;
  padding: 0 0.9rem;
  text-decoration: none;
  border-radius: var(--radius-sm);
}
.export-problem {
  margin: 0;
  color: var(--alert-ink);
  font-size: 0.8125rem;
  font-weight: 600;
}
.after {
  margin: 0;
  color: var(--ink-soft);
  font-size: 0.8125rem;
}
</style>
