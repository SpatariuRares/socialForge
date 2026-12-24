<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { AudioLines, Download, LockKeyhole, Mic, RefreshCw, Trash2 } from 'lucide-vue-next'
import type { ProfileSummary } from '../../shared/calendar'
import { MAX_TEXT, type ChannelVoice, type VoiceClip } from '../../shared/voice'
import { voiceClient } from './api'
import VoiceUploader from './VoiceUploader.vue'

const props = defineProps<{ profile: ProfileSummary }>()
const controller = new AbortController()
const client = voiceClient(props.profile.id, controller.signal)
const voice = ref<ChannelVoice | null>()
const action = ref('')
const error = ref('')
const editing = ref(false)
const confirming = ref(false)
const script = ref('')
const take = ref<{ url: string; text: string }>()

function clearTake() {
  if (take.value) URL.revokeObjectURL(take.value.url)
  take.value = undefined
}
onBeforeUnmount(() => {
  controller.abort()
  clearTake()
})

async function run(name: string, operation: () => Promise<void>) {
  if (action.value) return
  action.value = name
  error.value = ''
  try { await operation() }
  catch (e) { error.value = e instanceof Error ? e.message : 'Voice is unavailable.' }
  finally { action.value = '' }
}

const load = () => run('load', async () => { voice.value = await client.read() })
onMounted(load)

function save(clips: VoiceClip[], clean: boolean) {
  return run('save', async () => {
    voice.value = await client.save(voice.value?.revision ?? null, clips, clean)
    editing.value = false
    clearTake()
  })
}

function remove() {
  return run('remove', async () => {
    await client.remove(voice.value!.revision)
    voice.value = null
    confirming.value = false
    script.value = ''
    clearTake()
  })
}

function speak(variation: boolean) {
  return run('speak', async () => {
    const text = script.value.trim()
    const audio = await client.speak(voice.value!.revision, text, variation)
    if (controller.signal.aborted) return
    clearTake()
    take.value = { url: URL.createObjectURL(audio), text }
  })
}
</script>

<template>
  <main class="voice">
    <header>
      <h1>Voice</h1>
      <p class="privacy"><LockKeyhole :size="14" aria-hidden="true" /> Audio stays on this device</p>
    </header>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="action === 'load'" role="status">Loading voice…</p>
    <button v-else-if="voice === undefined" class="button" @click="load">Try again</button>
    <div v-else class="workspace" :class="{ setup: !voice || editing }">
      <section class="panel source">
        <h2><Mic :size="20" aria-hidden="true" /> {{ editing ? 'Replace voice' : voice ? 'Channel voice' : 'Set up a voice' }}</h2>
        <p v-if="!voice || editing">
          Choose 3–30 seconds of clear speech from one speaker for <strong>{{ profile.label }}</strong>.
          Use your own voice or one you have permission to use.
        </p>
        <VoiceUploader v-if="!voice || editing" :replacing="!!voice" :saving="action === 'save'"
          @save="save" @cancel="editing = false; error = ''" />
        <template v-else>
          <div class="identity"><strong>{{ profile.label }}</strong><span>{{ voice.seconds.toFixed(2) }} s</span></div>
          <audio :src="'data:audio/wav;base64,' + voice.audio" controls aria-label="Saved reference" />
          <details>
            <summary>Reference transcript</summary>
            <p>{{ voice.transcript }}</p>
          </details>
          <template v-if="confirming">
            <p>Remove the recording and transcript for <strong>{{ profile.label }}</strong> from Studio?</p>
            <div class="actions">
              <button class="button" :disabled="!!action" @click="confirming = false">Cancel</button>
              <button class="button danger" :disabled="!!action" @click="remove">Remove voice</button>
            </div>
          </template>
          <div v-else class="actions">
            <button class="button" :disabled="!!action" @click="editing = true; error = ''">Replace</button>
            <button class="button danger" :disabled="!!action" @click="confirming = true"><Trash2 :size="15" aria-hidden="true" /> Remove</button>
          </div>
        </template>
      </section>

      <aside v-if="!voice || editing">
        <h2>For a clear voice</h2>
        <ol>
          <li>Pick a quiet recording without music or other voices.</li>
          <li>Trim each clip to a complete sentence. Keep the clips in speaking order.</li>
          <li>Write the exact words you hear, including any repetitions.</li>
        </ol>
        <p v-if="editing">The current voice stays active until you save the replacement.</p>
        <p v-else>Once saved, this voice is available only in <strong>{{ profile.label }}</strong>.</p>
      </aside>

      <section v-else class="panel studio">
        <h2><AudioLines :size="22" aria-hidden="true" /> Voiceover</h2>
        <div>
          <div class="identity"><label for="voice-script">Script</label><span>{{ script.length }} / {{ MAX_TEXT }}</span></div>
          <textarea id="voice-script" v-model="script" :maxlength="MAX_TEXT" :disabled="!!action" rows="6"
            placeholder="Write what you want the voice to say." />
        </div>
        <div class="actions">
          <button class="button primary" :disabled="!!action || !script.trim() || confirming" @click="speak(false)">
            {{ action === 'speak' ? 'Generating…' : 'Generate voiceover' }}
          </button>
          <button v-if="take?.text === script.trim()" class="button" :disabled="!!action || confirming" @click="speak(true)">
            <RefreshCw :size="15" aria-hidden="true" /> Try another take
          </button>
        </div>
        <p v-if="action === 'speak'" role="status">VoxCPM2 is reading your script. Stay on this page until the take is ready.</p>
        <div v-if="take" class="take">
          <div class="identity">
            <strong role="status">Latest take</strong>
            <a :href="take.url" :download="profile.id + '-voice.wav'"><Download :size="15" aria-hidden="true" /> Download WAV</a>
          </div>
          <audio :src="take.url" controls aria-label="Generated voiceover" />
          <p v-if="take.text !== script.trim()">{{ take.text }}</p>
          <p>Download to keep this take before leaving the page or generating another.</p>
        </div>
      </section>
    </div>
  </main>
