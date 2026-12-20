<script setup lang="ts">
import { computed, ref } from 'vue'
import { CircleX, KeyRound } from 'lucide-vue-next'
import type { CredentialsStatus } from '../../../shared/credentials'
import { postJson } from './api'
import KeysForm from './KeysForm.vue'

/** Scheduling is connected: where its R2 keys come from, and, when Studio keeps them, replace or remove. */
const props = defineProps<{ status: CredentialsStatus }>()
const emit = defineEmits<{ changed: [status: CredentialsStatus] }>()

const open = ref(false)
const step = ref<'menu' | 'replace' | 'remove'>('menu')
const busy = ref(false)
const error = ref('')

const label = computed(() => (props.status.source === 'store' ? `Keys in the ${props.status.store.name}` : 'Keys from the environment'))

function toggle() {
  open.value = !open.value
  step.value = 'menu'
  error.value = ''
}

function done(status: CredentialsStatus) {
  open.value = false
  emit('changed', status)
}

async function remove() {
  busy.value = true
  error.value = ''
  try {
    const { ok, data } = await postJson('/api/credentials/remove', {})
    if (ok) done(data as unknown as CredentialsStatus)
    else error.value = typeof data.error === 'string' ? data.error : 'Studio could not remove the keys.'
  } catch {
    error.value = 'Studio did not answer: the keys are still kept.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="keys-menu">
    <button type="button" class="keys-toggle" :aria-expanded="open" aria-controls="keys-panel" @click="toggle">
      <KeyRound :size="13" aria-hidden="true" />{{ label }}
    </button>
    <section v-if="open" id="keys-panel" class="keys-panel" aria-labelledby="keys-title">
      <h2 id="keys-title">R2 keys</h2>
      <template v-if="status.source === 'env'">
        <p>
          Read from <code>{{ status.variables.accessKeyId }}</code> and <code>{{ status.variables.secretAccessKey }}</code>, for this session only.
        </p>
        <p v-if="!status.store.available" class="note">No credential store: {{ status.store.reason }}.</p>
        <p v-else class="note">Unset them and restart to enter keys that Studio keeps in the {{ status.store.name }}.</p>
      </template>
      <template v-else-if="step === 'menu'">
        <p>
          Kept in the {{ status.store.name }} and tested on <code>{{ status.buckets?.queue }}</code> and <code>{{ status.buckets?.media }}</code>.
        </p>
        <div class="actions">
          <button type="button" class="button replace-keys" @click="step = 'replace'">Replace keys</button>
          <button type="button" class="button remove-keys" @click="step = 'remove'">Remove keys</button>
        </div>
      </template>
      <template v-else-if="step === 'replace'">
        <p>The new keys replace the kept ones only if they pass the test on both buckets.</p>
        <KeysForm cancellable :buckets="status.buckets" @saved="done" @cancel="step = 'menu'" />
      </template>
      <template v-else>
        <p>Remove the keys from the {{ status.store.name }}? Scheduling stops until you connect again.</p>
        <div class="actions">
          <button type="button" class="button danger confirm-remove" :disabled="busy" @click="remove">Remove keys</button>
          <button type="button" class="button" :disabled="busy" @click="step = 'menu'">Cancel</button>
        </div>
        <p v-if="error" role="alert" class="error"><CircleX :size="14" aria-hidden="true" />{{ error }}</p>
      </template>
    </section>
  </div>
</template>

<style scoped>
.keys-menu {
  position: relative;
}
.keys-toggle {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  min-height: 1.75rem;
  padding: 0.2rem 0.55rem;
  border: 1px solid var(--ink);
  border-radius: var(--radius-sm);
  background: var(--sheet);
  color: var(--ink);
  font: inherit;
  font-size: 0.6875rem;
  font-weight: 700;
  font-stretch: var(--stretch-label);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  cursor: pointer;
  transition: background var(--duration) var(--ease), color var(--duration) var(--ease);
}
.keys-toggle:hover,
.keys-toggle[aria-expanded='true'] {
  background: var(--ink);
  color: var(--on-ink);
}
.keys-panel {
  position: absolute;
  top: calc(100% + 0.5rem);
  right: 0;
  z-index: 20;
  display: grid;
  gap: 0.6rem;
  width: min(36rem, calc(100vw - 2 * var(--gutter)));
  padding: 0.9rem 1rem 1rem;
  border: 1.5px solid var(--ink);
  border-radius: var(--radius-md);
  background: var(--sheet);
  box-shadow: var(--shadow-panel);
  font-size: 0.875rem;
}
h2 {
  margin: 0;
  padding-bottom: 0.4rem;
  border-bottom: 1.5px solid var(--ink);
  font-size: 0.8125rem;
  font-weight: 750;
  font-stretch: var(--stretch-label);
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
p {
  margin: 0;
  line-height: 1.45;
}
.note {
  color: var(--ink-soft);
}
code {
  font-family: inherit;
  font-weight: 650;
  font-size: 0.8125rem;
  padding: 0.05rem 0.3rem;
  border-radius: 2px;
  background: var(--sheet-sunk);
  overflow-wrap: anywhere;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.button.danger {
  border-color: var(--alert);
  color: var(--alert-ink);
}
.button.danger:hover:not(:disabled) {
  background: var(--alert);
  color: #fff;
}
.error {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  color: var(--alert-ink);
  font-weight: 650;
}
@media (max-width: 899px) {
  .keys-menu {
    position: static;
  }
  .keys-panel {
    left: var(--gutter);
    right: var(--gutter);
    width: auto;
  }
}
</style>
