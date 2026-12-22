<script setup lang="ts">
import portrait from '~/assets/reza-akbarpour.png'

const { t } = useI18n()
const enabled = useVisualEffects()
const links = [
  { label: 'site', value: 'rezaakbarpour.ir', href: 'https://rezaakbarpour.ir/', icon: 'i-lucide-globe' },
  { label: 'email', value: 'rreza.aak@gmail.com', href: 'mailto:rreza.aak@gmail.com', icon: 'i-lucide-mail' },
]
</script>

<template>
  <article class="space-y-5 pb-6">
    <header class="maker-header relative isolate overflow-hidden rounded-none px-4 pt-6 pb-16 text-center">
      <CanvasEffect v-if="enabled('blaze')" name="blaze" rising class="-z-10" />
      <span class="block overflow-hidden rounded-full mx-auto size-28 ring-2 ring-orange-300/50">
        <img :src="portrait" :alt="t('settings.maker.name')" class="size-full object-cover origin-[50%_25%] scale-[1.65]" />
      </span>
      <h2 class="mt-4 text-2xl font-bold">{{ t('settings.maker.name') }}</h2>
      <p class="relative mt-1 text-sm font-medium">{{ t('settings.maker.role') }}</p>
    </header>
    <div class="space-y-3 px-1 text-sm leading-7">
      <p>{{ t('settings.maker.intro') }}</p>
      <h3 class="text-base font-bold">{{ t('settings.maker.story') }}</h3>
      <p>{{ t('settings.maker.bio') }}</p>
      <p>{{ t('settings.maker.design') }}</p>
    </div>
    <section>
      <h3 class="px-1 mb-2 font-bold">{{ t('settings.maker.contact') }}</h3>
      <div class="tp-panel divide-y divide-(--tp-border)">
        <a v-for="link in links" :key="link.label" :href="link.href" :target="link.label === 'site' ? '_blank' : undefined"
          rel="noopener noreferrer" class="flex items-center gap-3 p-3 hover:bg-elevated/40">
          <UIcon :name="link.icon" class="size-5 text-(--tp-accent)" />
          <span class="flex-1">
            <span class="block text-xs text-muted">{{ t('settings.maker.' + link.label) }}</span>
            <bdi dir="ltr" class="text-sm font-medium">{{ link.value }}</bdi>
          </span>
          <UIcon name="i-lucide-external-link" class="size-4 text-muted rtl:-scale-x-100" />
        </a>
      </div>
    </section>
  </article>
</template>

<style scoped>
.maker-header {
  text-shadow: 0 1px 3px var(--tp-bg), 0 0 8px var(--tp-bg);
}
</style>
