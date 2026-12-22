<script setup lang="ts">
import { homePath, publicLanguage, magazinePath } from '~~/core/public-routes'
const base = useRuntimeConfig().app.baseURL
const route = useRoute()
const lang = computed(() => publicLanguage(route.path) ?? 'fa')
const fa = computed(() => lang.value === 'fa')
</script>

<template>
  <div class="flex h-dvh flex-col">
    <header v-if="route.path.startsWith('/Magazine')" class="flex items-center gap-4 border-b border-(--tp-border) p-3">
      <NuxtLink :to="homePath(lang)" class="flex items-center gap-2 font-bold">
        <img :src="base + 'icons/icon-192.png'" width="32" height="32" alt="">
        {{ fa ? 'تلپاتی' : 'Telepatty' }}
      </NuxtLink>
      <NuxtLink v-if="!route.params.slug" class="ms-auto text-sm" :to="magazinePath(fa ? 'en' : 'fa')">{{ fa ? 'English' : 'فارسی' }}</NuxtLink>
      <NuxtLink :to="'/onboarding?lang=' + lang" class="ms-auto rounded-xl bg-(--tp-accent) px-4 py-2 text-sm font-bold text-black">{{ fa ? 'شروع گفت‌وگو' : 'Start chatting' }}</NuxtLink>
    </header>
    <slot />
  </div>
</template>
