<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { CaptionMedia } from '../../../shared/postMedia'

const props = defineProps<{ caption?: CaptionMedia }>()

/** Instagram's feed shows about the first 125 characters, then "… more". */
const FOLD = 125
const HASHTAG = /(#[\p{L}\p{N}_]+)/u

const open = ref(false)
watch(
  () => props.caption?.text,
  () => (open.value = false),
)

const characters = computed(() => [...(props.caption?.text ?? '')])
const folded = computed(() => !open.value && characters.value.length > FOLD)
/** The folded text ends on a whole word when the first 125 characters hold one. */
function fold(): string {
  const head = characters.value.slice(0, FOLD).join('')
  const space = head.search(/\s\S*$/)
  return (space > 0 ? head.slice(0, space) : head).trimEnd()
}
const shown = computed(() => (folded.value ? fold() : (props.caption?.text ?? '')))
/** The shown text split into plain runs and hashtags (odd indexes). */
const parts = computed(() => shown.value.split(HASHTAG))

const number = (value: number) => value.toLocaleString('en-GB')
/** Above this many characters a caption is close to Instagram's limit: a warning, not yet a problem. */
const NEAR_LIMIT = 2000
const nearLimit = computed(() => {
  const caption = props.caption
  return caption !== undefined && caption.characters > NEAR_LIMIT && caption.characters <= caption.maxCharacters
})
</script>

<template>
  <section class="caption-preview" aria-labelledby="caption-preview-title">
    <h3 id="caption-preview-title">Caption</h3>
    <p v-if="!caption" class="problem">No caption: scheduling needs one.</p>
    <template v-else>
      <p class="text">
        <template v-for="(part, at) in parts" :key="at"
          ><span v-if="at % 2 === 1" class="hashtag">{{ part }}</span
          ><template v-else>{{ part }}</template></template
        ><button v-if="folded" type="button" class="more" @click="open = true">… more</button
        ><button v-else-if="characters.length > FOLD" type="button" class="more" @click="open = false">less</button>
      </p>
      <p class="counts">
        <span class="count characters" :class="{ over: caption.characters > caption.maxCharacters }"
          ><b>{{ number(caption.characters) }}</b> / {{ number(caption.maxCharacters) }} characters</span
        >
        <span class="count hashtags" :class="{ over: caption.hashtags > caption.maxHashtags }"
          ><b>{{ number(caption.hashtags) }}</b> / {{ number(caption.maxHashtags) }} hashtags</span
        >
      </p>
      <p v-if="nearLimit" class="caption-warning">{{ number(caption.characters) }} characters: close to the {{ number(caption.maxCharacters) }} limit.</p>
    </template>
  </section>
</template>

<style scoped>
.caption-preview {
  display: grid;
  gap: 0.5rem;
  padding: .875rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-md);
  background: var(--paper);
}
h3 {
  margin: 0;
  padding-bottom: 0.3rem;
  border-bottom: 1px solid var(--rule);
  font-size: 0.9rem;
  font-weight: 650;
}
.text {
  margin: 0;
  max-width: 65ch;
  font-size: 0.875rem;
  line-height: 1.45;
  white-space: pre-line;
  overflow-wrap: anywhere;
}
.hashtag {
  font-weight: 650;
  text-decoration: underline;
  text-decoration-color: var(--rule-strong);
  text-underline-offset: 0.2em;
}
.more {
  margin-left: 0.25rem;
  padding: 0;
  border: 0;
  background: none;
  color: var(--ink-soft);
  font: inherit;
  font-weight: 650;
  cursor: pointer;
}
.more:hover {
  color: var(--ink);
  text-decoration: underline;
  text-underline-offset: 0.2em;
}
.counts {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem 1rem;
  margin: 0;
  color: var(--ink-soft);
  font-size: 0.6875rem;
  font-weight: 700;
  font-stretch: var(--stretch-label);
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.count b {
  color: var(--ink);
  font-size: 1.125rem;
  font-weight: 850;
  font-stretch: var(--stretch-display);
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.02em;
}
.count.over,
.count.over b {
  color: var(--alert);
}
.count.over b {
  padding: 0 0.2rem;
  border-radius: 2px;
  background: var(--alert-soft);
}
.caption-warning {
  margin: 0;
  color: var(--warn);
  font-size: 0.8125rem;
  font-weight: 600;
}
.problem {
  margin: 0;
  padding: 0.5rem 0.65rem;
  border-radius: var(--radius-sm);
  background: var(--warn-soft);
  color: var(--warn);
  font-size: 0.8125rem;
  font-weight: 600;
}
</style>
