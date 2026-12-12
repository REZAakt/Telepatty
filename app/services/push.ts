import { ref } from 'vue'
import { bytesToHex } from '~~/core/crypto'
import { pushHash, pushToken } from '~~/core/push'
import type { Envelope } from '~~/core/protocol'
import { useIdentityStore } from '../stores/identity'
import { useContactsStore } from '../stores/contacts'
import { useSettingsStore } from '../stores/settings'

const deviceKey = 'tp.push.device.v1'
const enabledKey = 'tp.push.enabled.v1'
const cacheName = 'tp-push-v1'
let server = ''
let publicKey = ''
let registration: ServiceWorkerRegistration | undefined
let generation = 0
let syncedAt = 0
let serial = Promise.resolve()
const topics = new Map<string, string>()
export const pushConfigured = ref(false)
export const pushStatus = ref<'off' | 'busy' | 'active' | 'failed' | 'unsupported'>('off')
export const pushEnabled = ref(false)

async function post(path: string, payload: object, keepalive = false) {
  const result = await fetch(server + '/' + path, {
    method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    signal: AbortSignal.timeout(12000), keepalive,
  })
  if (!result.ok) throw new Error('Push request failed')
}

export function configurePush(url: string, key: string) {
  server = url
  publicKey = key
  pushConfigured.value = Boolean(url && key)
  if (!pushConfigured.value) return
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    pushStatus.value = 'unsupported'
    return
  }
  pushEnabled.value = localStorage.getItem(enabledKey) === '1'
  void navigator.serviceWorker.ready.then(reg => {
    registration = reg
    refreshPush()
  })
}

async function register(sub: PushSubscription, current: number) {
  const identity = useIdentityStore()
  const contacts = useContactsStore()
  const sk = identity.skBytes
  const pk = identity.pk
  if (!sk || !registration || !pk) throw new Error('Account unavailable')
  const routes = []
  const chats: Record<string, string> = {}
  for (const friend of contacts.friends) {
    if (contacts.blockedPks.has(friend.pk)) continue
    let topic = topics.get(friend.pk)
    if (!topic) {
      try { topic = await pushHash(await pushToken(sk, friend.pk, pk)) }
      catch { continue } // invalid imported peer key
    }
    chats[topic] = friend.pk
    routes.push({ topic, muted: Math.max(0, Math.floor(friend.mutedUntil || 0)) })
  }
  if (current !== generation || !identity.ready || identity.pk !== pk) return
  topics.clear()
  for (const [topic, peer] of Object.entries(chats)) topics.set(peer, topic)
  const device = localStorage.getItem(deviceKey) || bytesToHex(crypto.getRandomValues(new Uint8Array(32)))
  localStorage.setItem(deviceKey, device)
  const cache = await caches.open(cacheName)
  const language = useSettingsStore().language
  await cache.put(new URL('push-routes', registration.scope), Response.json({ chats, language }))
  await post('register', { device, subscription: sub.toJSON(), routes, publicKey })
  syncedAt = Date.now()
}

function enqueue(sub?: Promise<PushSubscription>, remove = false) {
  const current = ++generation
  pushStatus.value = 'busy'
  serial = serial.then(async () => {
    if (remove) {
      topics.clear()
      const device = localStorage.getItem(deviceKey)
      const reg = registration ?? await navigator.serviceWorker?.getRegistration()
      const existing = await reg?.pushManager?.getSubscription()
      await Promise.allSettled([caches.delete(cacheName), existing?.unsubscribe()])
      if (device && server) await post('remove', { device }, true)
      localStorage.removeItem(deviceKey)
      if (current === generation) pushStatus.value = 'off'
      return
    }
    const subscription = await (sub ?? registration?.pushManager.getSubscription())
    if (current !== generation) return
    if (!subscription) throw new Error('Subscription unavailable')
    await register(subscription, current)
    if (current === generation) pushStatus.value = 'active'
  }).catch(() => {
    if (current === generation) pushStatus.value = 'failed'
  })
  return serial
}

// Called directly by a tap, including on iOS Home Screen apps.
export function enablePush() {
  if (!registration || !pushConfigured.value || !useSettingsStore().notifMessages) {
    pushStatus.value = 'failed'
    return
  }
  try {
    const raw = publicKey.replace(/-/g, '+').replace(/_/g, '/')
    const applicationServerKey = Uint8Array.from(atob(raw), c => c.charCodeAt(0))
    const sub = registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })
    localStorage.setItem(enabledKey, '1')
    pushEnabled.value = true
    return enqueue(sub)
  } catch {
    pushStatus.value = 'failed'
  }
}

export function disablePush() {
  pushEnabled.value = false
  localStorage.removeItem(enabledKey)
  if (!localStorage.getItem(deviceKey) && !registration) return Promise.resolve()
  return enqueue(undefined, true)
}

export function refreshPush(onFocus = false) {
  if (!pushConfigured.value || !registration || !useIdentityStore().ready) return
  if (!pushEnabled.value || !useSettingsStore().notifMessages || Notification.permission !== 'granted') {
    if (pushEnabled.value || localStorage.getItem(deviceKey)) void disablePush()
    return
  }
  if (onFocus && pushStatus.value === 'active' && Date.now() - syncedAt < 3600000) return
  void enqueue()
}

export async function testPush() {
  try {
    await post('test', { device: localStorage.getItem(deviceKey) })
    return true
  } catch { return false }
}

// Only relay-published chats need a wakeup. A direct data channel already requires a running client.
export async function notifyPush(env: Envelope, sk: Uint8Array) {
  if (!server || env.type !== 'chat') return
  try {
    const ttl = env.expireAt ? Math.min(3600, Math.floor((env.expireAt - Date.now()) / 1000)) : 3600
    if (ttl < 1) return
    const token = await pushToken(sk, env.to, env.to)
    await post('notify', { token, event: await pushHash(env.id), ttl }, true)
  } catch { /* Notification availability never changes message delivery. */ }
}

export async function seenPush(env: Envelope) {
  const topic = topics.get(env.from)
  if (!server || !pushEnabled.value || !topic) return
  try {
    await post('seen', { device: localStorage.getItem(deviceKey), topic, event: await pushHash(env.id) }, true)
  } catch { /* The same notification tag also replaces a late duplicate. */ }
}
