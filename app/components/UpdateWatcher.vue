<script setup lang="ts">
import { checkUpdateResult } from '../services/app-update'

const ui = useUiStore()
const { app } = useRuntimeConfig()
let registration: ServiceWorkerRegistration | undefined
let installing: ServiceWorker | null = null
let lastCheck = 0
let checking = false
let disposed = false
let interval: ReturnType<typeof setInterval>
let feedbackTimer: ReturnType<typeof setTimeout>

function syncWaiting() {
  if (!registration || disposed || ui.updateState === 'applying') return
  // The initial installation has no previous active worker to replace.
  const ready = !!registration.active && !!registration.waiting
  if (ready && !ui.updateReady) {
    ui.updateState = 'idle'
    void useSounds().playAlert()
  }
  ui.updateReady = ready
}

function trackInstall() {
  installing?.removeEventListener('statechange', syncWaiting)
  installing = registration?.installing ?? null
  installing?.addEventListener('statechange', syncWaiting)
  syncWaiting()
}

async function check() {
  if (disposed || checking || document.hidden || !navigator.onLine || ui.updateState === 'applying') return
  syncWaiting()
  if (registration?.installing || ui.updateReady || Date.now() - lastCheck < 15_000) return
  checking = true
  lastCheck = Date.now()
  try {
    if (!registration) {
      const reg = await navigator.serviceWorker.register(`${app.baseURL}sw.js`, {
        scope: app.baseURL, updateViaCache: 'none',
      })
      if (disposed) return
      registration = reg
      registration.addEventListener('updatefound', trackInstall)
      trackInstall()
    } else {
      await registration.update()
      syncWaiting()
    }
  } catch {
    // Network failures are retried on the next foreground or periodic check.
    lastCheck = 0
  } finally {
    checking = false
  }
}

function reconnect() {
  lastCheck = 0
  void check()
}

onMounted(() => {
  if (import.meta.dev || !('serviceWorker' in navigator)) return
  ui.updateState = checkUpdateResult(app.buildId)
  if (ui.updateState !== 'idle') {
    feedbackTimer = setTimeout(() => {
      if (!ui.updateReady) ui.updateState = 'idle'
    }, ui.updateState === 'success' ? 1800 : 6500)
  }
  void check()
  interval = setInterval(check, 120_000)
  document.addEventListener('visibilitychange', check)
  window.addEventListener('focus', check)
  window.addEventListener('online', reconnect)
})

onBeforeUnmount(() => {
  disposed = true
  clearInterval(interval)
  clearTimeout(feedbackTimer)
  document.removeEventListener('visibilitychange', check)
  window.removeEventListener('focus', check)
  window.removeEventListener('online', reconnect)
  registration?.removeEventListener('updatefound', trackInstall)
  installing?.removeEventListener('statechange', syncWaiting)
})
</script>

<template>
  <span v-if="false" />
</template>
