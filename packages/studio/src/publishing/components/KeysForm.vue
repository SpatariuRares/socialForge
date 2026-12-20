<script setup lang="ts">
import { ref } from 'vue'
import { CircleX } from 'lucide-vue-next'
import type { CredentialsStatus } from '../../../shared/credentials'
import { postJson } from './api'

defineProps<{ cancellable?: boolean }>()
const emit = defineEmits<{ saved: [status: CredentialsStatus]; cancel: [] }>()

const accessKeyId = ref('')
const secretAccessKey = ref('')
const busy = ref(false)
const error = ref('')

/** Send the keys once: the server tests them on both buckets before keeping them. The fields are emptied either way. */
async function submit() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  const body = { accessKeyId: accessKeyId.value, secretAccessKey: secretAccessKey.value }
  accessKeyId.value = ''
  secretAccessKey.value = ''
  try {
    const { ok, data } = await postJson('/api/credentials', body)
    if (ok) emit('saved', data as unknown as CredentialsStatus)
    else error.value = typeof data.error === 'string' ? data.error : 'Studio could not save the keys.'
  } catch {
    error.value = 'Studio did not answer: nothing was saved.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <form class="keys-form" autocomplete="off" @submit.prevent="submit">
    <label>
      <span>Access key id</span>
      <input v-model="accessKeyId" name="accessKeyId" type="text" spellcheck="false" autocapitalize="off" autocomplete="off" required :disabled="busy" />
    </label>
    <label>
      <span>Secret access key</span>
      <input v-model="secretAccessKey" name="secretAccessKey" type="password" autocomplete="off" required :disabled="busy" />
    </label>
    <div class="actions">
      <button type="submit" class="button primary" :disabled="busy">{{ busy ? 'Testing the buckets…' : 'Test and save' }}</button>
      <button v-if="cancellable" type="button" class="button" :disabled="busy" @click="emit('cancel')">Cancel</button>
    </div>
    <p v-if="error" role="alert" class="error"><CircleX :size="14" aria-hidden="true" />{{ error }}</p>
  </form>
</template>

<style scoped>
.keys-form {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.6fr) auto;
  align-items: end;
  gap: 0.6rem 0.75rem;
}
label {
  display: grid;
  gap: 0.3rem;
}
label span {
  font-size: 0.6875rem;
  font-weight: 700;
  font-stretch: var(--stretch-label);
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
input {
  min-width: 0;
  min-height: 2.5rem;
  padding: 0.45rem 0.6rem;
  border: 1.5px solid var(--ink);
  border-radius: var(--radius-sm);
  background: var(--sheet);
  color: var(--ink);
  font: inherit;
  font-variant-numeric: tabular-nums;
}
input:disabled {
  border-color: var(--rule-strong);
  color: var(--ink-faint);
}
.actions {
  display: flex;
  gap: 0.5rem;
}
.actions .button {
  min-height: 2.5rem;
}
.error {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 0.4rem;
  margin: 0;
  color: var(--alert-ink);
  font-weight: 650;
}
@media (max-width: 899px) {
  .keys-form {
    grid-template-columns: minmax(0, 1fr);
  }
  .actions .button.primary {
    flex: 1;
  }
}
</style>
