<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue'
import { ArrowRight } from 'lucide-vue-next'
import { stageLabel, type IdeaStage, type StageQuestion } from '../../shared/ideaStages'
import StageQuestions from './StageQuestions.vue'

/** Asks what a stage change needs (`stageQuestions`) before a dropped card moves; nothing moves on Cancel or Escape. */
const props = defineProps<{ title: string; stage: IdeaStage; questions: StageQuestion[] }>()
const emit = defineEmits<{ confirm: [answers: Record<string, string>]; cancel: [] }>()

const answers = ref<Record<string, string>>(Object.fromEntries(props.questions.map((question) => [question.id, ''])))
const form = ref<HTMLFormElement>()
onMounted(() => void nextTick(() => form.value?.querySelector('input')?.focus()))
</script>

<template>
  <div class="stage-dialog-backdrop">
    <div class="stage-dialog" role="dialog" aria-modal="true" aria-labelledby="stage-dialog-title" @keydown.esc="emit('cancel')">
      <h2 id="stage-dialog-title">Move {{ title }} to {{ stageLabel(stage) }}</h2>
      <form ref="form" @submit.prevent="emit('confirm', answers)">
        <StageQuestions v-model="answers" :questions="questions" />
        <div class="actions">
          <button type="submit" class="button primary"><ArrowRight :size="16" aria-hidden="true" />Move</button>
          <button type="button" class="button cancel" @click="emit('cancel')">Cancel</button>
        </div>
      </form>
    </div>
  </div>
</template>

<style scoped>
.stage-dialog-backdrop {
  position: fixed;
  inset: 0;
  z-index: 30;
  display: grid;
  place-items: center;
  padding: 1rem;
  background: rgb(15 23 42 / 0.35);
}
.stage-dialog {
  width: min(26rem, 100%);
  padding: 1.25rem;
  border-radius: var(--radius-md);
  background: var(--sheet);
  box-shadow: var(--shadow-panel);
}
h2 {
  margin: 0 0 0.85rem;
  font-size: 1.1rem;
  font-weight: 700;
  overflow-wrap: anywhere;
}
form {
  display: grid;
  gap: 0.85rem;
}
.actions {
  display: flex;
  gap: 0.5rem;
}
</style>
