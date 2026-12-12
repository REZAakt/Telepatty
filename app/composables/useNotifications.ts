/** Local notifications via the service worker (no push — app must be running). */
export interface ShowOpts {
  title: string
  body: string
  to: string
}

export function isAppForeground(): boolean {
  return !document.hidden && document.visibilityState === 'visible' && document.hasFocus()
}

const incomingTag = 'telepatty-incoming'
let fallback: Notification | undefined

export const useNotifications = () => {
  const supported = import.meta.client && 'Notification' in window

  const registration = async (): Promise<ServiceWorkerRegistration | null> => {
    if (!import.meta.client || !('serviceWorker' in navigator)) return null
    try {
      return (await navigator.serviceWorker.getRegistration()) ?? null
    } catch {
      return null
    }
  }

  const state = async (): Promise<NotificationPermission | 'unsupported'> => {
    if (!supported) return 'unsupported'
    return Notification.permission
  }

  const request = async (): Promise<NotificationPermission | 'unsupported'> => {
    if (!supported) return 'unsupported'
    try {
      return await Notification.requestPermission()
    } catch {
      return Notification.permission
    }
  }

  /** Show through the service worker when possible (click → focus chat). */
  const show = async (opts: ShowOpts): Promise<boolean> => {
    if (!supported || Notification.permission !== 'granted') return false
    const reg = await registration()
    const tag = opts.to === '/settings/permissions' ? 'telepatty-test' : incomingTag
    const payload = {
      body: opts.body, icon: '/icons/icon-192.png', tag, renotify: true, data: { to: opts.to },
    }
    if (reg?.active) {
      try {
        await reg.showNotification(opts.title, payload)
        return true
      } catch {
        // Desktop browsers may still support a page notification.
      }
    }
    try {
      const n = new Notification(opts.title, payload)
      if (tag === incomingTag) fallback = n
      n.onclick = () => {
        window.focus()
        n.close()
        void navigateTo(opts.to)
      }
      return true
    } catch {
      return false
    }
  }

  const dismissChat = async (chatId: string): Promise<void> => {
    const to = `/chat/${chatId}`
    if (fallback?.data?.to === to) {
      fallback.close()
      fallback = undefined
    }
    if (!supported || Notification.permission !== 'granted') return
    try {
      const reg = await registration()
      const shown = await reg?.getNotifications({ tag: incomingTag })
      for (const n of shown ?? []) {
        if (n.data?.to === to) n.close()
      }
    } catch {
      // Notification enumeration is optional.
    }
  }

  const setBadge = async (count: number): Promise<void> => {
    const nav = navigator as Navigator & { setAppBadge?: (n?: number) => void; clearAppBadge?: () => void }
    try {
      if (count > 0) await nav.setAppBadge?.(count)
      else await nav.clearAppBadge?.()
    } catch {
      /* unsupported */
    }
  }

  const navigateFromNotification = (): void => {
    if (!import.meta.client) return
    const router = useRouter()
    navigator.serviceWorker?.addEventListener('message', ({ data }) => {
      if (data?.type === 'telepatty-notification' && typeof data.to === 'string') {
        void router.push(data.to)
      }
    })
  }

  return { supported, state, request, show, dismissChat, setBadge, navigateFromNotification, registration }
}
