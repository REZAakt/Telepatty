<script setup lang="ts">
import fa from '~~/content/landing/fa.md?raw'
import en from '~~/content/landing/en.md?raw'
import { landing } from '~~/core/landing'
import { publicLanguage, homePath } from '~~/core/public-routes'

const config = useRuntimeConfig()
const base = config.app.baseURL
const route = useRoute()
const lang = computed(() => publicLanguage(route.path) ?? 'fa')
const page = computed(() => landing(lang.value === 'fa' ? fa : en, lang.value, base))
usePublicHead(lang, homePath, () => page.value)
useHead({ link: [{ rel: 'stylesheet', href: base + 'landing.css' }] })
</script>

<template>
  <div class="landing-shell">
    <LaunchBanner :lang="lang" landing />
    <div class="landing-content" v-html="page.html" />
  </div>
</template>

<style scoped>
.landing-shell {display:flex;flex-direction:column;height:100dvh;background:#050b0c}
.landing-content {flex:1;min-height:0}
.landing-content :deep(.tp-home) {height:100%}
</style>
