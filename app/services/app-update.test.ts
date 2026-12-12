import { afterEach, expect, it, vi } from 'vitest'
import { activateUpdate, checkUpdateResult, rememberUpdate } from './app-update'

afterEach(() => {
  sessionStorage.clear()
  vi.useRealTimers()
})

it('only confirms a different build once after a requested update', () => {
  expect(checkUpdateResult('first')).toBe('idle')
  rememberUpdate('first')
  expect(checkUpdateResult('first')).toBe('failed')
  rememberUpdate('first')
  expect(checkUpdateResult('second')).toBe('success')
  expect(checkUpdateResult('second')).toBe('idle')
})

it('ignores stale confirmations', () => {
  vi.useFakeTimers()
  rememberUpdate('first')
  vi.advanceTimersByTime(121_000)
  expect(checkUpdateResult('second')).toBe('idle')
})

it('waits for activation even after the worker accepts SKIP_WAITING', async () => {
  const worker = Object.assign(new EventTarget(), { state: 'installed', postMessage: vi.fn() })
  const finished = vi.fn()
  const pending = activateUpdate(worker as unknown as ServiceWorker).then(finished)
  expect(worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
  worker.state = 'activating'
  worker.dispatchEvent(new Event('statechange'))
  await Promise.resolve()
  expect(finished).not.toHaveBeenCalled()
  worker.state = 'activated'
  worker.dispatchEvent(new Event('statechange'))
  await pending
  expect(finished).toHaveBeenCalledOnce()
})

it('rejects stalled activations so the button can be retried', async () => {
  vi.useFakeTimers()
  const worker = Object.assign(new EventTarget(), { state: 'installed', postMessage: vi.fn() })
  const pending = activateUpdate(worker as unknown as ServiceWorker)
  vi.advanceTimersByTime(30_000)
  await expect(pending).rejects.toThrow('activation failed')
})
