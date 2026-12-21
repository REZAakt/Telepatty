import { isAppForeground, useNotifications } from '../composables/useNotifications'
import { emitBus } from '~~/core/bus'
import { defineStore } from 'pinia'
import { setUiStoreRef } from '../services/messenger'
import { useContactsStore } from './contacts'
import { useSettingsStore } from './settings'
import { useChatsStore } from './chats'
import type { Envelope } from '~~/core/protocol'

function short(pk: string): string {
  return pk ? `${pk.slice(0, 6)}…${pk.slice(-4)}` : ''
}

/** i18n without component context (this store lives outside setup()). */
function tSafe(key: string, params?: Record<string, unknown>): string {
  try {
    return (useNuxtApp().$i18n as unknown as { t: (k: string, p?: Record<string, unknown>) => string }).t(key, params)
  } catch {
    return key
  }
}

async function announce(title: string, body: string, to: string): Promise<void> {
  if (isAppForeground()) {
    emitBus('notice', { title, body, to })
    return
  }
  const shown = await useNotifications().show({ title, body, to })
  if (!shown && !document.hidden) emitBus('notice', { title, body, to })
}

async function setBadge(n: number): Promise<void> {
  await useNotifications().setBadge(n)
}

async function sounds(): Promise<ReturnType<typeof import('../composables/useSounds').useSounds>> {
  const { useSounds } = await import('../composables/useSounds')
  return useSounds()
}

export const useUiStore = defineStore('ui', {
  state: () => ({
    transportStatus: 'disconnected' as 'disconnected' | 'connecting' | 'connected',
    webrtcStatus: 'disconnected' as 'disconnected' | 'connecting' | 'connected',
    directPeers: [] as string[],
    peerOnlineUntil: {} as Record<string, number>,
    /** navigator.onLine — seeded at boot, kept fresh by the online/offline events */
    online: true,
    /** single-tab lock */
    isMainTab: true,
    updateReady: false,
    announcedRelease: null as { sequence: number; version: string } | null,
    updateState: 'idle' as 'idle' | 'checking' | 'applying' | 'success' | 'failed',
    updateIssue: null as 'unreachable' | 'offline' | 'pending' | 'install' | null,
    badge: 0,
    /** hash invite captured at startup (#/add?...) */
    pendingInvite: null as string | null,
    pendingChat: '',
  }),
  getters: {
    hasUpdate: state => state.updateReady || !!state.announcedRelease,
  },
  actions: {
    bindMessenger(): void {
      const self = this
      setUiStoreRef({
        get transportStatus() {
          return self.transportStatus
        },
        set transportStatus(v: 'disconnected' | 'connecting' | 'connected') {
          self.transportStatus = v
        },
        get webrtcStatus() {
          return self.webrtcStatus
        },
        set webrtcStatus(v: 'disconnected' | 'connecting' | 'connected') {
          self.webrtcStatus = v
        },
        get directPeers() {
          return self.directPeers
        },
        set directPeers(v: string[]) {
          self.directPeers = v
        },
        setPeerPresence: (pk, until) => { self.peerOnlineUntil[pk] = until },
        clearPeerPresence: () => { self.peerOnlineUntil = {} },
        notifyIncoming: (env: Envelope, live?: boolean) => void self.onIncoming(env, live),
        notifyFriendRequest: (env: Envelope) => void self.onFriendRequest(env),
        notifyFriendAccepted: (env: Envelope) => void self.onFriendAccepted(env),
      })
    },
    /**
     * A chat envelope landed. `live === false` means the Nostr transport handed
     * it over as mailbox catch-up (published while this device was closed or
     * offline): the unread badge/chats list still move, but nothing rings, toasts
     * or pops a system notification for history the user could not have answered.
     */
    async onIncoming(env: Envelope, live = true): Promise<void> {
      const contacts = useContactsStore()
      const settings = useSettingsStore()
      const chats = useChatsStore()
      void this.updateBadge()
      if (!live) return
      // user opt-out: no message notifications at all (Settings → Permissions)
      if (!settings.notifMessages) return
      // the chat the user is currently reading never notifies
      if (chats.readingChatId() === env.from || (contacts.friend(env.from)?.mutedUntil ?? 0) > Date.now()) return
      const name = contacts.displayName(env.from)
      // honest preview: file metadata instead of nothing, hidden content stays hidden
      const rawBody = env.file ? `${env.file.name}` : env.body ?? ''
      const body = settings.notifHideContent ? '· · ·' : rawBody || tSafe('notifications.newMessage')
      await Promise.all([
        announce(name || short(env.from), body, `/chat/${env.from}`),
        sounds().then((audio) => audio.playIncoming()),
      ])
    },
    async onFriendRequest(env: Envelope): Promise<void> {
      const name = env.name || short(env.from)
      await Promise.all([
        announce('Telepatty', tSafe('notifications.friendRequest', { name }), '/friends?tab=requests'),
        sounds().then((audio) => audio.playAlert()),
        this.updateBadge(),
      ])
    },
    async onFriendAccepted(env: Envelope): Promise<void> {
      if (useChatsStore().readingChatId() === env.from) return
      const name = env.name || short(env.from)
      await Promise.all([
        announce('Telepatty', tSafe('notifications.friendAccepted', { name }), `/chat/${env.from}`),
        sounds().then((audio) => audio.playAlert()),
        this.updateBadge(),
      ])
    },
    async updateBadge(): Promise<void> {
      const unread = useChatsStore().totalUnread
      this.badge = unread
      await setBadge(unread)
    },
  },
})

