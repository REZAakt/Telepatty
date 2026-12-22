<script setup lang="ts">
import { downloadGif, searchGifs, searchGiphy, type SearchGif } from '../services/gifs'

const emit = defineEmits<{
  emoji: [emoji: string]
  gif: [file: File, credit: string]
  giphy: [url: string]
}>()
const { t } = useI18n()
const key = String(useRuntimeConfig().public.giphyApiKey || '').trim()
const useGiphy = ref(!!key)
const nextPage = ref(0)
const viewport = import.meta.client ? window.visualViewport : null
const panelHeight = ref('min(26rem, 60dvh)')
function measurePanel() {
  const height = viewport?.height ?? window.innerHeight
  panelHeight.value = `min(26rem, ${Math.max(125, height - 90)}px)`
}
onMounted(measurePanel)
useEventListener(viewport, 'resize', measurePanel)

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
  { label: 'faces', items: '😀 😃 😄 😁 😆 😂 🤣 😊 🙂 🙃 😉 😍 🥰 😘 🤩 😎 🥹 😅 😇 🤔 🙄 😴 😮 😢 😭 😡 🤯 🫠 🤭 🥳 🤗 😬 😋 😛 😝 😜 🤪 😗 😙 😚 🥲 😏 🫡 🤫 🫢 🤥 🧐 🤓 🥸 😌 😔 😪 🤤 🤐 😐 😑 😶 😶‍🌫️ 😒 😮‍💨 😵 😵‍💫 🫨 😲 😳 🥺 😟 😕 🙁 ☹️ 😣 😖 😫 😩 😤 😠 🤬 😨 😰 😱 😥 😓 🤕 🤒 😷 🤧 🤢 🤮 🥵 🥶 🥴 🤠 😈 👿 🤡 💀 ☠️ 👻 👽 🤖 💩 🎃 😺 😸 😹 😻 😼 😽 🙀 😿 😾 🙈 🙉 🙊' },
  { label: 'gestures', items: '👍 👎 👏 🙌 👋 ✌️ 🤝 🙏 🫶 💪 🤞 👌 ✊ 👀 🤌 🤏 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 🫵 ✋ 🖐️ 🖖 🤚 🫰 👊 🤛 🤜 👐 🤲 ✍️ 💅 💋 👄 👅 👂 👃 🧠 🫀 🫂 🤷 🤦 🙋 🙇 💁 🙆 🙅 💃 🕺 👯 🧘 🏃 🚶 🧑‍💻 👨‍🍳 👩‍🎤 🦸 🧙 🧚 🧜 🧞' },
  { label: 'symbols', items: '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💔 🔥 ✨ ⭐ 🎉 🎊 ✅ ❌ 💯 🌈 🩷 🩵 🩶 🤎 💕 💞 💓 💗 💖 💘 💝 💟 ❤️‍🔥 ❤️‍🩹 ❣️ 💌 💫 ⚡ 💥 💢 💦 💨 💬 💭 💤 🌟 🫧 🔔 🔕 🚫 ⛔ ⚠️ ❗ ❓ ⁉️ ✔️ ➕ ➖ ♾️ 🔴 🟠 🟡 🟢 🔵 🟣 ⚫ ⚪ 🔹 🔸 🔺 🔻' },
  { label: 'nature', items: '🐱 🐶 🐻 🐼 🦊 🐸 🐰 🦋 🌱 🌻 🌷 🌙 ☀️ 🐭 🐹 🐯 🦁 🐮 🐷 🐵 🐣 🐥 🦆 🐔 🦉 🦅 🐧 🦜 🦄 🐴 🐝 🐌 🐞 🕷️ 🐢 🐍 🦎 🦖 🐙 🦀 🐟 🐬 🐳 🦈 🦭 🐘 🦒 🦓 🦔 🐿️ 🐾 🐉 🌵 🌲 🌳 🌴 🌿 🍀 🍁 🍂 🍃 🌹 🥀 🌺 🌸 🌼 💐 🪷 🌍 🌕 🌛 🌞 ☁️ 🌧️ ⛈️ ❄️ ☃️ 🌊' },
  { label: 'food', items: '☕ 🎂 🍕 🍏 🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🫐 🍒 🍑 🥭 🍍 🥝 🥑 🍅 🥕 🌽 🥒 🍄 🥐 🍞 🧀 🍳 🍔 🍟 🌭 🥪 🌮 🌯 🍝 🍜 🍣 🍤 🍚 🍿 🍩 🍪 🧁 🍰 🍫 🍬 🍭 🍯 🍦 🍨 🫖 🍵 🧃 🥤 🧋 🧊' },
  { label: 'activities', items: '⚽ 🏀 🏈 ⚾ 🎾 🏐 🎱 🏓 🏸 🥊 🛹 🎿 🏊 🚴 🏆 🥇 🥈 🥉 🎯 🎮 🕹️ 🎲 🧩 ♟️ 🎨 🎭 🎬 🎤 🎧 🎼 🎵 🎶 🎹 🥁 🎷 🎸 🎻 🚗 🚕 🚌 🏎️ 🚲 🛵 🚀 🛸 🚁 ✈️ 🚂 🚢 🏠 🏖️ 🏔️ ⛺ 🌅 🌃 🎡 🗺️ 📱 💻 📷 🎥 📚 📝 💡 🔑 🔐 💎 👑 🎁 🎈' },
]
const prompts = [
  { label: 'cats', term: 'cat' },
  { label: 'dance', term: 'dance' },
  { label: 'celebrate', term: 'celebration' },
]

