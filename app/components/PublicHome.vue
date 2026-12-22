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
  <div v-html="page.html" />
</template>
