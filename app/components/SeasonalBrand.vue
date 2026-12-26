<script setup lang="ts">
import { occasionAt } from '~~/core/occasion'

const props = defineProps<{ lang: 'fa' | 'en'; home: string }>()
const settings = useSettingsStore()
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
</script>

<template>
  <div class="brand" :class="{ animate: settings.appearance.effectsEnabled && !settings.appearance.reducedMotion }"
    @pointerenter="$event.pointerType === 'mouse' && greet()">
    <NuxtLink :to="home" :aria-label="name" class="home">
      <img :src="icon" width="32" height="32" alt="">
      <span v-if="!occasion">{{ name }}</span>
    </NuxtLink>
    <button v-if="occasion" type="button" class="occasion" :aria-label="name + ' · ' + message?.title" @click="greet">
      {{ name }}
      <svg viewBox="0 0 40 40" aria-hidden="true" :class="occasion">
        <g v-if="occasion === 'nowruz'" class="sway">
          <path fill="#42cd89" d="M20 31Q3 30 4 15Q17 16 20 31M20 31Q21 15 36 15Q36 28 20 31"/>
          <path fill="none" stroke="#90eeb3" stroke-width="2.5" d="M20 35V12"/>
          <path fill="#ff7895" d="M9 5l7 4 4-7 4 7 7-4q1 16-11 16T9 5"/>
          <path fill="#ffb5af" d="M13 14l7-10 7 10q-7 12-14 0"/>
        </g>
        <g v-else-if="occasion === 'yalda'" class="sway">
          <path fill="#ff5066" d="M2 14l36-5A18 18 0 0 1 2 14"/>
          <path fill="none" stroke="#acffb9" stroke-width="5" d="M4 14a16 16 0 0 0 32-5"/>
          <path fill="none" stroke="#24bc7c" stroke-width="3" d="M2 14a18 18 0 0 0 36-5"/>
          <path stroke="#421729" stroke-width="2.7" stroke-linecap="round" d="M13 18l-1 2m8-3v3m6-4 2 2"/>
        </g>
        <g v-else-if="occasion === 'bam'">
          <path fill="#b9c3cf" d="M14 18h12v18H14z"/>
          <path fill="#f3f5ff" d="M14 18h12v4q-3-3-6 2t-6 0z"/>
          <path fill="#ffcc78" class="flame" d="M21 2q-10 13-1 14 8-2 1-14"/>
        </g>
        <g v-else-if="occasion === 'tirgan'" fill="#41cfff" class="sway">
          <path d="M18 3Q-6 35 18 36Q42 35 18 3M32 6Q22 21 32 21Q42 21 32 6"/>
          <path stroke="white" fill="none" stroke-width="2" d="M11 23q-1 6 6 8"/>
        </g>
        <path v-else-if="occasion === 'mehrgan'" class="sway" fill="#ffac46" d="M20 1l5 11 6-5-1 10 9-1-8 9 3 4-13-1v10h-2V28L6 29l3-4-8-9 9 1L9 7l6 5z"/>
        <g v-else class="flame">
          <path fill="#ff6335" d="M18 2Q32 9 29 20l5-6Q43 34 21 38Q0 36 7 15l4 6Q19 13 18 2"/>
          <path fill="#ffcd52" d="M21 13Q23 19 18 25l-4-3Q7 38 22 37Q37 33 21 13"/>
          <path fill="#fff2b0" d="M22 24q-11 13-1 13 9 0 1-13"/>
        </g>
      </svg>
    </button>
  </div>
</template>

<style scoped>
.brand,.home,.occasion {display:inline-flex;align-items:center;gap:8px;min-height:44px}
.brand {font-weight:850;font-size:1.2rem;line-height:1.2;color:var(--ui-text-highlighted)}
.home img {border-radius:9px;box-shadow:0 3px 15px color-mix(in srgb,var(--tp-accent) 15%,transparent)}
.occasion {cursor:pointer;gap:3px}
.occasion svg {width:33px;overflow:visible}
.occasion:hover {color:var(--tp-accent)}
.sway,.flame {transform-box:fill-box;transform-origin:50% 100%}
@media (prefers-reduced-motion:no-preference) {
  .animate .sway {animation:sway 3s ease-in-out infinite alternate}
  .animate .flame {animation:flicker 1.15s ease-in-out infinite alternate}
  .animate .bam .flame {animation-duration:3.5s}
}
@keyframes sway {from{transform:rotate(-9deg)}to{transform:rotate(9deg)}}
@keyframes flicker {0%{transform:scale(.92,1) skewX(4deg)}45%{transform:scale(1,.84) skewX(-5deg)}100%{transform:scale(.96,1.08) skewX(2deg)}}
@media(max-width:420px) {
  .brand {font-size:1.05rem;gap:5px}
  .home img,.occasion svg {width:27px}
}
</style>
