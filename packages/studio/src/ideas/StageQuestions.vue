<script setup lang="ts">
import type { StageQuestion } from '../../shared/ideaStages'

/** The inputs of what a stage change asks (`stageQuestions`), each answer by its question id: a text box, a date picker (answered `YYYY-MM-DD`), or a group of radio buttons for a choice. */
defineProps<{ questions: StageQuestion[] }>()
const answers = defineModel<Record<string, string>>({ required: true })
</script>

<template>
  <template v-for="question in questions" :key="question.id">
    <fieldset v-if="question.kind === 'choice'" class="stage-question choice">
      <legend>{{ question.label }}</legend>
      <label v-for="option in question.options" :key="option.value" class="option">
        <input v-model="answers[question.id]" type="radio" :name="question.id" :value="option.value" required />
        <span>{{ option.label }}</span>
      </label>
    </fieldset>
    <label v-else class="stage-question">
      <span>{{ question.label }}</span>
      <input v-model="answers[question.id]" :type="question.kind === 'date' ? 'date' : 'text'" :name="question.id" required autocomplete="off" />
    </label>
  </template>
</template>

<style scoped>
.stage-question {
  display: grid;
  gap: 0.3rem;
  font-size: 0.875rem;
  font-weight: 600;
}
fieldset {
  margin: 0;
  padding: 0;
  border: 0;
}
legend {
  padding: 0;
  margin-bottom: 0.3rem;
}
.choice {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem 1rem;
}
.option {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  font-weight: 400;
  cursor: pointer;
}
.option input {
  width: auto;
  margin: 0;
  accent-color: var(--ink);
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
