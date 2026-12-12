import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Envelope, SignalPayload } from './protocol'
import { WebRtcTransport, webRtcConfiguration } from './webrtc-transport'

describe('WebRTC privacy policy', () => {
  it('uses direct candidates by default', () => {
    expect(webRtcConfiguration({ iceServers: [{ urls: 'stun:example.test' }] }).iceTransportPolicy).toBe('all')
  })

  it('can require TURN relay candidates', () => {
    const config = webRtcConfiguration({ iceServers: [{ urls: 'turn:turn.example.test', username: 'u', credential: 'p' }], iceTransportPolicy: 'relay' })
    expect(config.iceTransportPolicy).toBe('relay')
  })
})

describe('contact signaling', () => {
  const me = 'f'.repeat(64)
  const friend = 'a'.repeat(64)
  const incoming = (signal: SignalPayload, refs: Partial<Envelope> = {}): Envelope => ({
    id: 'from-friend', from: friend, to: me, type: 'signal', ts: Date.now(), lamport: 0, v: 1, signal, ...refs,
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('creates an offer from the larger public key and retries an unanswered attempt', async () => {
    vi.useFakeTimers()
    class FakeConnection {
      connectionState = 'new'
      localDescription: RTCSessionDescriptionInit | null = null
      createDataChannel = () => ({ label: 'tp', readyState: 'connecting' })
      createOffer = async () => ({ sdp: 'test-offer', type: 'offer' as const })
      setLocalDescription = async (offer: RTCSessionDescriptionInit) => { this.localDescription = offer }
      close = vi.fn()
    }
    vi.stubGlobal('RTCPeerConnection', FakeConnection)
    const signal = vi.fn(async (_env: Envelope) => ({ ok: true }))
    const transport = new WebRtcTransport(me, { iceServers: [], signal, onEnvelope: vi.fn() })
    try {
      await transport.initiate(friend)
      await transport.initiate(friend)
      expect(signal).toHaveBeenCalledTimes(1)
      expect(signal.mock.calls[0]?.[0].signal?.step).toBe('offer')
      await vi.advanceTimersByTimeAsync(18_000)
      await transport.initiate(friend)
      expect(signal).toHaveBeenCalledTimes(2)
      expect(signal.mock.calls[1]?.[0].signal?.session).not.toBe(signal.mock.calls[0]?.[0].signal?.session)
    } finally {
      transport.stop()
    }
  })

  it('confirms presence from a fresh matching reply even without WebRTC', async () => {
    vi.stubGlobal('RTCPeerConnection', undefined)
    const onPresence = vi.fn()
    const signal = vi.fn(async (_env: Envelope) => ({ ok: true }))
    const transport = new WebRtcTransport(me, { iceServers: [], signal, onEnvelope: vi.fn(), onPresence })
    transport.checkPeer(friend)
    const ping = signal.mock.calls[0]![0]
    expect(ping.signal?.step).toBe('ping')
    await transport.handleSignal(incoming({ step: 'pong' }, { refId: 'old-request' }))
    await transport.handleSignal(incoming({ step: 'pong' }, { refId: ping.id, ts: Date.now() - 70_000 }))
    expect(onPresence).not.toHaveBeenCalled()
    await transport.handleSignal(incoming({ step: 'pong' }, { refId: ping.id }))
    expect(onPresence).toHaveBeenCalledWith(friend, expect.any(Number))
    expect(transport.connected(friend)).toBe(false)
    transport.stop()
  })
})
