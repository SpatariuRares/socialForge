<script setup lang="ts">
import { KeyRound } from 'lucide-vue-next'
import type { CredentialsStatus } from '../../../shared/credentials'
import KeysForm from './KeysForm.vue'

/** Scheduling has no R2 keys: enter them once, or, with no credential store, how to give them for one session. */
defineProps<{ status: CredentialsStatus }>()
const emit = defineEmits<{ changed: [status: CredentialsStatus] }>()
</script>

<template>
  <section class="connect" :class="{ unavailable: !status.store.available }" aria-labelledby="connect-title">
    <KeyRound class="connect-icon" :size="20" aria-hidden="true" />
    <div class="connect-body">
      <template v-if="status.store.available">
        <h2 id="connect-title">Scheduling is off: connect the queue</h2>
        <p>
          Enter the R2 access keys once. Studio tests them on the queue bucket <code>{{ status.buckets?.queue }}</code> and the media bucket
          <code>{{ status.buckets?.media }}</code>, then keeps them in the {{ status.store.name }}: the next start connects on its own.
        </p>
        <KeysForm :buckets="status.buckets" @saved="emit('changed', $event)" />
      </template>
      <template v-else>
        <h2 id="connect-title">Scheduling is off: no credential store</h2>
        <p>{{ status.store.reason }}, so Studio cannot keep the R2 keys.</p>
        <p>
          Set <code>{{ status.variables.accessKeyId }}</code> and <code>{{ status.variables.secretAccessKey }}</code> in the environment and
          restart Studio: the keys last for that session only.
        </p>
      </template>
    </div>
  </section>
</template>

<style scoped>
.connect {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 0.85rem;
  max-width: calc(1440px - 2 * var(--gutter));
  margin: 1rem var(--gutter) 0;
  padding: 1rem 1.1rem 1.1rem;
  border: 1.5px solid var(--ink);
  border-radius: var(--radius-md);
  background: var(--sheet);
  font-size: 0.875rem;
}
.connect.unavailable {
  border-color: var(--warn);
  background: var(--warn-soft);
}
@media (min-width: 1504px) {
  .connect {
    margin-inline: auto;
  }
}
.connect-icon {
  margin-top: 0.05rem;
  padding: 0.3rem;
  box-sizing: content-box;
  border-radius: var(--radius-sm);
  background: var(--signal);
  color: var(--ink);
}
.unavailable .connect-icon {
  background: transparent;
  color: var(--warn);
}
.connect-body {
  display: grid;
  gap: 0.6rem;
}
h2 {
  margin: 0;
  font-size: 0.8125rem;
  font-weight: 750;
  font-stretch: var(--stretch-label);
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
p {
  margin: 0;
  max-width: 72ch;
  line-height: 1.45;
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
@media (max-width: 899px) {
  .connect {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