let searchTimer: ReturnType<typeof setTimeout> | undefined
let lastQuery: string | undefined

function cancelSearch() {
  clearTimeout(searchTimer)
  searchRequest?.abort()
  searchRequest = undefined
  searching.value = false
}

watch(tab, (value) => {
  if (value === 'gif') void find()
  else cancelSearch()
})

watch(query, () => {
  cancelSearch()
  error.value = ''
  nextPage.value = 0
  if (tab.value === 'gif') searchTimer = setTimeout(find, query.value.trim() ? 550 : 0)
}, { flush: 'sync' })

async function find(term?: string, offset = 0) {
  if (term) query.value = term
  cancelSearch()
  const termToFind = query.value.trim()
  error.value = ''
  if (!offset && termToFind === lastQuery && results.value.length && !useGiphy.value) return
  const request = new AbortController()
  searchRequest = request
  searched.value = true
  searching.value = true
  if (!offset) {
    results.value = []
    nextPage.value = 0
  }
  try {
    if (useGiphy.value) {
      const page = await searchGiphy(termToFind, key, request.signal, offset)
      if (request.signal.aborted) return
      results.value = offset ? results.value.concat(page.results) : page.results
      nextPage.value = page.next
      return
    }
    const matches = await searchGifs(termToFind || 'cat', request.signal)
    if (request.signal.aborted) return
    results.value = matches
    lastQuery = termToFind
  } catch {
    if (!request.signal.aborted) error.value = t('picker.searchFailed')
  } finally {
    if (searchRequest === request) searching.value = false
  }
}

function previewFailed(event: Event, gif: SearchGif) {
  if (gif.giphyId) return
  const img = event.target as HTMLImageElement
  if (img.src !== gif.url) img.src = gif.url
}

async function select(gif: SearchGif) {
  if (selected.value) return
  cancelSearch()
  if (gif.giphyId) {
    emit('giphy', gif.url)
    return
  }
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
  cancelSearch()
  downloadRequest?.abort()
})
</script>

