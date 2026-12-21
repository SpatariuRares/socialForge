<script setup lang="ts">
import type { StageQuestion } from '../../shared/ideaStages'

/** The inputs of what a stage change asks (`stageQuestions`), each answer by its question id. */
defineProps<{ questions: StageQuestion[] }>()
const answers = defineModel<Record<string, string>>({ required: true })
</script>

<template>
  <label v-for="question in questions" :key="question.id" class="stage-question">
    <span>{{ question.label }}</span>
    <input v-model="answers[question.id]" :name="question.id" required autocomplete="off" />
  </label>
</template>

<style scoped>
.stage-question {
  display: grid;
  gap: 0.3rem;
  font-size: 0.875rem;
  font-weight: 600;
}
input {
  width: 100%;
  padding: 0.5rem 0.6rem;
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  background: var(--sheet);
  color: var(--ink);
  font: inherit;
  font-weight: 400;
}
</style>
