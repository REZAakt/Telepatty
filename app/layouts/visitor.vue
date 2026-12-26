<script setup lang="ts">
import { homePath, publicLanguage, magazinePath } from '~~/core/public-routes'
const route = useRoute()
const lang = computed(() => publicLanguage(route.path) ?? 'fa')
const fa = computed(() => lang.value === 'fa')
</script>

<template>
  <div class="flex h-dvh flex-col">
    <header v-if="route.path.startsWith('/Magazine')" class="flex items-center gap-2 sm:gap-4 flex-wrap border-b border-(--tp-border) px-3 py-1.5 bg-(--tp-panel)">
      <SeasonalBrand :lang="lang" :home="homePath(lang)" />
      <NuxtLink v-if="!route.params.slug" class="ms-auto text-sm" :to="magazinePath(fa ? 'en' : 'fa')">{{ fa ? 'English' : 'فارسی' }}</NuxtLink>
      <NuxtLink :to="'/onboarding?lang=' + lang" class="ms-auto rounded-xl bg-(--tp-accent) px-2 sm:px-4 py-2 text-sm font-bold text-black">{{ fa ? 'شروع گفت‌وگو' : 'Start chatting' }}</NuxtLink>
    </header>
    <slot />
  </div>
</template>
