import { configurePush, refreshPush } from '../services/push'
import { acquireTabLock } from '~~/core/tab-lock'
import { activateLocale } from '../composables/useAppLocale'
import { createMessenger, getMessenger } from '../services/messenger'

/** Client bootstrap: db → stores → routing gate → messenger → global listeners. */

export default defineNuxtPlugin(async () => {
  if (!import.meta.client) return
  const ui = useUiStore()
  ui.bindMessenger()
  // the chip must not claim "online" on a phone that has no network at all:
  // seed the flag from the browser (the 'online'/'offline' events keep it fresh
  // from here on). core/connection.ts decides what the chip finally says.
  ui.online = navigator.onLine

  // Install detection + the browser's `beforeinstallprompt` are captured FIRST,
  // before any identity/gate work: the event can fire early on a phone, and the
  // guide must also be offered to a brand-new user who has no account yet (the
  // old call lived inside the transports branch, so onboarding never saw it).
  useInstall().capture()

  const settings = useSettingsStore()
  await settings.load()
  // i18n follows the restored setting (no_prefix strategy — a single locale).
  // settings.language was seeded synchronously from localStorage before this
  // plugin ran, so this is never "the default clobbering the user's choice".
  // `activateLocale` LOADS the locale's messages before the switch (see its
  // doc-comment — flipping the ref alone leaves every `t()` falling back to
  // English) and it is awaited HERE, before the app mounts, so the first frame
  // is already in the stored language with no English flash.
  await activateLocale(useNuxtApp().$i18n, settings.language)

  // apply the stored appearance BEFORE the app renders (no theme flash, and
  // "reduce motion"/bubble style/colors take effect from the first frame).
  try {
    const theme = useTheme()
    const mode = useColorMode()
    theme.apply()
    // Keep inline surface colors in sync when the OS switches mid-session.
    watch(() => mode.value, () => {
      if (settings.appearance.colorMode === 'system') theme.apply()
    })
  } catch {
    /* never block boot on theming */
  }
  const identity = useIdentityStore()
  await identity.bootstrap()
  const contacts = useContactsStore()
  await contacts.load()
  const chats = useChatsStore()
  await chats.load()

  const router = useRouter()
  const route = useRoute()
  const path = route.path

  if (!identity.exists) {
    // requirement: NOTHING is usable before the identity exists — the
    // onboarding flow is the only allowed route (the old /add exception let
    // people browse the app without an account).
    if (!path.startsWith('/onboarding')) {
      await router.replace('/onboarding')
    }
  } else if (identity.locked) {
    if (/^\/chat\/[a-f0-9]{64}$/.test(path)) ui.pendingChat = path
    if (!path.startsWith('/lock')) await router.replace('/lock')
  } else if (path.startsWith('/onboarding') || path.startsWith('/lock')) {
    await router.replace('/')
  }

  /**
   * ONE guard for EVERY navigation, not just boot.
   *
   * The lock used to be checked ONCE at boot, so after unlocking — or after
   * tapping the header lock button — changing the page never asked for the
   * passphrase again (the reported «قفلی که گذاشتی وقتی صفحه رو عوض کنی دیگه
   * نمیپرسه قفل رو وارد کن»). Both gates now run on every route change, so a
   * locked app cannot be navigated past.
   */
  router.beforeEach((to) => {
    if (!identity.exists) return to.path.startsWith('/onboarding') ? true : '/onboarding'
    if (identity.locked) {
      if (/^\/chat\/[a-f0-9]{64}$/.test(to.path)) ui.pendingChat = to.path
      return to.path.startsWith('/lock') ? true : '/lock'
    }
    // unlocked: onboarding and lock are dead ends
    if (to.path.startsWith('/onboarding') || to.path.startsWith('/lock')) return '/'
    return true
  })

  /**
   * Settings → Relays / Connection edits must reach the RUNNING transports: both
   * snapshot their relay/ICE config at `start()`, so without this the app kept
   * using the boot-time relay set — the reported «کانکشن رو عوض کردم کلا افلاین
   * شد دیگه انلاین نمیشه». Registered outside the transports branch: a change
   * made before the messenger exists is picked up when it starts (it reads the
   * current settings), and one made after is applied live.
   */
  watch(
    () => [settings.relays.join(','), settings.requireMinRelays, settings.webrtcMode, settings.iceServersText].join('|'),
    () => getMessenger()?.applySettings(),
  )

  const { pushURL, pushKey } = useRuntimeConfig().public
  let ownsTab = false
  watch(() => [
    settings.notifMessages, settings.language,
    ...contacts.friends.map(f => f.pk + ':' + (f.mutedUntil ?? 0)),
    ...contacts.blocks.map(b => b.pk),
  ].join('|'), () => { if (ownsTab) refreshPush() })
  let starting = false
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  const clearRetry = () => {
    clearTimeout(retryTimer)
    retryTimer = undefined
  }

  // Creating, restoring or unlocking an identity in this tab all use the same
  // startup path as a returning user. Hold the tab lock across app lock/unlock.
  const startMessenger = async (): Promise<void> => {
    if (!identity.ready || starting || getMessenger()?.nostr) return
    clearRetry()
    starting = true
    ui.transportStatus = 'connecting'
    try {
      if (!ownsTab) {
        ownsTab = await acquireTabLock(navigator.locks, () => {})
        ui.isMainTab = ownsTab
        if (ownsTab) {
          useNotifications().navigateFromNotification()
          configurePush(pushURL, pushKey)
        }
      }
      if (identity.ready && ownsTab) {
        refreshPush()
        await (getMessenger() ?? createMessenger()).start()
      }
    } catch (error) {
      getMessenger()?.stop()
      console.error('[telepatty] messenger start failed', error)
    } finally {
      starting = false
      if (identity.ready && !getMessenger()?.nostr) {
        ui.transportStatus = 'disconnected'
        retryTimer = setTimeout(() => void startMessenger(), 3_000)
      }
    }
  }

  watch(() => identity.ready, (ready) => {
    if (ready) {
      void startMessenger()
    } else {
      clearRetry()
      getMessenger()?.stop()
      ui.transportStatus = 'disconnected'
    }
  }, { immediate: true, flush: 'sync' })

  const onNetworkChange = () => {
    ui.online = navigator.onLine
    if (ui.online) {
      if (ownsTab) refreshPush()
      void getMessenger()?.reconnect()
    }
  }
  const onVisible = () => {
    if (document.visibilityState !== 'visible') return
    if (identity.ready && identity.hasLock && identity.sessionExpiresAt > 0 && identity.sessionExpiresAt < Date.now()) {
      identity.lockNow()
      void router.replace('/lock')
      return
    }
    if (ownsTab) refreshPush(true)
    void getMessenger()?.reconnect()
    void ui.updateBadge()
  }
  window.addEventListener('online', onNetworkChange)
  window.addEventListener('offline', onNetworkChange)
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('focus', onVisible)
  onNetworkChange()
})
