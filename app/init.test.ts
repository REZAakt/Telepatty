import { effectScope, reactive, watch } from 'vue'
import { expect, it, vi } from 'vitest'
import { acquireTabLock } from '~~/core/tab-lock'
import { createMessenger } from './services/messenger'

vi.mock('~~/core/tab-lock', () => ({ acquireTabLock: vi.fn(async () => true) }))
vi.mock('./composables/useAppLocale', () => ({ activateLocale: vi.fn() }))
vi.mock('./services/messenger', () => {
  const messenger = {
    nostr: null as object | null,
    start: vi.fn(async () => { messenger.nostr = {} }),
    stop: vi.fn(() => { messenger.nostr = null }),
    reconnect: vi.fn(),
  }
  let instance: typeof messenger | null = null
  return {
    getMessenger: () => instance,
    createMessenger: vi.fn(() => (instance = messenger)),
  }
})

it('starts on first identity creation and restarts after unlocking in the same tab', async () => {
  const identity = reactive({ ready: false, exists: false, locked: false, bootstrap: vi.fn() })
  const ui = { online: true, isMainTab: true, transportStatus: 'disconnected', bindMessenger: vi.fn() }
  const scope = effectScope()
  const globals = {
    defineNuxtPlugin: (setup: unknown) => setup,
    useUiStore: () => ui,
    useIdentityStore: () => identity,
    useInstall: () => ({ capture: vi.fn() }),
    useSettingsStore: () => ({ relays: [], load: vi.fn() }),
    useNuxtApp: () => ({ $i18n: {} }),
    useTheme: () => ({ apply: vi.fn() }),
    useRuntimeConfig: () => ({ public: { pushURL: '', pushKey: '' } }),
    useContactsStore: () => ({ load: vi.fn(), friends: [], blocks: [] }),
    useChatsStore: () => ({ load: vi.fn() }),
    useRouter: () => ({ replace: vi.fn(), beforeEach: vi.fn() }),
    useRoute: () => ({ path: '/onboarding' }),
    useNotifications: () => ({ navigateFromNotification: vi.fn() }),
    watch: (...args: Parameters<typeof watch>) => scope.run(() => Reflect.apply(watch, undefined, args)),
  }
  for (const [name, stub] of Object.entries(globals)) vi.stubGlobal(name, stub)
  const windowListeners = vi.spyOn(window, 'addEventListener')
  const documentListeners = vi.spyOn(document, 'addEventListener')
  const network = vi.spyOn(navigator, 'onLine', 'get')
  try {
    const { default: init } = await import('./plugins/init.client')
    await (init as unknown as () => Promise<void>)()
    expect(createMessenger).not.toHaveBeenCalled()

    network.mockReturnValue(false)
    window.dispatchEvent(new Event('offline'))
    expect(ui.online).toBe(false)

    identity.exists = true
    identity.ready = true
    await vi.waitFor(() => expect(createMessenger).toHaveBeenCalledTimes(1))
    const { value: messenger } = vi.mocked(createMessenger).mock.results[0]!
    expect(messenger.start).toHaveBeenCalledTimes(1)

    identity.ready = false
    expect(messenger.stop).toHaveBeenCalledTimes(1)
    identity.ready = true
    await vi.waitFor(() => expect(messenger.start).toHaveBeenCalledTimes(2))
    expect(acquireTabLock).toHaveBeenCalledTimes(1)

    network.mockReturnValue(true)
    window.dispatchEvent(new Event('online'))
    expect(ui.online).toBe(true)
    expect(messenger.reconnect).toHaveBeenCalledTimes(1)
  } finally {
    scope.stop()
    for (const [type, listener] of windowListeners.mock.calls) window.removeEventListener(type, listener)
    for (const [type, listener] of documentListeners.mock.calls) document.removeEventListener(type, listener)
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})
