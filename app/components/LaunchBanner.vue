<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'

defineProps<{ lang: 'en' | 'fa'; landing?: boolean }>()

// Product Hunt books Pacific days. End at the next Pacific midnight.
const start = Date.parse('2027-01-05T00:01:00-08:00')
const end = Date.parse('2027-01-06T00:00:00-08:00')
const key = 'tp.ph.2027-01-05.dismissed'
const visible = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
let dismissed = false

function sync() {
  clearTimeout(timer)
  const now = Date.now()
  visible.value = !dismissed && now >= start && now < end
  if (!dismissed && now < end) {
    // Long timeouts can overflow the browser's signed 32-bit delay.
    timer = setTimeout(sync, Math.min((now < start ? start : end) - now, 86400000))
  }
}
function close() {
  dismissed = true
  sync()
  try { localStorage.setItem(key, '1') } catch { /* Storage may be disabled. */ }
}
onMounted(() => {
  try { dismissed = localStorage.getItem(key) === '1' } catch { /* Private browsing. */ }
  sync()
  document.addEventListener('visibilitychange', sync)
  window.addEventListener('pageshow', sync)
})
onUnmounted(() => {
  clearTimeout(timer)
  document.removeEventListener('visibilitychange', sync)
  window.removeEventListener('pageshow', sync)
})
</script>

<template>
  <aside v-if="visible" class="launch" :class="{ landing }" :lang="lang" :dir="lang === 'fa' ? 'rtl' : 'ltr'">
    <div class="strip">
      <a href="https://www.producthunt.com/posts/telepatty" target="_blank" rel="noopener noreferrer">
        <svg class="logo" viewBox="0 0 40 40" aria-hidden="true">
          <circle cx="20" cy="20" r="20" fill="#ff6154"/>
          <path fill="white" fill-rule="evenodd" d="M13 10h9a7 7 0 0 1 0 14h-5v6h-4zm4 4v6h5a3 3 0 0 0 0-6z"/>
        </svg>
        <span class="copy">
          <strong v-if="lang === 'fa'">تلپاتی امروز در <bdi>Product Hunt</bdi></strong>
          <strong v-else>Telepatty is live on Product Hunt</strong>
          <span>{{ lang === 'fa' ? 'تجربه‌ات از اولین گفت‌وگو رو برامون بنویس.' : 'Tell us how your first chat went.' }}</span>
        </span>
        <span class="action">{{ lang === 'fa' ? 'ثبت نظر' : 'Share feedback' }}
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 19 19 5M6 5h13v13"/></svg>
        </span>
      </a>
      <button type="button" :aria-label="lang === 'fa' ? 'بستن بنر' : 'Dismiss banner'" @click="close">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg>
      </button>
    </div>
  </aside>
</template>

<style scoped>
.launch {--accent:var(--tp-accent);--surface:var(--tp-panel);--ink:var(--ui-text-highlighted);flex:none;padding:8px 10px;color:var(--ink)}
.landing {--accent:#53f2ca;--surface:#081616;--ink:#f3fffc}
.strip {
  display:flex;align-items:center;margin:auto;max-width:920px;border-radius:16px;
  border:1px solid color-mix(in srgb,var(--accent) 23%,transparent);
  background:radial-gradient(ellipse 150px 95px at var(--origin,0%) 50%,#ff61542b,transparent),
    radial-gradient(ellipse 45% 140% at var(--edge,100%) 100%,color-mix(in srgb,var(--accent) 15%,transparent),transparent),var(--surface);
}
[dir=rtl] .strip {--origin:100%;--edge:0%}
a,.action,button {display:flex;align-items:center}
a {flex:1;gap:12px;padding:10px 0;padding-inline-start:16px;color:inherit;text-decoration:none}
.logo {width:38px;flex:none;filter:drop-shadow(0 3px 9px #ff615430)}
.copy {display:grid;font-size:13px;line-height:1.55}
.copy strong {font-size:15px;font-weight:800}
.copy span {opacity:.78}
.action {margin-inline-start:auto;gap:6px;border-radius:10px;background:var(--accent);color:var(--surface);font-size:13px;font-weight:800;padding:8px 14px;white-space:nowrap}
[dir=rtl] .action svg {transform:scaleX(-1)}
button {width:44px;height:44px;justify-content:center;cursor:pointer;opacity:.7}
button:hover {opacity:1}
a:hover .action {filter:brightness(1.1)}
@media(max-width:600px){
  .launch {padding:6px}
  a {gap:8px;padding-inline-start:9px}
  .logo {width:31px}
  .copy strong {font-size:13px}
  .copy span {display:none}
  .action {font-size:12px;padding:7px 9px;gap:4px}
  button {width:36px}
}
@media(max-width:460px){
  .action {padding:8px;font-size:0;gap:0}
  .copy span {display:block;font-size:11px}
}
</style>
