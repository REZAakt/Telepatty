<script setup lang="ts">
import { activateUpdate, rememberUpdate } from '../services/app-update'

defineProps<{ compact?: boolean }>()
const { t } = useI18n()
const ui = useUiStore()
const { app } = useRuntimeConfig()
const applying = computed(() => ui.updateState === 'applying')
const failed = computed(() => ui.updateState === 'failed')

async function applyUpdate() {
  if (!ui.updateReady || applying.value) return
  ui.updateState = 'applying'
  try {
    const registration = await navigator.serviceWorker.getRegistration(app.baseURL)
    const worker = registration?.waiting
    if (!worker) throw new Error('No update waiting')
    await activateUpdate(worker)
    rememberUpdate(app.buildId)
    window.location.reload()
  } catch {
    ui.updateState = 'failed'
  }
}
</script>

<template>
  <div
    v-if="ui.updateReady || ui.updateState !== 'idle'"
    class="tp-update flex items-center"
    :class="compact ? 'tp-update-compact shrink-0' : 'tp-panel flex-wrap gap-3 p-3'"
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
      <div v-if="!compact || (failed && !ui.updateReady)" class="min-w-0 flex-1">
        <p :class="{ 'text-error text-xs': failed }">{{ t(failed ? 'update.failed' : 'notifications.updateReady') }}</p>
        <p v-if="!compact && !failed" class="text-xs text-muted">{{ t('notifications.updateBody') }}</p>
      </div>
      <button
        v-if="ui.updateReady"
        type="button"
        class="tp-update-button"
        :disabled="applying"
        :aria-busy="applying"
        :title="t(failed ? 'update.failed' : 'notifications.updateReady')"
        @click="applyUpdate"
      >
        <UIcon v-if="!compact" :name="applying || failed ? 'i-lucide-refresh-cw' : 'i-lucide-download'" class="size-4" :class="{ 'animate-spin': applying }" />
        <span>{{ t(applying ? 'update.applying' : failed ? 'common.retry' : compact ? 'update.short' : 'update.now') }}</span>
      </button>
    </template>
  </div>
</template>

<style scoped>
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