</template>

<style scoped>
.voice { max-width: 1220px; padding: 2rem var(--gutter); overflow-wrap: anywhere; }
header, h2, .privacy, .identity, .actions, .take a { display: flex; align-items: center; gap: 0.6rem; }
header, .identity { justify-content: space-between; }
header, .actions { flex-wrap: wrap; }
header { margin-bottom: 1.65rem; }
h1, h2, p { margin: 0; }
h1 { font-size: clamp(1.7rem, 3vw, 2.25rem); letter-spacing: -0.045em; line-height: 1.1; }
h2 { font-size: 1.18rem; letter-spacing: -0.025em; }
h2 svg, .take a { color: var(--brand-strong); }
p, li { font-size: 0.94rem; line-height: 1.55; color: var(--ink-soft); }
.privacy, .identity span, .take p { font-size: 0.84rem; color: var(--ink-faint); }
.workspace { display: grid; grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr); align-items: start; gap: var(--gutter); }
.workspace.setup { grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr); }
.panel, .take { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1.2rem; }
.panel {
  background: var(--sheet);
  padding: clamp(1rem, 2.1vw, 1.65rem);
  border-radius: var(--radius-md);
  border: 1px solid var(--rule);
  box-shadow: var(--shadow-sm);
}
aside { padding: clamp(1rem, 2.1vw, 1.65rem) 0.5rem; }
aside h2 { font-size: 1rem; }
ol { display: grid; gap: 0.85rem; padding-left: 1.2rem; }
li { padding-inline-start: 0.25rem; }
li::marker { color: var(--brand); font-weight: 650; }
aside p, .take { border-top: 1px solid var(--rule); padding-top: 1rem; }
.identity, summary, .take a { font-size: 0.9rem; font-weight: 600; }
.identity span { white-space: nowrap; font-weight: 500; font-variant-numeric: tabular-nums; }
details p { margin-top: 0.65rem; }
.danger { color: var(--alert-ink); }
.take { gap: 0.85rem; }
.take a { gap: 0.3rem; }
#voice-script { margin-top: 0.5rem; font-size: 1rem; line-height: 1.55; }
.voice :deep(audio) { width: 100%; min-width: 0; height: 44px; }
.voice :deep(textarea), .voice :deep(input[type="number"]) {
  width: 100%;
  background: var(--sheet);
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  padding: 0.65rem;
  font-size: 0.95rem;
  font-weight: 400;
  resize: vertical;
}
.voice :deep([role="alert"]) { padding: 0.8rem; color: var(--alert-ink); background: var(--alert-soft); border-radius: var(--radius-sm); }
main > [role="alert"] { margin-bottom: 1rem; }
@media (max-width: 760px) {
  .workspace, .workspace.setup { grid-template-columns: minmax(0, 1fr); }
  .voice { padding-block: 1.3rem; }
  aside { padding-top: 0.4rem; }
}
</style>
