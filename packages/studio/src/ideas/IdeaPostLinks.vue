<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Link, X } from 'lucide-vue-next'
import type { IdeaDetails, IdeaLinksUpdate, IdeaRefusal, PostChoice } from '../../shared/ideaLake'
import { api } from '../shell/profile'

/**
 * The posts an idea links, in its details panel: the linked posts, each with
 * a button that removes the link, and a list of the profile's post folders
 * and candidates (`GET /api/ideas/post-choices`) to link one more. Each
 * change is written at once to the note's `reelforge` with `PUT
 * /api/ideas/links` and the version read; Studio never creates a post folder.
 */
const props = defineProps<{ idea: IdeaDetails }>()
const emit = defineEmits<{ linked: [details: IdeaDetails]; stale: [] }>()

const choices = ref<PostChoice[]>([])
const unlisted = ref<string>()
const failed = ref<string>()
const chosen = ref('')
const saving = ref(false)

const linked = computed(() => props.idea.posts ?? [])
const nameOf = (id: string) => choices.value.find((choice) => choice.id === id)?.name ?? id
const linkable = computed(() => choices.value.filter((choice) => !linked.value.includes(choice.id)))
const label = (choice: PostChoice) => `${choice.name} · ${choice.date ?? 'candidate'}`

async function loadChoices() {
  try {
    const response = await fetch(api('/api/ideas/post-choices'))
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error((body as { error?: string }).error ?? `status ${response.status}`)
    choices.value = (body as { posts: PostChoice[] }).posts
  } catch (error) {
    unlisted.value = `The posts cannot be listed: ${(error as Error).message}.`
  }
}

async function write(posts: string[]) {
  if (saving.value) return
  saving.value = true
  failed.value = undefined
  const update: IdeaLinksUpdate = { path: props.idea.path, version: props.idea.version, posts }
  try {
    const response = await fetch(api('/api/ideas/links'), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(update) })
    const body = await response.json().catch(() => ({}))
    if ((body as IdeaRefusal).code === 'changed-outside-studio') return emit('stale')
    if (!response.ok) throw new Error((body as IdeaRefusal).error ?? `status ${response.status}`)
    chosen.value = ''
    emit('linked', body as IdeaDetails)
  } catch (error) {
    failed.value = `The link cannot be saved: ${(error as Error).message}.`
  } finally {
    saving.value = false
  }
}

const link = () => chosen.value && write([...linked.value, chosen.value])
const unlink = (id: string) => write(linked.value.filter((post) => post !== id))

onMounted(loadChoices)
</script>

<template>
  <section class="idea-posts" aria-labelledby="idea-posts-title">
    <h3 id="idea-posts-title">Posts</h3>
    <ul v-if="linked.length > 0">
      <li v-for="id in linked" :key="id">
        <span class="post-name">{{ nameOf(id) }}</span>
        <button type="button" class="button icon-only" :aria-label="`Remove the link to ${nameOf(id)}`" :disabled="saving" @click="unlink(id)">
          <X :size="16" aria-hidden="true" />
        </button>
      </li>
    </ul>
    <p v-else class="none">No post linked yet.</p>
    <p v-if="failed" class="failed">{{ failed }}</p>
    <p v-if="unlisted" class="none">{{ unlisted }}</p>
    <div v-else class="add">
      <label>
        <span>Link a post</span>
        <select v-model="chosen" name="post">
          <option value="">Choose a post…</option>
          <option v-for="choice in linkable" :key="choice.id" :value="choice.id">{{ label(choice) }}</option>
        </select>
      </label>
      <button type="button" class="button link-post" :disabled="!chosen || saving" @click="link"><Link :size="16" aria-hidden="true" />Link</button>
    </div>
  </section>
</template>

<style scoped>
.idea-posts {
  display: grid;
  gap: 0.5rem;
  padding-top: 0.75rem;
  border-top: 1px solid var(--rule);
}
h3 {
  margin: 0;
  font-size: 0.9375rem;
  font-weight: 700;
}
ul {
  display: grid;
  gap: 0.25rem;
  margin: 0;
  padding: 0;
  list-style: none;
}
li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  font-size: 0.875rem;
}
.post-name {
  overflow-wrap: anywhere;
}
.add {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 0.5rem;
}
label {
  display: grid;
  flex: 1 1 14rem;
  gap: 0.3rem;
  font-size: 0.875rem;
  font-weight: 600;
}
select {
  width: 100%;
  padding: 0.5rem 0.6rem;
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  background: var(--sheet);
  color: var(--ink);
  font: inherit;
  font-weight: 400;
}
.none,
.failed {
  margin: 0;
  font-size: 0.8125rem;
}
.none {
  color: var(--ink-soft);
}
.failed {
  color: var(--alert-ink);
}
</style>
