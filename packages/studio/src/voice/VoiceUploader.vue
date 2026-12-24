<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { Upload, X } from 'lucide-vue-next'
import { MAX_AUDIO_BYTES, MAX_FILES, MAX_TRANSCRIPT, type VoiceClip } from '../../shared/voice'

const props = defineProps<{ replacing: boolean; saving: boolean }>()
const emit = defineEmits<{ save: [clips: VoiceClip[], clean: boolean]; cancel: [] }>()
interface Selection {
  file: File
  url: string
  duration?: number
  start: number
  end?: number
  transcript: string
  prepared: boolean
}

const picker = ref<HTMLInputElement>()
const clips = ref<Selection[]>([])
const clean = ref(false)
const reading = ref(false)
const busy = computed(() => reading.value || props.saving)
const problem = ref('')
const drag = ref(false)
const seconds = computed(() => clips.value.reduce((sum, c) => sum + ((c.end || 0) - c.start), 0))
const valid = computed(() => seconds.value >= 3 && seconds.value <= 30 && clips.value.every(c =>
  Number.isFinite(c.start) && c.start >= 0 && c.end && c.end > c.start && (!c.duration || c.end <= c.duration) && c.transcript.trim(),
))
let disposed = false
onBeforeUnmount(() => {
  disposed = true
  for (const clip of clips.value) URL.revokeObjectURL(clip.url)
})

async function add(files?: FileList | null) {
  drag.value = false
  if (!files?.length || busy.value) return
  const all = Array.from(files)
  if (picker.value) picker.value.value = ''
  const media = all.filter(file => !/\.txt$/i.test(file.name))
  const notes = all.filter(file => /\.txt$/i.test(file.name))
  problem.value = ''
  if (notes.length && (notes.length !== 1 || media.length !== 1 || notes[0].size > 8192)) {
    problem.value = 'Select one recording together with its transcript file.'
    return
  }
  const combined = [...clips.value.map(c => c.file), ...media]
  if (combined.length > MAX_FILES || combined.reduce((sum, file) => sum + file.size, 0) > MAX_AUDIO_BYTES) {
    problem.value = 'Use up to five recordings totalling 16 MB.'
    return
  }
  reading.value = true
  try {
    const transcript = notes.length ? (await notes[0].text()).trim() : ''
    if (transcript.length > MAX_TRANSCRIPT) {
      problem.value = 'Use up to ' + MAX_TRANSCRIPT + ' characters per transcript.'
      return
    }
    if (disposed) return
    for (const file of media) {
      clips.value.push({
        file, url: URL.createObjectURL(file), start: 0, transcript,
        prepared: !!transcript && file.name.toLowerCase() === 'reference.wav',
      })
    }
  } catch {
    problem.value = 'Could not read the transcript. Try pasting the text instead.'
  } finally { reading.value = false }
}

function loaded(clip: Selection, event: Event) {
  const duration = (event.target as HTMLAudioElement).duration
  if (!Number.isFinite(duration)) return
  clip.duration = duration
  clip.end ??= Math.min(duration, 30)
}

function discard(index: number) {
  URL.revokeObjectURL(clips.value[index].url)
  clips.value.splice(index, 1)
  problem.value = ''
}

function audioData(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = reject
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.readAsDataURL(file)
  })
}

async function submit() {
  if (!valid.value || busy.value) return
  reading.value = true
  problem.value = ''
  try {
    const data = await Promise.all(clips.value.map(async c => ({
      start: c.start, end: c.end!, transcript: c.transcript.trim(), audio: await audioData(c.file),
      prepared: c.prepared && c.start === 0 && c.end === c.duration && clips.value.length === 1,
    })))
    if (!disposed) emit('save', data, clean.value)
  } catch {
    problem.value = 'Could not read a recording. Select the file again.'
  } finally { reading.value = false }
}
</script>

