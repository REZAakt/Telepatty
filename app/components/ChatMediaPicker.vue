<script setup lang="ts">
import { downloadGif, searchGifs, type SearchGif } from '../services/gifs'

const emit = defineEmits<{
  emoji: [emoji: string]
  gif: [file: File, credit: string]
}>()
const { t } = useI18n()
const tab = ref<'emoji' | 'gif'>('emoji')
const query = ref('')
const results = ref<SearchGif[]>([])
const searched = ref(false)
const searching = ref(false)
const selected = ref<string | null>(null)
const error = ref('')
let searchRequest: AbortController | undefined
let downloadRequest: AbortController | undefined

const emojiGroups = [
  { label: 'faces', items: '😀 😃 😄 😁 😆 😂 🤣 😊 🙂 🙃 😉 😍 🥰 😘 🤩 😎 🥹 😅 😇 🤔 🙄 😴 😮 😢 😭 😡 🤯 🫠 🤭 🥳 🤗 😬' },
  { label: 'gestures', items: '👍 👎 👏 🙌 👋 ✌️ 🤝 🙏 🫶 💪 🤞 👌 ✊ 👀' },
  { label: 'symbols', items: '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💔 🔥 ✨ ⭐ 🎉 🎊 ✅ ❌ 💯 🌈' },
  { label: 'nature', items: '🐱 🐶 🐻 🐼 🦊 🐸 🐰 🦋 🌱 🌻 🌷 🌙 ☀️ ☕ 🎂 🍕' },
]
const prompts = [
  { label: 'cats', term: 'cat' },
  { label: 'dance', term: 'dance' },
  { label: 'celebrate', term: 'celebration' },
]

async function find(term = query.value) {
  const q = term.trim()
  if (!q) return
  query.value = q
  searchRequest?.abort()
  const request = new AbortController()
  searchRequest = request
  searched.value = true
  searching.value = true
  error.value = ''
  results.value = []
  try {
    results.value = await searchGifs(q, request.signal)
  } catch {
    if (!request.signal.aborted) error.value = t('picker.searchFailed')
  } finally {
    if (searchRequest === request) searching.value = false
  }
}

async function select(gif: SearchGif) {
  if (selected.value) return
  selected.value = gif.url
  error.value = ''
  const request = new AbortController()
  downloadRequest = request
  try {
    const file = await downloadGif(gif, request.signal)
    if (!request.signal.aborted) emit('gif', file, gif.credit)
  } catch {
    if (!request.signal.aborted) error.value = t('picker.downloadFailed')
  } finally {
    selected.value = null
    downloadRequest = undefined
  }
}

onBeforeUnmount(() => {
  searchRequest?.abort()
  downloadRequest?.abort()
})
</script>

<template>
  <section :aria-label="t('picker.title')" class="tp-panel overflow-hidden shadow-lg">
    <div class="grid grid-cols-2 border-b border-(--tp-border)">
      <button
        v-for="name in (['emoji', 'gif'] as const)"
        :key="name"
        type="button"
        class="border-b-2 border-transparent py-2.5 text-sm font-medium text-muted hover:text-default"
        :class="tab === name ? 'border-b-(--tp-accent) text-primary' : ''"
        :aria-pressed="tab === name"
        @click="tab = name"
      >{{ t(`picker.${name}`) }}</button>
    </div>
    <div v-if="tab === 'emoji'" class="max-h-[min(17rem,45dvh)] overflow-auto p-2.5">
      <section v-for="group in emojiGroups" :key="group.label" class="mb-2 last:mb-0">
        <h3 class="px-1.5 pb-1 text-[11px] font-medium text-muted">{{ t(`picker.${group.label}`) }}</h3>
        <div class="grid grid-cols-7 gap-0.5 sm:grid-cols-8">
          <button
            v-for="emoji in group.items.split(' ')"
            :key="emoji"
            type="button"
            class="grid min-h-9 place-items-center rounded-lg text-xl hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
            :aria-label="emoji"
            @click="emit('emoji', emoji)"
          >{{ emoji }}</button>
        </div>
      </section>
    </div>
    <div v-else class="flex flex-col gap-2 p-2.5">
      <form class="flex gap-1.5" @submit.prevent="find()">
        <UInput v-model="query" class="flex-1" :aria-label="t('picker.search')" :placeholder="t('picker.search')" maxlength="80" />
        <UButton type="submit" :label="t('picker.find')" :disabled="!query.trim()" color="primary" variant="soft" />
      </form>
      <div class="flex flex-wrap gap-1.5">
        <UButton v-for="prompt in prompts" :key="prompt.term" type="button" size="xs" color="neutral" variant="soft" :label="t(`picker.${prompt.label}`)" @click="find(prompt.term)" />
      </div>
      <p v-if="error" role="status" class="text-xs text-error">{{ error }}</p>
      <ActivityLoader v-else-if="searching || selected" :label="t('picker.loading')" class="py-2" />
      <p v-else-if="searched && !results.length" role="status" class="text-xs text-muted">{{ t('picker.empty') }}</p>
      <div v-if="results.length" class="grid max-h-[min(14rem,40dvh)] grid-cols-3 gap-1 overflow-y-auto">
        <button
          v-for="gif in results"
          :key="gif.url"
          type="button"
          class="aspect-square overflow-hidden rounded-md border border-(--tp-border) bg-elevated hover:border-primary focus-visible:outline-2 focus-visible:outline-primary"
          :aria-label="gif.name"
          :disabled="!!selected"
          @click="select(gif)"
        ><img :src="gif.preview" alt="" class="size-full object-cover" loading="lazy" referrerpolicy="no-referrer"></button>
      </div>
      <p class="text-[11px] text-muted">{{ t('picker.source') }}</p>
    </div>
  </section>
</template>
