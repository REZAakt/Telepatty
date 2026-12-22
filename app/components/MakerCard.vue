<script setup lang="ts">
import portrait from '~/assets/reza-akbarpour.png'

const { t } = useI18n()
const enabled = useVisualEffects()
</script>

<template>
  <NuxtLink to="/settings/maker" class="maker-card relative isolate flex items-center gap-3 px-4 py-3 rounded-2xl text-white">
    <CanvasEffect v-if="enabled('flameWrap')" name="flameWrap" />
    <span class="block overflow-hidden rounded-full relative size-11 shrink-0 ring-1 ring-white/25">
      <img :src="portrait" alt="" class="size-full object-cover origin-[50%_25%] scale-[1.65]" />
    </span>
    <div class="relative flex-1">
      <p class="text-xs font-medium text-cyan-200">{{ t('settings.maker.title') }}</p>
      <p class="mt-0.5 text-base font-bold">{{ t('settings.maker.name') }}</p>
    </div>
    <UIcon name="i-lucide-chevron-right" class="relative size-5 rtl:rotate-180" />
  </NuxtLink>
</template>

<style scoped>
.maker-card {
  background: radial-gradient(ellipse at 30% 120%, #144460, transparent 65%), linear-gradient(115deg, #071421, #101329);
  overflow-x: clip;
  overflow-clip-margin: 11px;
  box-shadow: inset 0 0 0 1px #82deff40;
}
</style>
