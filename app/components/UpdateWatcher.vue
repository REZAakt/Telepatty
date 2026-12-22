<script setup lang="ts">
import { checkUpdateResult } from '../services/app-update'
import { getMessenger } from '../services/messenger'
import { readRelease, validPublisher } from '~~/core/release.mjs'
import type { SubCloser } from 'nostr-tools/abstract-pool'

const ui = useUiStore()
const { app, public: config } = useRuntimeConfig()
const publisher = config.releasePublicKey
const installed = Number(config.releaseNumber)
const cacheKey = 'tp.signed-release'
const sounds = useSounds()
let subscription: SubCloser | undefined
let lastQuery = 0
let registration: ServiceWorkerRegistration | undefined
let installing: ServiceWorker | null = null
let lastCheck = 0
let checking = false
let disposed = false
let interval: ReturnType<typeof setInterval>
let feedbackTimer: ReturnType<typeof setTimeout>

function receiveRelease(event: unknown, cached = false) {
  if (disposed) return
  const release = readRelease(event, publisher, ui.announcedRelease?.sequence ?? installed)
  if (!release) return
  if (!cached && !ui.hasUpdate) void sounds.playAlert()
  ui.announcedRelease = { sequence: release.sequence, version: release.version }
  if (cached) return
  try {
    localStorage.setItem(cacheKey, JSON.stringify(release.event))
  } catch {}
  reconnect()
}

function checkRelays() {
  if (disposed || document.hidden || !navigator.onLine || !validPublisher(publisher) ||
    ui.transportStatus !== 'connected' || Date.now() - lastQuery < 60_000) return
  subscription?.close()
  subscription = getMessenger()?.nostr?.checkReleases(publisher, event => receiveRelease(event))
  if (subscription) lastQuery = Date.now()
}

function syncWaiting() {
  if (!registration || disposed || ui.updateState === 'applying') return
  // The initial installation has no previous active worker to replace.
  const ready = !!registration.active && !!registration.waiting
  if (ready && !ui.updateReady) {
    if (ui.updateState !== 'checking') ui.updateState = 'idle'
    ui.updateIssue = null
    if (!ui.announcedRelease) void sounds.playAlert()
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
  checkRelays()
  if (disposed || checking || document.hidden || !navigator.onLine || ui.updateState === 'applying' || ui.updateState === 'checking') return
  syncWaiting()
  if (registration?.installing || ui.updateReady || Date.now() - lastCheck < 15_000) return
  checking = true
  lastCheck = Date.now()
  try {
    if (!registration) {
      const existing = await navigator.serviceWorker.getRegistration(app.baseURL)
      const reg = existing ?? await navigator.serviceWorker.register(`${app.baseURL}sw.js`, {
        scope: app.baseURL, updateViaCache: 'none',
      })
      if (disposed) return
      registration = reg
      registration.addEventListener('updatefound', trackInstall)
      trackInstall()
      if (!existing || reg.installing || reg.waiting) return
    }
    await registration.update()
    syncWaiting()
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
  if (validPublisher(publisher)) {
    try {
      const cached = localStorage.getItem(cacheKey)
      if (cached && cached.length < 2048) receiveRelease(JSON.parse(cached), true)
    } catch {}
    stopTransportWatch = watch(() => ui.transportStatus, checkRelays)
  }
  ui.updateState = checkUpdateResult(app.buildId)
  if (ui.updateState === 'failed') {
    ui.updateIssue = navigator.onLine ? null : 'offline'
  } else if (ui.updateState === 'success') {
    feedbackTimer = setTimeout(() => {
      if (ui.updateState === 'success') ui.updateState = 'idle'
    }, 1800)
  }
  void check()
  interval = setInterval(check, 120_000)
  document.addEventListener('visibilitychange', check)
  window.addEventListener('focus', check)
  window.addEventListener('online', reconnect)
})

let stopTransportWatch: (() => void) | undefined
onBeforeUnmount(() => {
  disposed = true
  stopTransportWatch?.()
  subscription?.close()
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
