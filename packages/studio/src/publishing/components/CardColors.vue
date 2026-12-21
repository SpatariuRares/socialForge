<script setup lang="ts">
import { Check, ChevronDown, RotateCcw } from 'lucide-vue-next'
import { FORMATS } from '../../../shared/calendar'
import { formatLabels } from '../calendar/labels'
import { presets, seriesKey } from '../calendar/useCardColors'

defineProps<{
  colors: ReadonlyMap<string, string>
  series: string[]
  assigned: ReadonlyMap<string, string>
  saved: boolean
  label: (name: string) => string
  manage?: boolean
}>()
const emit = defineEmits<{ change: [key: string, color?: string]; reset: [] }>()

const tokens = getComputedStyle(document.documentElement)
const formats = FORMATS.map((kind) => ({
  key: kind, label: formatLabels[kind], control: `${formatLabels[kind]} color`,
  initial: tokens.getPropertyValue(`--format-${kind}`).trim(),
}))

function reset(key: string, button: HTMLButtonElement) {
  button.parentElement?.querySelector('input')?.focus()
  emit('change', key)
}
</script>

<template>
  <section id="card-colors" aria-label="Card colors">
    <section v-if="series.length" class="palette" aria-label="Series colors">
      <header>
        <h2>Series colors ({{ series.length }})</h2>
        <button type="button" class="restore" @click="emit('reset')"><RotateCcw :size="14" aria-hidden="true" />Automatic colors</button>
      </header>
      <p>Pick a preset for each series. Choosing a color already in use swaps the two.</p>
      <div class="rows" :class="{ managing: manage }">
        <div v-for="name in series" :key="name" class="row" role="group" :aria-label="`${label(name)} colors`">
          <strong><i class="swatch" :style="{ backgroundColor: assigned.get(name) }"></i>{{ label(name) }}</strong>
          <div class="presets">
            <button
              v-for="{ name: label, color } in presets" :key="color" type="button"
              :aria-label="label" :title="label" :data-color="color" :aria-pressed="assigned.get(name) === color"
              :style="{ '--preset': color }" @click="emit('change', seriesKey(name), color)"
            >
              <Check v-if="assigned.get(name) === color" :size="15" :stroke-width="3" aria-hidden="true" />
            </button>
          </div>
          <slot name="actions" :series="name" />
        </div>
      </div>
    </section>
    <div v-if="!manage" class="group">
      <h2>{{ series.length ? 'Without a series' : 'Format' }}</h2>
      <div v-for="item in formats" :key="item.key" class="choice">
        <label>
          <span class="swatch" :style="{ backgroundColor: colors.get(item.key) ?? item.initial }"></span>
          {{ item.label }}
          <ChevronDown :size="14" aria-hidden="true" />
          <input
            type="color" :aria-label="item.control" :value="colors.get(item.key) || item.initial || '#000000'"
            @input="$emit('change', item.key, ($event.target as HTMLInputElement).value)"
          />
        </label>
        <button
          v-if="colors.has(item.key)" type="button" :aria-label="`Reset ${item.control}`" title="Reset color"
          @click="reset(item.key, $event.currentTarget as HTMLButtonElement)"
        >
          <RotateCcw :size="15" aria-hidden="true" />
        </button>
      </div>
    </div>
    <p v-if="saved">Saved for this profile in this browser.</p>
    <p v-else role="status">Couldn’t save colors. Changes only apply to this view.</p>
  </section>
</template>

<style scoped>
#card-colors {
  display: grid;
  gap: 0.65rem;
  padding: 0.85rem 1rem;
  margin-bottom: 1rem;
  border: 1px solid var(--rule);
  border-radius: var(--radius-md);
  background: var(--sheet);
}
.group, .choice, label, button {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
.group { flex-wrap: wrap; }
h2 { margin: 0 0.5rem 0 0; font-size: 0.875rem; font-weight: 600; }
.palette { padding-bottom: 0.75rem; border-bottom: 1px solid var(--rule); }
header, .row, strong { display: flex; align-items: center; gap: 0.5rem; }
header { justify-content: space-between; flex-wrap: wrap; }
.restore { color: var(--brand-strong); font-size: 0.8125rem; font-weight: 600; }
.rows { margin-top: 0.6rem; max-height: 20rem; overflow: auto; padding: 3px; }
.rows.managing { max-height: none; }
.row { flex-wrap: wrap; padding-block: 0.16rem; }
.row + .row { border-top: 1px solid var(--rule); }
strong { flex: 0 1 13rem; font-size: 0.85rem; font-weight: 550; overflow-wrap: anywhere; }
.presets { display: flex; flex-wrap: wrap; gap: 0.2rem; }
.presets button { width: 2rem; min-height: 2rem; justify-content: center; padding: 0; color: white; }
.presets button::before {
  content: '';
  position: absolute;
  width: 1.25rem;
  height: 1.25rem;
  border-radius: 50%;
  background: var(--preset);
}
.presets button[aria-pressed="true"]::before { outline: 2px solid var(--ink); outline-offset: 2px; }
.presets button svg { z-index: 1; }
.choice {
  gap: 0;
  min-width: 0;
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  font-size: 0.84375rem;
  font-weight: 550;
}
label, button {
  position: relative;
  padding: 0.4rem 0.65rem;
  min-height: 2.25rem;
  border: 0;
  border-radius: inherit;
  background: transparent;
  overflow-wrap: anywhere;
}
.choice button { color: var(--ink-soft); border-left: 1px solid var(--rule); border-start-start-radius: 0; border-end-start-radius: 0; }
label:hover, button:hover { background: var(--sheet-sunk); }
label:has(:focus-visible) { outline: 2px solid var(--brand); outline-offset: 2px; }
.swatch {
  flex: none;
  width: 1rem;
  height: 1rem;
  border-radius: 50%;
  border: 1px solid rgb(0 0 0 / 15%);
}
input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
p { margin: 0; color: var(--ink-soft); font-size: 0.8125rem; }
[role="status"] { color: var(--warn); }
@container (max-width: 35rem) {
  .rows { max-height: 36rem; }
  .group h2 { width: 100%; }
  .row { gap: 0.1rem; padding-block: 0.4rem; }
  .presets { width: 100%; gap: 0; }
  .presets button { flex: 1; min-width: 1.55rem; }
  .presets button::before { width: 1.1rem; height: 1.1rem; }
}
@media (pointer: coarse) {
  label, button { min-height: 2.75rem; }
}
</style>
