<script setup lang="ts">
import { ref } from 'vue'
import { CircleX, ExternalLink } from 'lucide-vue-next'
import type { CredentialsStatus } from '../../../shared/credentials'
import { postJson, postTo } from './api'

const props = defineProps<{
  cancellable?: boolean
  buckets?: { queue: string; media: string }
  /** The credentials route of a profile that is not the open one (setup); the open profile's by default. */
  url?: string
}>()

/** Where R2 API tokens are made: the dashboard's R2 page for the signed-in account, and the docs (developers.cloudflare.com/r2/api/tokens/). */
const R2_DASHBOARD = 'https://dash.cloudflare.com/?to=/:account/r2/overview'
const R2_TOKEN_DOCS = 'https://developers.cloudflare.com/r2/api/tokens/'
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
    const { ok, data } = props.url ? await postTo(props.url, body) : await postJson('/api/credentials', body)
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
    <ol class="steps" aria-label="Where to find the keys">
      <li>
        Open <a class="dashboard-link" :href="R2_DASHBOARD" target="_blank" rel="noopener noreferrer">R2 in the Cloudflare dashboard<ExternalLink :size="12" aria-hidden="true" /></a>,
        then <strong>Manage</strong> next to <strong>API Tokens</strong>, and create an API token.
      </li>
      <li>
        Give it <strong>Object Read &amp; Write</strong>, scoped to
        <template v-if="buckets">the buckets <code>{{ buckets.queue }}</code> and <code>{{ buckets.media }}</code></template>
        <template v-else>this profile's queue and media buckets</template>.
      </li>
      <li>
        Copy the <strong>Access Key ID</strong> and the <strong>Secret Access Key</strong>: Cloudflare shows the secret only once.
        <a class="docs-link" :href="R2_TOKEN_DOCS" target="_blank" rel="noopener noreferrer">Cloudflare's guide<ExternalLink :size="12" aria-hidden="true" /></a>
      </li>
    </ol>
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
.steps {
  grid-column: 1 / -1;
  display: grid;
  gap: 0.3rem;
  margin: 0 0 0.2rem;
  padding-left: 1.25rem;
  line-height: 1.45;
}
.steps li::marker {
  font-weight: 850;
  font-stretch: var(--stretch-display);
  font-variant-numeric: tabular-nums;
}
.steps a {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  color: var(--ink);
  font-weight: 650;
  text-decoration: underline;
  text-decoration-thickness: 1.5px;
  text-underline-offset: 2px;
}
.steps a:hover {
  background: var(--signal-soft);
}
.steps code {
  font-family: inherit;
  font-weight: 650;
  font-size: 0.8125rem;
  padding: 0.05rem 0.3rem;
  border-radius: 2px;
  background: var(--sheet-sunk);
  overflow-wrap: anywhere;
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
