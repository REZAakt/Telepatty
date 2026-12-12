import { afterEach, expect, it, vi } from 'vitest'
import { useNotifications } from './useNotifications'

afterEach(() => vi.unstubAllGlobals())

it('only closes notifications that belong to the chat being read', async () => {
  const matching = { data: { to: '/chat/a' }, close: vi.fn() }
  const other = { data: { to: '/chat/b' }, close: vi.fn() }
  const getNotifications = vi.fn(async () => [matching, other])
  vi.stubGlobal('Notification', { permission: 'granted' })
  vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => ({ getNotifications }) } })
  await useNotifications().dismissChat('a')
  expect(getNotifications).toHaveBeenCalledWith({ tag: 'telepatty-incoming' })
  expect(matching.close).toHaveBeenCalledOnce()
  expect(other.close).not.toHaveBeenCalled()
})

it('tries the desktop fallback when the worker fails and reports failure if both fail', async () => {
  const showNotification = vi.fn().mockRejectedValue(new Error('worker stopped'))
  vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => ({ active: {}, showNotification }) } })
  const opts = { title: 'Telepatty', body: 'test', to: '/settings/permissions' }
  const pageNotification = vi.fn()
  vi.stubGlobal('Notification', Object.assign(pageNotification, { permission: 'granted' }))
  const notifications = useNotifications()
  expect(await notifications.show(opts)).toBe(true)
  expect(pageNotification).toHaveBeenCalledWith(opts.title, expect.objectContaining({ tag: 'telepatty-test' }))
  pageNotification.mockImplementation(() => { throw new Error('page notifications unsupported') })
  expect(await notifications.show(opts)).toBe(false)
})
