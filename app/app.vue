<script setup lang="ts">
import { en, fa_ir } from '@nuxt/ui/locale'

const { t } = useI18n()
const { attach } = useInviteHash()
const { dir } = useHtmlDir()
// UI strings follow the STORED language for the whole session: `useHtmlDir`
// owns <html lang/dir>, this owns the translations (both read the same setting,
// so they can never drift apart). Cold start is applied earlier and awaited by
// plugins/init.client.ts.
useAppLocale()

// Nuxt UI internals (popovers, toasts, selects) follow this locale — including
// its `dir` — so they mirror together with the app.
const uiLocale = computed(() => (dir.value === 'rtl' ? fa_ir : en))
const toastPosition = computed(() => (dir.value === 'rtl' ? 'top-left' : 'top-right'))

onMounted(() => {
  attach()
})

useHead(() => ({ title: t('app.name') }))

</script>


<template>
  <UApp :locale="uiLocale" :toaster="{ position: toastPosition, max: 1 }">
    <NuxtLoadingIndicator color="var(--tp-accent)" :height="2" />
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
  </UApp>
</template>
