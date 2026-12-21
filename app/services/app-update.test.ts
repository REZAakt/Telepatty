import { afterEach, expect, it, vi } from 'vitest'
import { activateUpdate, checkUpdateResult, rememberUpdate, requestWaitingUpdate } from './app-update'

afterEach(() => {
  sessionStorage.clear()
  vi.useRealTimers()
})

function mockRegistration() {
  return Object.assign(new EventTarget(), {
    waiting: null as ServiceWorker | null,
    installing: null as ServiceWorker | null,
    update: vi.fn().mockResolvedValue(undefined),
  })
}

it('uses an already downloaded update even if the origin is blocked', async () => {
  const registration = mockRegistration()
  registration.waiting = new EventTarget() as ServiceWorker
  const result = await requestWaitingUpdate(registration as unknown as ServiceWorkerRegistration)
  expect(result).toEqual({ worker: registration.waiting })
  expect(registration.update).not.toHaveBeenCalled()
})

it('waits for a download to finish on the first tap', async () => {
  const registration = mockRegistration()
  const worker = Object.assign(new EventTarget(), { state: 'installing' })
  const pending = requestWaitingUpdate(registration as unknown as ServiceWorkerRegistration)
  registration.installing = worker as ServiceWorker
  registration.dispatchEvent(new Event('updatefound'))
  await Promise.resolve()
  worker.state = 'installed'
  registration.waiting = worker as ServiceWorker
  registration.installing = null
  worker.dispatchEvent(new Event('statechange'))
  await expect(pending).resolves.toEqual({ worker })
})

it('distinguishes a delayed rollout from a network failure and retries', async () => {
  const registration = mockRegistration()
  const check = () => requestWaitingUpdate(registration as unknown as ServiceWorkerRegistration)
  registration.update.mockRejectedValueOnce(new TypeError('offline'))
  expect(await check()).toEqual({ issue: 'unreachable' })
  expect(await check()).toEqual({ issue: 'pending' })
  vi.useFakeTimers()
  registration.update.mockReturnValueOnce(new Promise(() => {}))
  const pending = check()
  await vi.advanceTimersByTimeAsync(10_000)
  expect(await pending).toEqual({ issue: 'unreachable' })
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
