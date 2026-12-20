<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Format } from '../../../shared/calendar'
import type { PostMedia } from '../../../shared/postMedia'
import { MAX_ALT_TEXT, MAX_COLLABORATORS, type PublishingOptions } from '../../../shared/publishingOptions'

/** Facebook's help page on finding a Page ID: Instagram Login cannot search places by name. */
const FIND_PAGE_ID = 'https://www.facebook.com/help/1503421039731588'

/**
 * The publishing options of a post about to be scheduled: alt text for each
 * image, collaborators, a location id, and for a reel its cover frame and
 * share to feed. Only what the owner set is sent; the server cleans it up
 * and applies the defaults (the reel's cover frame of `handoff.json`).
 */
const props = defineProps<{
  format: Format
  /** The post's media, for its slides and its cover moment; undefined until it loads. */
  media?: PostMedia
}>()
const options = defineModel<PublishingOptions | undefined>()

const own = computed(() => props.media?.formats.find((entry) => entry.format === props.format))
/** One entry per published file: whether it takes an alt text (an image) or not (a video slide). */
const files = computed<{ label: string; image: boolean }[] | undefined>(() => {
  const entry = own.value
  if (entry?.format === 'carousel') return entry.slides.map((slide) => ({ label: `slide ${slide.number}`, image: slide.media?.kind !== 'video' }))
  if (entry?.format === 'image') return [{ label: 'the image', image: true }]
  return undefined
})
const coverMs = computed(() => (own.value?.format === 'reel' ? own.value.coverMs : undefined))

const altTexts = ref<string[]>([])
const collaborators = ref('')
const location = ref('')
const coverFrame = ref<string | number>('')
const shareToFeed = ref(true)
watch(coverMs, (value) => (coverFrame.value = value === undefined ? '' : String(value)), { immediate: true })

// Options prepared earlier (kept until the post is scheduled) fill the fields again.
const prepared = options.value
if (prepared) {
  if (prepared.alt_text) altTexts.value = prepared.alt_text.map((text) => text ?? '')
  if (prepared.collaborators) collaborators.value = prepared.collaborators.join(' ')
  if (prepared.location_id) location.value = prepared.location_id
  if (prepared.thumb_offset !== undefined) {
    const frame = prepared.thumb_offset
    watch(coverMs, () => (coverFrame.value = String(frame)), { immediate: true })
  }
  if (prepared.share_to_feed === false) shareToFeed.value = false
}

watch(
  [altTexts, collaborators, location, coverFrame, shareToFeed, files],
  () => {
    const next: PublishingOptions = {}
    if (props.format !== 'reel' && files.value && altTexts.value.some((text) => text?.trim())) {
      next.alt_text = files.value.map((entry, index) => (entry.image && altTexts.value[index]?.trim() ? altTexts.value[index] : null))
    }
    const names = collaborators.value.split(/[\s,]+/).filter((name) => name !== '')
    if (names.length > 0) next.collaborators = names
    if (location.value.trim() !== '') next.location_id = location.value.trim()
    if (props.format === 'reel') {
      // A number input's v-model gives a number once edited.
      const frame = String(coverFrame.value).trim()
      if (frame !== '' && frame !== String(coverMs.value ?? '')) next.thumb_offset = Number(frame)
      if (!shareToFeed.value) next.share_to_feed = false
    }
    options.value = Object.keys(next).length > 0 ? next : undefined
  },
  { deep: true, immediate: true },
)
</script>

<template>
  <fieldset class="publishing-options">
    <legend>Publishing options</legend>
    <template v-if="format !== 'reel'">
      <template v-if="files">
        <template v-for="(entry, index) in files" :key="entry.label">
          <label v-if="entry.image">
            Alt text of {{ entry.label }}
            <textarea
              v-model="altTexts[index]"
              class="alt-text"
              rows="2"
              :maxlength="MAX_ALT_TEXT"
              :aria-label="`Alt text of ${entry.label}`"
            ></textarea>
          </label>
        </template>
      </template>
      <p v-else class="hint">Alt text needs the post's slides, which have not loaded.</p>
    </template>
    <label>
      Collaborators
      <input v-model="collaborators" class="collaborators" type="text" placeholder="@user1, @user2" />
      <span class="hint">Up to {{ MAX_COLLABORATORS }} Instagram usernames, separated by commas, invited as collaborators.</span>
    </label>
    <label>
      Location id
      <input v-model="location" class="location" type="text" inputmode="numeric" placeholder="110123456789012" />
      <span class="hint">
        The number of the Facebook Page of the place (a shop, a venue, a city), for example 110123456789012. The Page must have an address.
        <a :href="FIND_PAGE_ID" target="_blank" rel="noopener noreferrer">How to find a Page ID</a>
      </span>
    </label>
    <template v-if="format === 'reel'">
      <label>
        Cover frame (ms)
        <input v-model="coverFrame" class="cover-frame" type="number" min="0" step="1" />
        <span class="hint">{{ coverMs === undefined ? 'Empty: the first frame.' : "From ReelForge's cover moment." }}</span>
      </label>
      <label class="check"><input v-model="shareToFeed" class="share-to-feed" type="checkbox" /> Share to feed</label>
    </template>
  </fieldset>
</template>

<style scoped>
.publishing-options {
  display: grid;
  gap: .75rem;
  margin: 0;
  padding: 0.6rem 0 0;
  border: 0;
  border-top: 1px solid var(--rule);
  padding-top: .75rem;
  border-color: var(--rule);
}
legend {
  padding: 0;
  font-weight: 650;
}
label {
  display: grid;
  gap: 0.25rem;
  color: var(--ink-soft);
  font-weight: 600;
}
.check {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  color: var(--ink);
  min-height: 2.5rem;
}
input:not([type='checkbox']),
textarea {
  min-height: 2.25rem;
  padding: 0.35rem 0.5rem;
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  font: inherit;
  color: var(--ink);
}
.hint {
  margin: 0;
  color: var(--ink-soft);
  font-weight: 400;
  font-size: 0.8125rem;
}

input:not([type='checkbox']), textarea {
  width: 100%;
  min-width: 0;
  min-height: 2.625rem;
  padding: .55rem .65rem;
  border-color: var(--rule);
  border-radius: var(--radius-sm);
  background: var(--sheet);
}
</style>
