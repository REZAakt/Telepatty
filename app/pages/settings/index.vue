<script setup lang="ts">
import { dailyProfileLine } from '~~/core/profile-lines'

const { t, locale } = useI18n()
const today = ref(new Date())
const greeting = computed(() => dailyProfileLine(locale.value, today.value))
let midnight: ReturnType<typeof setTimeout>
function refreshDay() {
  clearTimeout(midnight)
  const now = new Date()
  today.value = now
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  midnight = setTimeout(refreshDay, tomorrow.getTime() - now.getTime())
}
onMounted(() => {
  refreshDay()
  document.addEventListener('visibilitychange', refreshDay)
})
onBeforeUnmount(() => {
  clearTimeout(midnight)
  document.removeEventListener('visibilitychange', refreshDay)
})
const settings = useSettingsStore()
const chats = useChatsStore()
const ui = useUiStore()
const details = computed<Record<string, string>>(() => ({
  language: settings.language === 'fa' ? 'فارسی' : 'English',
  appearance: t('settings.appearance.' + settings.appearance.colorMode),
  archived: chats.archivedIds.size ? String(chats.archivedIds.size) : '',
}))
const identity = useIdentityStore()
const effectEnabled = useVisualEffects()
const showCloth = computed(() => effectEnabled('cloth'))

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
  { key: 'archived', icon: 'i-lucide-archive', show: true },
  { key: 'blocked', icon: 'i-lucide-ban', show: true },
  { key: 'about', icon: 'i-lucide-info', show: true },
  { key: 'danger', icon: 'i-lucide-alert-octagon', show: true },
])

/** iOS-style grouping: main preferences, data & app, then the danger zone. */
const groups = computed(() => [
  sections.value.slice(0, 4),
  sections.value.slice(4, 7),
  sections.value.slice(7, 11),
  sections.value.slice(11),
])

/* tab title: «تنظیمات — Telepatty» / «Settings — Telepatty» */
usePageTitle(() => t('settings.title'))
</script>

<template>
  <div class="flex-1 overflow-y-auto tp-nav-scroll overscroll-contain">
    <div class="max-w-2xl w-full mx-auto p-3 flex flex-col gap-4">
      <!-- profile header -->
      <div class="relative isolate p-4 flex items-center gap-3"
        :class="{ 'min-h-28 text-white': showCloth }">
        <CanvasEffect v-if="showCloth" name="cloth" />
        <Avatar class="relative" :pk="identity.pk" :name="identity.displayName" :size="56" />
        <div class="relative min-w-0 flex-1">
          <p class="font-semibold truncate">{{ identity.displayName || 'Telepatty' }}</p>
          <p class="text-sm leading-5 mt-1 text-pretty" :class="showCloth ? 'text-white/90' : 'text-dimmed'" dir="auto">{{ greeting }}</p>
        </div>
      </div>

      <!-- grouped sections (iOS style rows) -->
      <div v-for="(group, gi) in groups" :key="gi" class="settings-group">
        <NuxtLink v-for="s in group" :key="s.key" :to="`/settings/${s.key}`"
          class="settings-link" :class="{ danger: s.key === 'danger' }">
          <span class="symbol"><UIcon :name="s.icon" /></span>
          <span class="grow font-medium">{{ t(`settings.sections.${s.key}`) }}</span>
          <span v-if="details[s.key]" class="text-sm text-muted">{{ details[s.key] }}</span>
          <NavBadge v-if="s.key === 'install' && ui.hasUpdate" :count="1" :title="t('notifications.updateReady')" />
          <UIcon name="i-lucide-chevron-right" class="size-4 shrink-0 text-muted rtl:rotate-180" />
        </NuxtLink>
      </div>
      <MakerCard class="mt-3" />
    </div>
  </div>
</template>

<style scoped>
.settings-group {
  border:1px solid color-mix(in srgb,var(--tp-accent) 12%,var(--tp-border));
  background:linear-gradient(135deg,color-mix(in srgb,var(--tp-accent) 5%,var(--tp-panel)),var(--tp-panel) 65%);
  border-radius:18px;
  overflow:hidden;
}
.settings-link {
  --tone:var(--tp-accent);
  position:relative;display:flex;align-items:center;gap:12px;padding:10px 16px;
  min-height:58px;font-size:.95rem;transition:background .15s;
}
.settings-link + .settings-link::before {
  content:"";position:absolute;inset-inline:66px 16px;top:0;height:1px;background:var(--tp-border);
}
.settings-link:is(:hover,:focus-visible) {background:color-mix(in srgb,var(--tone) 8%,transparent);outline-offset:-3px}
.symbol {
  flex:none;display:grid;place-items:center;width:38px;height:38px;font-size:20px;border-radius:12px;
  color:var(--tone);background:color-mix(in srgb,var(--tone) 11%,transparent);
}
.danger {--tone:var(--ui-error);color:var(--tone)}
</style>
