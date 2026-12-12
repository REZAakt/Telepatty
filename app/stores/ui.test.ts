import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { onBus } from '~~/core/bus'
import type { Envelope } from '~~/core/protocol'
import { useChatsStore } from './chats'
import { useSettingsStore } from './settings'
import { useUiStore } from './ui'

beforeEach(() => {
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const playIncoming = vi.hoisted(() => vi.fn())
vi.mock('../composables/useSounds', () => ({ useSounds: () => ({ playIncoming }) }))

it('only announces live messages from outside the active chat and respects preview privacy', async () => {
  setActivePinia(createPinia())
  const chats = useChatsStore()
  const ui = useUiStore()
  const settings = useSettingsStore()
  const notice = vi.fn()
  const off = onBus('notice', notice)
  const env = { from: 'a'.repeat(64), body: 'private' } as Envelope
  try {
    chats.openChat(env.from)
    await ui.onIncoming(env)
    chats.openChat('b'.repeat(64))
    await ui.onIncoming(env, false)
    settings.notifMessages = false
    await ui.onIncoming(env)
    expect(playIncoming).not.toHaveBeenCalled()
    expect(notice).not.toHaveBeenCalled()

    settings.notifMessages = true
    settings.notifHideContent = true
    await ui.onIncoming(env)
    expect(playIncoming).toHaveBeenCalledOnce()
    expect(notice).toHaveBeenCalledOnce()
    expect(notice).toHaveBeenCalledWith(expect.objectContaining({ to: `/chat/${env.from}`, body: expect.not.stringContaining('private') }))
  } finally {
    off()
  }
})

it.each(['hidden', 'blurred'])('notifies for the last open chat while %s', async mode => {
  setActivePinia(createPinia())
  const chats = useChatsStore()
  const ui = useUiStore()
  const env = { from: 'a'.repeat(64), body: 'hello' } as Envelope
  const showNotification = vi.fn()
  vi.stubGlobal('Notification', { permission: 'granted' })
  vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => ({ active: {}, showNotification }) } })
  chats.openChat(env.from)
  if (mode === 'hidden') vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  else vi.spyOn(document, 'hasFocus').mockReturnValue(false)
  expect(chats.readingChatId()).toBe('')
  await chats.markRead(env.from)
  await ui.onIncoming(env, false)
  expect(showNotification).not.toHaveBeenCalled()
  await ui.onIncoming(env)
  expect(showNotification).toHaveBeenCalledOnce()
  expect(showNotification).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
    body: 'hello', tag: 'telepatty-incoming', renotify: true, data: { to: '/chat/' + env.from },
  }))
})
