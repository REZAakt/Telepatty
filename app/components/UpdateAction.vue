<script setup lang="ts">
import { activateUpdate, rememberUpdate, requestWaitingUpdate } from '../services/app-update'

const props = defineProps<{ compact?: boolean }>()
const { t } = useI18n()
const ui = useUiStore()
const { app } = useRuntimeConfig()
const route = useRoute()
const busy = computed(() => ui.updateState === 'applying' || ui.updateState === 'checking')
const failed = computed(() => ui.updateState === 'failed')
const issue = computed(() => ui.updateIssue)
const title = computed(() => {
  if (issue.value) return t(`update.${issue.value}Title`)
  return t(failed.value ? 'update.failed' : 'notifications.updateReady')
})
const failureBody = computed(() => {
  if (issue.value === 'offline') return t('update.offlineBody')
  const reason = issue.value ? t(`update.${issue.value}Body`) : t('update.unchangedBody')
  return `${reason} ${t('update.vpnHint')}`
})

// The header stays mounted even if a blocked origin prevents loading Settings.
// Only this instance opens a dialog, including for attempts made in Settings.
const showFailure = ref(false)
if (props.compact) {
  watch(failed, value => { showFailure.value = value }, { immediate: true })
}

async function applyUpdate() {
  if ((!ui.hasUpdate && !failed.value) || busy.value) return
  ui.updateState = 'checking'
  ui.updateIssue = null
  try {
    const registration = await navigator.serviceWorker.getRegistration(app.baseURL)
    if (!registration?.active) throw new Error('No active worker')
    if (!registration.waiting && !navigator.onLine) {
      ui.updateIssue = 'offline'
    } else {
      const result = await requestWaitingUpdate(registration)
      if ('worker' in result) {
        ui.updateState = 'applying'
        await activateUpdate(result.worker)
        rememberUpdate(app.buildId)
        window.location.reload()
        return
      }
      ui.updateIssue = navigator.onLine ? result.issue : 'offline'
    }
  } catch {
    ui.updateIssue = !navigator.onLine ? 'offline' : ui.updateState === 'applying' ? 'install' : 'unreachable'
  }
  ui.updateState = 'failed'
}
</script>

<template>
  <UModal v-if="compact && failed" v-model:open="showFailure" :title="title" :description="failureBody">
    <template #footer>
      <UButton block :label="t('update.retry')" icon="i-lucide-refresh-cw" @click="applyUpdate" />
    </template>
  </UModal>
  <div
    v-if="(ui.hasUpdate || ui.updateState !== 'idle') && !(compact && route.path === '/settings/install')"
    class="tp-update flex items-center"
    :class="compact ? 'tp-update-compact shrink-0' : 'tp-panel update-card flex-wrap gap-3 p-4'"
    aria-live="polite"
  >
    <div v-if="ui.updateState === 'success'" class="tp-updated" :class="{ 'mx-auto': !compact }" role="status">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="10" />
        <path pathLength="1" d="m7.5 12 3 3 6-6" />
      </svg>
      {{ t(compact ? 'update.success' : 'update.installed') }}
    </div>
    <template v-else>
      <div v-if="!compact" class="flex gap-3 w-full items-start">
        <span class="update-symbol" :class="{ 'text-warning': issue }">
          <UIcon :name="issue === 'offline' ? 'i-lucide-wifi-off' : issue === 'unreachable' ? 'i-lucide-shield' : 'i-lucide-cloud-download'" />
        </span>
        <div class="flex-1 min-w-0">
          <p class="font-semibold text-sm">{{ title }}</p>
          <p v-if="ui.announcedRelease" class="text-xs mt-1 text-muted">
            {{ t('update.release') }} <bdi dir="ltr">{{ ui.announcedRelease.version }} · #{{ ui.announcedRelease.sequence }}</bdi>
          </p>
          <p class="text-sm text-muted leading-relaxed mt-2">
            {{ failed ? failureBody : t(ui.updateReady ? 'update.downloaded' : 'notifications.updateBody') }}
          </p>
        </div>
      </div>
      <button
        type="button"
        class="tp-update-button"
        :disabled="busy"
        :aria-busy="busy"
        :title="title"
        @click="applyUpdate"
      >
        <UIcon v-if="!compact" :name="busy || issue ? 'i-lucide-refresh-cw' : 'i-lucide-download'" class="size-4" :class="{ 'animate-spin': busy }" />
        <span>{{ t(busy ? `update.${ui.updateState}` : compact ? 'update.short' : failed ? 'update.retry' : 'update.now') }}</span>
      </button>
    </template>
  </div>
</template>

<style scoped>
.update-card {
  background: linear-gradient(125deg, color-mix(in srgb, var(--tp-accent) 8%, var(--tp-panel)), var(--tp-panel) 75%);
  border-color: color-mix(in srgb, var(--tp-accent) 24%, var(--tp-border));
  border-radius: 1.15rem;
}
.update-symbol {
  display: grid;
  place-items: center;
  width: 2.6rem;
  height: 2.6rem;
  border-radius: .9rem;
  background: color-mix(in srgb, currentColor 10%, transparent);
  font-size: 1.35rem;
}
.update-symbol:not(.text-warning) { color: var(--tp-accent); }
.update-card .tp-update-button { width: 100%; min-height: 2.7rem; border-radius: .85rem; margin-top: .2rem; }
.tp-update-button,
.tp-updated {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
  text-align: center;
  gap: 0.3rem;
  padding: 0.4rem 0.7rem;
  min-height: 2rem;
  border-radius: 999px;
  font-size: 0.8rem;
  font-weight: 700;
  white-space: nowrap;
}
.tp-update-button {
  cursor: pointer;
  background: var(--ui-primary);
  color: var(--ui-bg);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--ui-primary) 16%, transparent);
}
.tp-update-compact .tp-update-button,
.tp-update-compact .tp-updated {
  position: relative;
  min-height: 1.5rem;
  padding: 0 0.55rem;
  font-size: 0.72rem;
  font-weight: 600;
  box-shadow: none;
}
/* Vazirmatn's line box leaves more room below the baseline in both locales. */
.tp-update-button > span:last-child { transform: translateY(0.13em); }
.tp-update-compact .tp-update-button::after {
  content: "";
  position: absolute;
  inset: -8px 0;
}
.tp-update-compact .tp-updated svg { width: 0.9rem; }
.tp-update-button:hover { filter: brightness(1.09); }
.tp-update-button:disabled { cursor: progress; }
.tp-updated {
  color: var(--ui-success);
  background: color-mix(in srgb, currentColor 12%, transparent);
  animation: tp-confirm 350ms ease-out;
}
.tp-updated svg { width: 1.15rem; }
.tp-updated path {
  stroke-dasharray: 1;
  animation: tp-check 400ms 160ms ease-out backwards;
}
@keyframes tp-confirm {
  from { opacity: 0; transform: scale(0.9); }
}
@keyframes tp-check {
  from { stroke-dashoffset: 1; }
  to { stroke-dashoffset: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .tp-updated, .tp-updated path { animation: none; }
}
:global(.tp-reduced-motion .tp-updated path) { animation: none; }
</style>
