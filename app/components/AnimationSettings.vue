<script setup lang="ts">
import { visualEffects, type VisualEffect } from '~~/core/theme'

const settings = useSettingsStore()
const theme = useTheme()
const quality = useEffectQuality()
const { t } = useI18n()
const appearance = computed(() => settings.appearance)
const systemReduced = useMediaQuery('(prefers-reduced-motion: reduce)')
const icons: Record<VisualEffect, string> = {
  flameWrap: 'i-lucide-log-in',
  droplets: 'i-lucide-messages-square',
  particleScroll: 'i-lucide-message-circle',
  blaze: 'i-lucide-book-open',
  cloth: 'i-lucide-settings',
  ripple: 'i-lucide-smartphone',
  liquidObject: 'i-lucide-monitor',
}
const labels = 'settings.appearance.effects'
</script>

<template>
  <div class="space-y-4">
    <div class="tp-panel overflow-hidden">
      <button type="button" role="switch" :aria-checked="appearance.effectsEnabled" aria-labelledby="all-motion"
        class="motion-row bg-(--tp-accent)/8" @click="theme.update({ effectsEnabled: !appearance.effectsEnabled })">
        <UIcon name="i-lucide-sparkles" class="size-6 mx-1 shrink-0 text-(--tp-accent)" />
        <span class="flex-1">
          <strong id="all-motion" class="block">{{ t(labels + '.all') }}</strong>
          <span class="block text-xs text-muted leading-5 mt-1">{{ t(labels + (appearance.effectsEnabled ? '.hint' : '.off')) }}</span>
        </span>
        <span class="toggle" aria-hidden="true" />
      </button>
    </div>
    <p v-if="appearance.reducedMotion || systemReduced" role="status" class="text-sm text-muted px-2 leading-6">
      {{ t(labels + '.paused') }}
    </p>
    <div v-if="appearance.effectsEnabled" class="tp-panel p-4">
      <SettingsChoices :label="t(labels + '.mode')" :model-value="appearance.autoEffects ? 'auto' : 'manual'"
        :items="[
          { value: 'auto', label: t(labels + '.auto'), icon: 'i-lucide-sparkles' },
          { value: 'manual', label: t(labels + '.manual'), icon: 'i-lucide-settings' },
        ]" @update:model-value="theme.update({ autoEffects: $event === 'auto' })" />
      <p class="text-xs text-muted leading-5 mt-3">
        {{ t(labels + (appearance.autoEffects ? '.autoHint' : '.manualHint')) }}
      </p>
      <p v-if="appearance.autoEffects && !appearance.reducedMotion && !systemReduced"
        class="text-sm font-semibold mt-2 text-(--tp-accent)" role="status">
        {{ t(labels + '.quality.' + quality) }}
      </p>
    </div>
    <section aria-labelledby="motion-pages">
      <h2 id="motion-pages" class="px-2 mb-2 text-sm font-semibold text-muted">{{ t(labels + '.pages') }}</h2>
      <div class="tp-panel overflow-hidden divide-y divide-(--tp-border)">
        <button v-for="effect in visualEffects" :key="effect" type="button" role="switch" class="motion-row"
          :aria-checked="appearance.effectsEnabled && appearance[effect]" :disabled="!appearance.effectsEnabled"
          :aria-labelledby="effect" :aria-describedby="effect + '-hint'" @click="theme.update({ [effect]: !appearance[effect] })">
          <span class="grid place-items-center size-8 rounded-xl shrink-0 bg-(--tp-accent)/10 text-(--tp-accent)">
            <UIcon :name="icons[effect]" class="size-[18px]" />
          </span>
          <span class="flex-1">
            <span :id="effect" class="block font-medium">{{ t(labels + '.' + effect + '.title') }}</span>
            <span :id="effect + '-hint'" class="block text-xs text-muted leading-5">{{ t(labels + '.' + effect + '.hint') }}</span>
          </span>
          <span class="toggle" aria-hidden="true" />
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.motion-row {
  display: flex;
  align-items: center;
  width: 100%;
  gap: .875rem;
  padding: .875rem 1rem;
  text-align: start;
  font-size: .9rem;
  cursor: pointer;
}
.motion-row:disabled { opacity: .55; cursor: default; }
.motion-row:enabled:hover { background-color: color-mix(in srgb, var(--tp-accent) 12%, transparent); }
.motion-row:focus-visible { outline: 2px solid var(--tp-accent); outline-offset: -3px; }
.toggle {
  flex: none;
  width: 2.625rem;
  padding: 3px;
  border-radius: 99px;
  background: var(--ui-text-dimmed);
  transition: background-color .18s;
}
.toggle::before {
  content: '';
  display: block;
  width: 1.125rem;
  height: 1.125rem;
  border-radius: 50%;
  background: white;
  box-shadow: 0 1px 4px #0003;
  transition: translate .22s ease-out;
}
[aria-checked="true"] .toggle { background: var(--tp-accent); }
[aria-checked="true"] .toggle::before { translate: calc(1.5rem - 6px); }
[aria-checked="true"]:dir(rtl) .toggle::before { translate: calc(6px - 1.5rem); }
</style>