<template>
  <section :aria-label="t('picker.title')" class="picker flex min-h-0 flex-col overflow-hidden" :style="{ maxHeight: panelHeight }">
    <div class="picker-tabs">
      <button
        v-for="name in (['emoji', 'gif'] as const)"
        :key="name"
        type="button"
        :aria-pressed="tab === name"
        @click="tab = name"
      >
        <UIcon :name="name === 'emoji' ? 'i-lucide-smile' : 'i-lucide-film'" />
        {{ t(`picker.${name}`) }}
      </button>
    </div>
    <div v-if="tab === 'emoji'" class="min-h-0 max-h-[20rem] overscroll-contain overflow-auto p-2.5">
      <section v-for="group in emojiGroups" :key="group.label" class="mb-2 last:mb-0">
        <h3 class="px-1.5 pb-1 text-sm font-semibold text-muted">{{ t(`picker.${group.label}`) }}</h3>
        <div class="grid grid-cols-[repeat(auto-fit,minmax(2.35rem,1fr))] gap-0.5">
          <button
            v-for="emoji in group.items.split(' ')"
            :key="emoji"
            type="button"
            class="tp-emoji grid min-h-10 place-items-center rounded-lg text-xl hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
            :aria-label="emoji"
            @mousedown.prevent @click="emit('emoji', emoji)"
          >{{ emoji }}</button>
        </div>
      </section>
    </div>
    <div v-else class="gif-content">
      <form class="flex gap-2" @submit.prevent="find()">
        <UInput v-model="query" size="lg" class="min-w-0 flex-1" :ui="{ base: 'text-base rounded-xl' }"
          enterkeyhint="search" :aria-label="t('picker.search')" :placeholder="t('picker.search')" maxlength="80" />
        <UButton type="submit" icon="i-lucide-search" class="size-11 justify-center rounded-xl" :aria-label="t('picker.find')" :disabled="!query.trim()" />
      </form>
      <div class="topics">
        <button v-if="useGiphy" type="button" :aria-pressed="!query.trim()" @click="query = ''; find()">{{ t('picker.trending') }}</button>
        <button v-for="prompt in prompts" :key="prompt.term" type="button"
          :aria-pressed="query.trim() === prompt.term || (!useGiphy && !query.trim() && prompt.term === 'cat')"
          @click="find(prompt.term)">{{ t(`picker.${prompt.label}`) }}</button>
      </div>
      <div v-if="error" class="feedback" role="status">
        <p>{{ error }}</p>
        <UButton icon="i-lucide-refresh-cw" variant="soft" :label="t('common.retry')" @click="find()" />
      </div>
      <ActivityLoader v-else-if="searching || selected" :label="t('picker.loading')" class="py-2" />
      <div v-else-if="searched && !results.length" class="feedback" role="status">
        <p>{{ t('picker.empty') }}</p>
        <p>{{ t('picker.gifHint') }}</p>
      </div>
      <div v-if="results.length" class="tp-gif-grid">
        <button
          v-for="gif in results"
          :key="gif.url"
          type="button"
          class="relative min-h-0 min-w-0 overflow-hidden rounded-xl border border-(--tp-border) bg-elevated hover:border-primary focus-visible:outline-2 focus-visible:outline-primary"
          :aria-label="gif.name"
          :disabled="!!selected"
          @click="select(gif)"
        ><img :src="gif.preview" alt="" @error="previewFailed($event, gif)" class="absolute inset-0 size-full object-cover" decoding="async" loading="lazy" referrerpolicy="no-referrer">
          <span v-if="gif.giphyId && gif.credit" dir="ltr" class="absolute bottom-0 inset-x-0 truncate bg-black/65 text-white text-[10px]">{{ gif.credit }}</span>
        </button>
        <UButton v-if="nextPage" :loading="searching" variant="soft" class="col-span-full justify-center" :label="t('picker.more')" @click="find(undefined, nextPage)" />
      </div>
      <div class="source">
        <span v-if="useGiphy" dir="ltr">Powered by GIPHY</span>
        <span v-else>{{ t('picker.source') }}</span>
        <button v-if="key" type="button" @click="useGiphy = !useGiphy; lastQuery = undefined; find()">
          {{ useGiphy ? 'Wikimedia' : 'GIPHY' }} ⇄
        </button>
        <a v-else href="https://giphy.com/" target="_blank" rel="noopener noreferrer" dir="ltr">GIPHY ↗</a>
      </div>
    </div>
  </section>
</template>

<style scoped>
.picker {
  --tint:color-mix(in srgb,var(--tp-accent) 12%,transparent);
  --edge:color-mix(in srgb,var(--tp-accent) 24%,var(--tp-border));
  background:radial-gradient(ellipse at top,var(--tint),transparent 58%),var(--tp-panel);
  border:1px solid var(--edge);border-radius:24px;box-shadow:0 18px 48px #0004;
}
.picker-tabs {display:flex;gap:4px;margin:10px 10px 0;padding:4px;border-radius:16px;background:var(--tp-bg)}
.picker-tabs button,.topics button,.source button {font-size:.9rem;cursor:pointer;font-weight:600}
.picker-tabs button {display:flex;align-items:center;justify-content:center;gap:8px;flex:1;min-height:38px;border-radius:13px}
.picker-tabs span {font-size:1.2rem}
.picker button[aria-pressed=true] {background:var(--tint);color:var(--tp-accent);box-shadow:inset 0 0 0 1px var(--edge)}
.gif-content {padding:12px;min-height:0;overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:10px}
.gif-content > :not(.tp-gif-grid) {flex:none}
.topics,.source {display:flex;align-items:center;gap:7px}
.topics {overflow-x:auto;scrollbar-width:none}
.topics button {border-radius:18px;padding:6px 14px;background:var(--tp-bg);white-space:nowrap}
.topics button:hover {color:var(--tp-accent)}
.source {justify-content:space-between;color:var(--ui-text-muted);font-size:.8rem}
.source :is(a,button) {color:var(--tp-accent);padding:4px}
.feedback {display:grid;justify-items:center;text-align:center;gap:8px;padding:16px 8px;font-size:.9rem;color:var(--ui-text-muted)}

@media (prefers-reduced-motion: no-preference) {
  html:not(.tp-reduced-motion) .tp-emoji {
    transition: transform 300ms var(--tp-spring);
  }
  @media (hover: hover) {
    html:not(.tp-reduced-motion) .tp-emoji:hover { transform: translateY(-2px) scale(1.18) rotate(-6deg); }
  }
  html:not(.tp-reduced-motion) .tp-emoji:active { transform: scale(.83, .93); transition-duration: 70ms; }
}

.tp-gif-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(5.5rem, 1fr));
  grid-auto-rows: clamp(5rem, 24vw, 6.5rem);
  gap: 6px;
  min-height: 6rem;
  max-height: 16rem;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
}
</style>
