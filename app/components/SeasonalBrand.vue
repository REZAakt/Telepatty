<script setup lang="ts">
import { createBrandPainter } from '../lib/brandArt'
import { occasionAt } from '~~/core/occasion'

const props = defineProps<{ lang: 'fa' | 'en'; home: string }>()
const quality = useEffectQuality()
const icon = useAppIcon()
const toast = useToast()
const name = computed(() => props.lang === 'fa' ? 'تلپاتی' : 'Telepatty')
const occasion = shallowRef(occasionAt(Date.now()))
function refresh() { occasion.value = occasionAt(Date.now()) }
useIntervalFn(refresh, 60_000)
useEventListener(document, 'visibilitychange', refresh)
useEventListener(window, 'pageshow', refresh)
const greetings = {
  nowruz: ['نوروزت پیروز!', 'امسال پر از خبرهای خوب و دیدارهای تازه باشه.', 'Happy Nowruz!', 'May the new year bring good news and happy reunions.'],
  yalda: ['یلدات مبارک!', 'امشب برای کسی که دلت براش تنگ شده یه پیام بفرست.', 'Happy Yalda!', 'On the longest night, send a note to someone you miss.'],
  fire: ['چهارشنبه‌سوری مبارک!', 'زردی من از تو، سرخی تو از من! دلت گرم و تنت سلامت.', 'Happy Chaharshanbe Suri!', 'Wishing you warmth, good health and a joyful Festival of Fire.'],
  tirgan: ['تیرگان مبارک!', 'دلت مثل آب زلال و روزگارت پر از شادی باشه.', 'Happy Tirgan!', 'Wishing you clear skies, cool water and joyful days.'],
  mehrgan: ['مهرگان خجسته!', 'به یاد دوستی‌هایی که زندگی رو گرم‌تر می‌کنن.', 'Happy Mehregan!', 'Here’s to the friendships that bring warmth to our lives.'],
  sadeh: ['جشن سده مبارک!', 'روشنایی و گرمای این جشن مهمون خونه‌ات باشه.', 'Happy Sadeh!', 'May the light of the winter fires warm your home.'],
  bam: ['به یاد جان‌باختگان زلزلهٔ بم', 'با خانواده‌های داغدار و مردم بم همدردیم. یاد عزیزان از دست‌رفته گرامی.', 'In memory of the victims of the Bam earthquake', 'Our hearts are with the people of Bam and everyone who lost loved ones.'],
} as const
const message = computed(() => {
  if (!occasion.value) return
  const [faTitle, faBody, enTitle, enBody] = greetings[occasion.value]
  return props.lang === 'fa' ? { title: faTitle, description: faBody } : { title: enTitle, description: enBody }
})
let lastShown = -Infinity
function greet() {
  if (!message.value || performance.now() - lastShown < 1200) return
  lastShown = performance.now()
  toast.add({ id: 'seasonal-greeting', ...message.value, duration: 4800, color: occasion.value === 'bam' ? 'neutral' : 'primary' })
}

const canvas = ref<HTMLCanvasElement>()
const word = ref<HTMLElement>()
const mark = ref<HTMLImageElement>()
const visibility = useDocumentVisibility()
const moving = computed(() => quality.value !== 'off')
let paint: ReturnType<typeof createBrandPainter>
const frames = useRafFn(() => {
  if (occasion.value) paint?.(occasion.value, performance.now() / 1000)
}, { immediate: false, fpsLimit: () => quality.value === 'light' ? 12 : 25 })

function layoutArt() {
  frames.pause()
  paint = undefined
  if (!occasion.value || !word.value || !mark.value || !canvas.value || visibility.value === 'hidden') return
  paint = createBrandPainter(canvas.value, word.value, mark.value)
  if (!paint) return
  paint(occasion.value, moving.value ? performance.now() / 1000 : 3.5)
  if (moving.value) frames.resume()
}
useResizeObserver([canvas, word, mark], layoutArt)
watch([occasion, name, moving, visibility], layoutArt, { flush: 'post' })
onMounted(() => {
  layoutArt()
  document.fonts?.ready.then(layoutArt)
})
</script>

<template>
  <div class="brand" :class="occasion" @pointerenter="$event.pointerType === 'mouse' && greet()">
    <NuxtLink :to="home" :aria-label="name" class="home">
      <img ref="mark" :src="icon" width="32" height="32" alt="">
      <span v-if="!occasion">{{ name }}</span>
    </NuxtLink>
    <template v-if="occasion">
      <button type="button" class="occasion" :aria-label="name + ' · ' + message?.title" @click="greet">
        <span ref="word">{{ name }}<i aria-hidden="true" /></span>
      </button>
      <canvas ref="canvas" aria-hidden="true" />
    </template>
  </div>
</template>

<style scoped>
.brand,.home,.occasion {display:inline-flex;align-items:center;gap:8px;min-height:44px}
.brand {
  position:relative;isolation:isolate;
  font-weight:850;font-size:1.2rem;line-height:1.2;color:var(--ui-text-highlighted);
}
.home img {border-radius:9px;box-shadow:0 3px 15px color-mix(in srgb,var(--tp-accent) 15%,transparent)}
.occasion {cursor:pointer;position:relative;z-index:1;font-size:1.08em;padding-top:4px}
.occasion i {display:inline-block;width:0;height:0}
canvas {
  position:absolute;pointer-events:none;inset:-4px -6px;
  width:calc(100% + 12px);height:calc(100% + 8px);
}
:is(.fire,.sadeh) .occasion {text-shadow:0 -1px 2px #ad3100,0 0 6px #ff5b00ab}
:is(.fire,.sadeh) img {box-shadow:0 -2px 8px #ff641966}
.nowruz .occasion {text-shadow:0 2px 6px #3dd17575}
.yalda .occasion {text-shadow:0 2px 7px #ff335e70}
.bam img {filter:grayscale(1)}
.occasion:hover {color:var(--tp-accent)}
@media(max-width:420px) {
  .brand {font-size:1.05rem;gap:6px}
  .home img {width:27px}
  .occasion {font-size:1.15em}
}
</style>
