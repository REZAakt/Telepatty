import { afterEach, describe, expect, it, vi } from 'vitest'
import type { VerifiedEvent } from 'nostr-tools'
import { AbstractSimplePool, type SubscribeManyParams } from 'nostr-tools/abstract-pool'
import { FakeClock } from './clock'
import { generateIdentity, sealEnvelope } from './crypto'
import { PROTOCOL_VERSION } from './protocol'
import { isLiveReceive, NostrTransport, relaySocket } from './nostr-transport'

/**
 * Regression tests for "the app rings/toasts for messages that arrived hours
 * ago the moment it opens".
 *
 * A relay answers the mailbox subscription with EOSE once it has finished
 * sending everything it had stored for us. Everything BEFORE that answer is
 * catch-up traffic from the time the app was closed/offline, so it must not be
 * treated as live. The old code called every wrap live, which is what made the
 * whole backlog ring at cold start.
 */
const T0 = 1_000_000

describe('isLiveReceive', () => {
  it('is false while a relay is still replaying the stored mailbox', () => {
    // no EOSE yet, one second into a fresh connection window
    expect(isLiveReceive(T0 + 1_000, T0, 0)).toBe(false)
  })

  it('is false for the EOSE settle window (other relays are still replaying)', () => {
    expect(isLiveReceive(T0 + 1_000, T0, T0 + 1_000)).toBe(false)
    expect(isLiveReceive(T0 + 2_999, T0, T0)).toBe(false)
  })

  it('is true once the settle window after EOSE has passed', () => {
    expect(isLiveReceive(T0 + 3_000, T0, T0)).toBe(true)
    expect(isLiveReceive(T0 + 60_000, T0, T0 + 1_000)).toBe(true)
  })

  it('falls back to live after the EOSE timeout (a relay that never answers)', () => {
    // staying silent forever would be a worse bug than a late ring
    expect(isLiveReceive(T0 + 14_999, T0, 0)).toBe(false)
    expect(isLiveReceive(T0 + 15_000, T0, 0)).toBe(true)
  })

  it('is false when the transport never opened a connection window', () => {
    expect(isLiveReceive(T0, 0, 0)).toBe(false)
  })
})

describe('relay recovery', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  function transportWithRelays(relays: string[]) {
    vi.useFakeTimers()
    const sockets = new Map<string, boolean>()
    const subscriptions: { url: string; callbacks: SubscribeManyParams; close: ReturnType<typeof vi.fn> }[] = []
    vi.spyOn(AbstractSimplePool.prototype, 'listConnectionStatus').mockReturnValue(sockets)
    vi.spyOn(AbstractSimplePool.prototype, 'subscribeMany').mockImplementation(([url], _filter, callbacks) => {
      const close = vi.fn()
      subscriptions.push({ url: url!, callbacks, close })
      return { close }
    })
    const identity = generateIdentity()
    const transport = new NostrTransport({ relays, identity, clock: new FakeClock(), minAccepts: 1 })
    return { transport, identity, sockets, subscriptions }
  }

  it('redials and subscribes after the initial handshake fails without a focus or online event', () => {
    const url = 'wss://relay.example/'
    const { transport, sockets, subscriptions } = transportWithRelays([url])
    transport.connect()
    expect(transport.status()).toBe('connecting')
    subscriptions[0]!.callbacks.onclose?.([{ url, reason: 'handshake failed' }])

    vi.advanceTimersByTime(12_000)
    expect(transport.status()).toBe('disconnected')
    expect(subscriptions).toHaveLength(2)
    sockets.set(url, true)
    subscriptions[1]!.callbacks.oneose?.()
    expect(transport.status()).toBe('connected')
    transport.stop()

    subscriptions[1]!.callbacks.oneose?.()
    vi.advanceTimersByTime(30_000)
    expect(transport.status()).toBe('disconnected')
    expect(subscriptions).toHaveLength(2)
  })

  it('retries a missing relay while preserving the working subscription', () => {
    const up = 'wss://up.example/'
    const down = 'wss://down.example/'
    const { transport, sockets, subscriptions } = transportWithRelays([up, down])
    transport.connect()
    sockets.set(up, true)
    const [working, failed] = subscriptions
    working!.callbacks.oneose?.()
    failed!.callbacks.onclose?.([{ url: down, reason: 'handshake failed' }])

    vi.advanceTimersByTime(20_000)
    expect(subscriptions.map((sub) => sub.url)).toEqual([up, down, down])
    expect(working!.close).not.toHaveBeenCalled()
    expect(transport.status()).toBe('connected')
    transport.stop()
  })

  it('treats a recovered relay’s mailbox as history while another relay is live', async () => {
    const up = 'wss://up.example/'
    const down = 'wss://down.example/'
    const { transport, identity, sockets, subscriptions } = transportWithRelays([up, down])
    const sender = generateIdentity()
    const wrap = sealEnvelope({
      id: '0190aaaa-bbbb-7ccc-8ddd-eeeeffff0001',
      v: PROTOCOL_VERSION,
      type: 'chat',
      from: sender.pk,
      to: identity.pk,
      ts: Date.now(),
      lamport: 1,
      body: 'Stored message',
    }, sender, identity.pk)
    const onReceive = vi.fn()
    transport.onReceive(onReceive)
    transport.connect()
    sockets.set(up, true)
    subscriptions[0]!.callbacks.oneose?.()
    subscriptions[1]!.callbacks.onclose?.([{ url: down, reason: 'handshake failed' }])
    vi.advanceTimersByTime(20_000)

    subscriptions[2]!.callbacks.onevent?.(wrap as VerifiedEvent)
    await vi.advanceTimersByTimeAsync(0)
    expect(onReceive).toHaveBeenCalledWith(expect.objectContaining({ body: 'Stored message' }), { live: false })
    transport.stop()
  })
})

it('drops only stale subscription closes queued during socket shutdown', async () => {
  const send = vi.fn()
  class Socket {
    static CLOSING = 2
    readyState = 1
    send(data: string) { send(data) }
  }
  const RelaySocket = relaySocket(Socket as unknown as typeof WebSocket)
  const socket = new RelaySocket('wss://relay.example') as unknown as Socket
  const close = '["CLOSE","sub"]'
  socket.send(close)
  const pending = Promise.resolve().then(() => socket.send(close))
  socket.readyState = 2
  await pending
  socket.readyState = 3
  socket.send(close)
  socket.send('["EVENT",{}]')
  expect(send.mock.calls).toEqual([[close], ['["EVENT",{}]']])
})
