<script setup lang="ts">
const { t } = useI18n()
const ui = useUiStore()
const identity = useIdentityStore()
const effectEnabled = useVisualEffects()

const sections = computed(() => [
  { key: 'appearance', icon: 'i-lucide-palette', show: true },
  { key: 'animations', icon: 'i-lucide-sparkles', show: true },
  { key: 'language', icon: 'i-lucide-languages', show: true },
  { key: 'privacy', icon: 'i-lucide-shield', show: true },
  { key: 'relays', icon: 'i-lucide-server', show: true },
  { key: 'connection', icon: 'i-lucide-network', show: true },
  { key: 'backup', icon: 'i-lucide-database-backup', show: true },
  { key: 'permissions', icon: 'i-lucide-key-round', show: true },
  { key: 'install', icon: 'i-lucide-download', show: true },
  { key: 'blocked', icon: 'i-lucide-ban', show: true },
  { key: 'about', icon: 'i-lucide-info', show: true },
  { key: 'danger', icon: 'i-lucide-alert-octagon', show: true },
])

/** iOS-style grouping: main preferences, data & app, then the danger zone. */
const groups = computed(() => [
  sections.value.slice(0, 4),
  sections.value.slice(4, 7),
  sections.value.slice(7, 10),
  sections.value.slice(10),
])

/* tab title: «تنظیمات — Telepatty» / «Settings — Telepatty» */
usePageTitle(() => t('settings.title'))
</script>

<template>
  <div class="flex-1 overflow-y-auto overscroll-contain">
    <div class="max-w-2xl w-full mx-auto p-3 flex flex-col gap-4">
      <!-- profile header -->
      <div class="tp-panel relative isolate overflow-hidden p-4 flex items-center gap-3" :class="{ 'min-h-28': effectEnabled('cloth') }">
        <CanvasEffect v-if="effectEnabled('cloth')" name="cloth" />
        <div v-if="effectEnabled('cloth')" class="absolute inset-0 pointer-events-none bg-gradient-to-r rtl:bg-gradient-to-l from-(--tp-panel)/85 via-(--tp-panel)/45 to-transparent" />
        <Avatar class="relative" :pk="identity.pk" :name="identity.displayName" :size="56" />
        <div class="relative min-w-0 flex-1">
          <p class="font-semibold truncate">{{ identity.displayName || 'Telepatty' }}</p>
          <p class="tp-mono text-xs text-dimmed truncate" dir="ltr">{{ identity.pk.slice(0, 24) }}…</p>
        </div>
      </div>

      <!-- grouped sections (iOS style rows) -->
      <div v-for="(group, gi) in groups" :key="gi" class="tp-panel overflow-hidden">
        <UButton
          v-for="s in group"
          :key="s.key"
          :to="`/settings/${s.key}`"
          variant="ghost"
          color="neutral"
          block
          class="tp-row rounded-none px-3 py-3 justify-start gap-3 border-b border-(--tp-border) last:border-b-0 hover:bg-elevated/40"
          :class="s.key === 'danger' ? 'text-error' : ''"
          :ui="{ leadingIcon: 'size-5 shrink-0', label: 'text-sm font-medium truncate', trailingIcon: 'size-4 shrink-0 text-dimmed rtl:rotate-180' }"
          :icon="s.icon"
          trailing-icon="i-lucide-chevron-right"
          trailing
        >
          <span class="truncate">{{ t(`settings.sections.${s.key}`) }}</span>
          <NavBadge v-if="s.key === 'install' && ui.hasUpdate" :count="1" :title="t('notifications.updateReady')" />
        </UButton>
      </div>
    </div>
  </div>
</template>
