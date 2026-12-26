<script setup lang="ts">
import { en, fa_ir } from '@nuxt/ui/locale'

import { publicLanguage } from '~~/core/public-routes'

const route = useRoute()
const identity = useIdentityStore()
const publicPage = computed(() => !identity.exists && !!publicLanguage(route.path))
const { t } = useI18n()
const { attach } = useInviteHash()
const { dir } = useHtmlDir()
// UI strings follow the STORED language for the whole session: `useHtmlDir`
// owns <html lang/dir>, this owns the translations (both read the same setting,
// so they can never drift apart). Cold start is applied earlier and awaited by
// plugins/init.client.ts.
useAppLocale()
useAdaptiveEffects()

// Nuxt UI internals (popovers, toasts, selects) follow this locale — including
// its `dir` — so they mirror together with the app.
const uiLocale = computed(() => (dir.value === 'rtl' ? fa_ir : en))
const toastPosition = computed(() => (dir.value === 'rtl' ? 'top-left' : 'top-right'))

onMounted(() => {
  attach()
})

// Hand off the static tags before Unhead starts tracking the live elements.
document.head.querySelectorAll([
  'meta[property^="og:"]', 'meta[name^="twitter:"]', 'meta[property^="article:"]',
  'link[hreflang]', 'link[rel="canonical"]', 'meta[name="robots"]',
].join(',')).forEach(tag => tag.remove())
const schema = document.head.querySelector('script[data-public-schema]')
watch(() => route.path, () => schema?.remove(), { once: true })

useHead(() => ({
  title: t('app.name'),
  meta: publicLanguage(route.path) ? [] : [{ name: 'robots', content: 'noindex' }],
}))

</script>


<template>
  <UApp :locale="uiLocale" :toaster="{ position: toastPosition, max: 1 }">
    <NuxtLoadingIndicator color="var(--tp-accent)" :height="2" />
    <NuxtLayout :name="publicPage ? 'visitor' : 'default'">
      <NuxtPage />
    </NuxtLayout>
  </UApp>
</template>
