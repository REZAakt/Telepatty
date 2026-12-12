/** Local notifications via the service worker (no push — app must be running). */
export interface ShowOpts {
  title: string
  body: string
  to: string
}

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
  const show = async (opts: ShowOpts): Promise<void> => {
    if (!supported || Notification.permission !== 'granted') return
    const reg = await registration()
    const payload = { body: opts.body, icon: '/icons/icon-192.png', tag: 'telepatty-incoming', data: { to: opts.to } }
    if (reg) {
      await reg.showNotification(opts.title, payload)
    } else {
      const router = useRouter()
      const n = new Notification(opts.title, payload)
      n.onclick = () => {
        window.focus()
        n.close()
        void router.push(opts.to)
      }
    }
  }

  const setBadge = async (count: number): Promise<void> => {
    const nav = navigator as Navigator & { setAppBadge?: (n?: number) => void; clearAppBadge?: () => void }
    try {
      if (count > 0) nav.setAppBadge?.(count)
      else nav.clearAppBadge?.()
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

  return { supported, state, request, show, setBadge, navigateFromNotification, registration }
}