<template>
  <form @submit.prevent="submit">
    <fieldset :disabled="busy">
      <legend class="sr-only">Reference recordings</legend>
      <input ref="picker" hidden type="file" multiple accept="audio/*,.wav,.mp3,.m4a,.mp4,.mov,.webm,.flac,.ogg,.txt" @change="add(picker?.files)" />
      <button v-if="clips.length < MAX_FILES" type="button" class="drop" :class="{ drag }" @click="picker?.click()"
        @dragover.prevent="drag = true" @dragleave="drag = false" @drop.prevent="add($event.dataTransfer?.files)">
        <Upload :size="21" aria-hidden="true" />
        <strong>{{ clips.length ? 'Add another recording' : 'Choose recordings' }}</strong>
        <span>or drop audio or MP4 files here · 16 MB total</span>
      </button>
      <p v-if="!clips.length" class="hint">Already have a Voice Clone profile? Select reference.wav and transcript.txt together.</p>
      <section v-for="(clip, i) of clips" :key="clip.url">
        <div class="row">
          <strong>{{ clip.file.name }}</strong>
          <button type="button" class="button icon-only" :aria-label="'Remove ' + clip.file.name" @click="discard(i)"><X :size="16" /></button>
        </div>
        <audio controls :src="clip.url" :aria-label="'Recording ' + (i + 1)" preload="metadata" @loadedmetadata="loaded(clip, $event)" />
        <div class="times">
          <label>Start (s)<input v-model.number="clip.start" type="number" step="any" min="0" :max="clip.duration" required /></label>
          <label>End (s)<input v-model.number="clip.end" type="number" step="any" min="0" :max="clip.duration" required /></label>
        </div>
        <label>Transcript
          <textarea v-model="clip.transcript" :maxlength="MAX_TRANSCRIPT" rows="3" placeholder="Type exactly what is said in this selection." required />
        </label>
      </section>
      <div v-if="clips.length" class="row options">
        <label><input v-model="clean" type="checkbox" /> Reduce background noise</label>
        <span :class="{ invalid: seconds < 3 || seconds > 30 }">{{ seconds.toFixed(2) }} s selected · 3–30 s total</span>
      </div>
      <p v-if="problem" role="alert">{{ problem }}</p>
      <div v-if="clips.length || replacing" class="row buttons">
        <button v-if="replacing" type="button" class="button" @click="emit('cancel')">Cancel</button>
        <button v-if="clips.length" class="button primary" :disabled="busy || !valid">
          {{ saving ? 'Preparing voice…' : replacing ? 'Replace voice' : 'Save voice' }}
        </button>
      </div>
    </fieldset>
  </form>
</template>

<style scoped>
fieldset, section { display: grid; min-width: 0; gap: 1rem; margin: 0; padding: 0; border: 0; }
.drop {
  display: grid;
  place-items: center;
  gap: 0.4rem;
  padding: 1.6rem 1rem;
  border: 1.5px dashed var(--rule-strong);
  border-radius: var(--radius-md);
  color: var(--brand-strong);
  background: var(--paper);
  font-size: 0.94rem;
}
.drop:hover, .drop.drag { border-color: var(--brand); background: var(--signal-soft); }
.drop span, .hint, .options { font-size: 0.86rem; color: var(--ink-soft); }
.hint { margin: 0; }
.row, .times { display: flex; align-items: center; justify-content: space-between; gap: 0.65rem; }
.row strong { overflow-wrap: anywhere; font-size: 0.94rem; }
.row button { flex-shrink: 0; }
section { border-bottom: 1px solid var(--rule); padding-bottom: 1.25rem; }
section label { display: grid; gap: 0.35rem; font-size: 0.875rem; font-weight: 600; }
.times label { flex: 1; min-width: 0; }
.options, .buttons { flex-wrap: wrap; }
.options label { display: flex; align-items: center; gap: 0.35rem; }
.invalid { color: var(--alert-ink); }
.buttons { justify-content: end; }
</style>
