import { decodeChunkFrame } from './file-transfer'
import { newId } from './ids'
import { MAX_ENVELOPE_BYTES, parseEnvelope, PROTOCOL_VERSION, type Envelope, type SignalPayload } from './protocol'
import type { ReceiveHandler, SendResult, TransportId, TransportStatus } from './router'

export interface IceServerConfig {
  urls: string | string[]
  username?: string
  credential?: string
}

export interface WebRtcTransportOptions {
  iceServers: IceServerConfig[]
  iceTransportPolicy?: RTCIceTransportPolicy
  signal: (env: Envelope) => Promise<SendResult>
  onEnvelope: (env: Envelope) => void
  onRaw?: (peerPk: string, raw: string) => void
  onPeerChannel?: (peerPk: string, open: boolean) => void
  onBufferLow?: (peerPk: string) => void
  onStatus?: (status: TransportStatus, peers: string[]) => void
  onPresence?: (peerPk: string, onlineUntil: number) => void
}

interface Peer {
  pc: RTCPeerConnection
  dc: RTCDataChannel | null
  open: boolean
  initiator: boolean
  session?: string
  timeout: ReturnType<typeof setTimeout>
}

interface QueuedCandidate {
  session?: string
  candidate: RTCIceCandidateInit
}

const CHANNEL_LABEL = 'tp'
const ATTEMPT_TIMEOUT_MS = 18_000
const DISCONNECT_GRACE_MS = 6_000
const SIGNAL_MAX_AGE_MS = 60_000
const PROBE_INTERVAL_MS = 15_000
const PRESENCE_MS = 40_000

export function isFreshPeerSignal(env: Envelope, now = Date.now()): boolean {
  return Math.abs(now - env.ts) < SIGNAL_MAX_AGE_MS
}

export function webRtcConfiguration(opts: Pick<WebRtcTransportOptions, 'iceServers' | 'iceTransportPolicy'>): RTCConfiguration {
  return { iceServers: opts.iceServers, iceTransportPolicy: opts.iceTransportPolicy ?? 'all' }
}

/** Encrypted relay signaling sets up a WebRTC data channel between contacts. */
export class WebRtcTransport {
  readonly id: TransportId = 'webrtc'
  private peers = new Map<string, Peer>()
  private candidates = new Map<string, QueuedCandidate[]>()
  private incoming = new Map<string, Promise<void>>()
  private probes = new Map<string, { id: string; sentAt: number }>()
  private stopped = false

  constructor(private myPk: string, private opts: WebRtcTransportOptions) {}

  checkPeer(peerPk: string): void {
    if (this.stopped || this.connected(peerPk)) return
    const now = Date.now()
    const previous = this.probes.get(peerPk)
    if (!previous || now - previous.sentAt >= PROBE_INTERVAL_MS) {
      const probe = { id: newId(), sentAt: now }
      this.probes.set(peerPk, probe)
      void this.signal(peerPk, { step: 'ping' }, { id: probe.id })
    }
    void this.initiate(peerPk)
  }

  // Carry early candidates inside the SDP so losing an individual relay
  // event cannot strand the connection. Continue trickling slow STUN/TURN results.
  private async gatherCandidates(peerPk: string, peer: Peer): Promise<void> {
    const { pc, session } = peer
    if (pc.iceGatheringState === 'new' || pc.iceGatheringState === 'gathering') {
      await new Promise<void>((resolve) => {
        const finish = () => {
          clearTimeout(timer)
          pc.removeEventListener('icegatheringstatechange', changed)
          resolve()
        }
        const changed = () => {
          if (pc.iceGatheringState === 'complete') finish()
        }
        const timer = setTimeout(finish, 850)
        pc.addEventListener('icegatheringstatechange', changed)
      })
    }
    pc.onicecandidate = (e) => {
      if (e.candidate && this.peers.get(peerPk) === peer) {
        void this.signal(peerPk, { step: 'ice', candidate: e.candidate.toJSON(), session })
      }
    }
  }

  /** Either side can make the first offer, even when only one opens the chat. */
  async initiate(peerPk: string): Promise<void> {
    if (this.stopped || this.peers.has(peerPk) || typeof RTCPeerConnection === 'undefined') return
    let peer: Peer | undefined
    try {
      peer = this.createPeer(peerPk, true, newId())
      this.wireChannel(peerPk, peer, peer.pc.createDataChannel(CHANNEL_LABEL, { ordered: true }))
      await peer.pc.setLocalDescription(await peer.pc.createOffer())
      await this.gatherCandidates(peerPk, peer)
      if (this.peers.get(peerPk) !== peer) return
      const result = await this.signal(peerPk, { step: 'offer', sdp: peer.pc.localDescription?.sdp, session: peer.session })
      if (!result.ok && this.peers.get(peerPk) === peer && !peer.open) this.dropPeer(peerPk)
    } catch {
      if (peer && this.peers.get(peerPk) === peer) this.dropPeer(peerPk)
    }
  }

  private createPeer(peerPk: string, initiator: boolean, session?: string): Peer {
    const pc = new RTCPeerConnection(webRtcConfiguration(this.opts))
    const peer: Peer = {
      pc, dc: null, open: false, initiator, session,
      timeout: setTimeout(() => {
        if (this.peers.get(peerPk) === peer && !peer.open) this.dropPeer(peerPk)
      }, ATTEMPT_TIMEOUT_MS),
    }
    this.peers.set(peerPk, peer)
    pc.onconnectionstatechange = () => {
      if (this.peers.get(peerPk) !== peer) return
      const state = pc.connectionState
      if (state === 'failed' || state === 'closed') {
        this.dropPeer(peerPk)
        return
      }
      this.updateChannel(peerPk, peer)
      if (state === 'disconnected') {
        setTimeout(() => {
          if (this.peers.get(peerPk) === peer && pc.connectionState === 'disconnected') this.dropPeer(peerPk)
        }, DISCONNECT_GRACE_MS)
      }
    }
    if (!initiator) pc.ondatachannel = (e) => this.wireChannel(peerPk, peer, e.channel)
    this.emitStatus()
    return peer
  }

  private wireChannel(peerPk: string, peer: Peer, dc: RTCDataChannel): void {
    if (this.peers.get(peerPk) !== peer || dc.label !== CHANNEL_LABEL || peer.dc) {
      dc.close()
      return
    }
    peer.dc = dc
    dc.bufferedAmountLowThreshold = 128 * 1024
    dc.onopen = () => this.updateChannel(peerPk, peer)
    dc.onclose = () => {
      if (this.peers.get(peerPk) === peer) this.dropPeer(peerPk)
    }
    dc.onbufferedamountlow = () => {
      if (this.peers.get(peerPk) === peer && peer.open) this.opts.onBufferLow?.(peerPk)
    }
    dc.onmessage = ({ data }) => {
      if (this.peers.get(peerPk) !== peer || typeof data !== 'string' || data.length > MAX_ENVELOPE_BYTES) return
      if (data.includes('"tpFile"') && decodeChunkFrame(data)) {
        this.opts.onRaw?.(peerPk, data)
        return
      }
      const parsed = parseEnvelope(data)
      if (parsed.ok && parsed.env.from === peerPk && parsed.env.to === this.myPk) this.opts.onEnvelope(parsed.env)
    }
    this.updateChannel(peerPk, peer)
  }

  private updateChannel(peerPk: string, peer: Peer): void {
    if (this.peers.get(peerPk) !== peer) return
    const open = peer.dc?.readyState === 'open' && peer.pc.connectionState === 'connected'
    if (open === peer.open) return
    peer.open = open
    if (open) clearTimeout(peer.timeout)
    this.emitStatus()
    this.opts.onPeerChannel?.(peerPk, open)
  }

  private dropPeer(peerPk: string): void {
    const peer = this.peers.get(peerPk)
    if (!peer) return
    this.peers.delete(peerPk)
    clearTimeout(peer.timeout)
    peer.pc.close()
    if (peer.open) this.opts.onPeerChannel?.(peerPk, false)
    this.emitStatus()
  }

  private async signal(peerPk: string, payload: SignalPayload, refs: { id?: string; refId?: string } = {}): Promise<SendResult> {
    if (this.stopped) return { ok: false }
    const now = Date.now()
    try {
      return await this.opts.signal({
        id: refs.id ?? newId(),
        refId: refs.refId,
        v: PROTOCOL_VERSION,
        type: 'signal',
        from: this.myPk,
        to: peerPk,
        ts: now,
        expireAt: now + SIGNAL_MAX_AGE_MS,
        lamport: 0,
        signal: payload,
      })
    } catch {
      return { ok: false }
    }
  }

  /** Process SDP and trickled ICE serially per contact. */
  async handleSignal(env: Envelope): Promise<void> {
    const sig = env.signal
    if (this.stopped || !sig || !isFreshPeerSignal(env)) return
    const pk = env.from
    if (sig.step === 'ping') {
      void this.signal(pk, { step: 'pong' }, { refId: env.id })
      return
    }
    if (sig.step === 'pong') {
      const probe = this.probes.get(pk)
      if (probe && env.refId === probe.id && Date.now() - probe.sentAt <= PROBE_INTERVAL_MS) {
        this.opts.onPresence?.(pk, Date.now() + PRESENCE_MS)
      }
      return
    }
    const job = (this.incoming.get(pk) ?? Promise.resolve())
      .then(() => this.applySignal(pk, sig))
      .catch(() => {
        // A stale SDP answer or ICE candidate must not interrupt later signals.
      })
    this.incoming.set(pk, job)
    await job
    if (this.incoming.get(pk) === job) this.incoming.delete(pk)
  }

  private async applySignal(pk: string, sig: SignalPayload): Promise<void> {
    if (this.stopped || typeof RTCPeerConnection === 'undefined') return
    let peer = this.peers.get(pk)
    if (sig.step === 'offer') {
      // In simultaneous offers the smaller key keeps its offer. The other
      // endpoint answers on a fresh connection, including on browsers that
      // cannot reliably roll back a pending local offer.
      if (peer?.open || (peer?.initiator && this.myPk < pk)) return
      if (peer && !peer.initiator && sig.session && peer.session === sig.session) return
      this.dropPeer(pk)
      peer = this.createPeer(pk, false, sig.session)
      await peer.pc.setRemoteDescription({ type: 'offer', sdp: sig.sdp })
      await this.flushCandidates(pk, peer)
      await peer.pc.setLocalDescription(await peer.pc.createAnswer())
      await this.gatherCandidates(pk, peer)
      if (this.peers.get(pk) === peer) {
        void this.signal(pk, { step: 'answer', sdp: peer.pc.localDescription?.sdp, session: peer.session })
      }
      return
    }

    const matchedPeer = peer && (!sig.session || peer.session === sig.session) ? peer : undefined
    if (sig.step === 'ice' && sig.candidate) {
      const candidate = sig.candidate as RTCIceCandidateInit
      if (matchedPeer?.pc.remoteDescription) {
        await matchedPeer.pc.addIceCandidate(candidate).catch(() => {})
      } else {
        const queued = this.candidates.get(pk) ?? []
        this.candidates.set(pk, [...queued.slice(-31), { session: sig.session, candidate }])
      }
    } else if (matchedPeer && sig.step === 'answer' && matchedPeer.pc.signalingState === 'have-local-offer') {
      await matchedPeer.pc.setRemoteDescription({ type: 'answer', sdp: sig.sdp })
      await this.flushCandidates(pk, matchedPeer)
    } else if (matchedPeer && sig.step === 'bye') {
      this.dropPeer(pk)
    }
  }

  private async flushCandidates(pk: string, peer: Peer): Promise<void> {
    const queued = this.candidates.get(pk) ?? []
    this.candidates.delete(pk)
    for (const { session, candidate } of queued) {
      if (!session || session === peer.session) await peer.pc.addIceCandidate(candidate).catch(() => {})
    }
  }

  async send(env: Envelope): Promise<SendResult> {
    return this.sendRaw(env.to, JSON.stringify(env)) ? { ok: true } : { ok: false, error: 'no-channel' }
  }

  sendRaw(peerPk: string, raw: string): boolean {
    const peer = this.peers.get(peerPk)
    if (!peer?.open || peer.dc?.readyState !== 'open') return false
    try {
      peer.dc.send(raw)
      return true
    } catch {
      return false
    }
  }

  bufferedAmount(peerPk: string): number {
    return this.peers.get(peerPk)?.dc?.bufferedAmount ?? Infinity
  }

  connected(peerPk: string): boolean {
    const peer = this.peers.get(peerPk)
    return peer?.open === true && peer.dc?.readyState === 'open'
  }

  // Direct envelopes already use the peer-bound callback in wireChannel().
  onReceive(_cb: ReceiveHandler): () => void {
    return () => {}
  }

  status(): TransportStatus {
    if ([...this.peers.values()].some((p) => p.open)) return 'connected'
    return this.peers.size ? 'connecting' : 'disconnected'
  }

  private emitStatus(): void {
    const openPeers = [...this.peers].filter(([, p]) => p.open).map(([pk]) => pk)
    this.opts.onStatus?.(this.status(), openPeers)
  }

  configure(next: Partial<Pick<WebRtcTransportOptions, 'iceServers' | 'iceTransportPolicy'>>): void {
    const previous = webRtcConfiguration(this.opts)
    this.opts = { ...this.opts, ...next }
    if (JSON.stringify(previous) === JSON.stringify(webRtcConfiguration(this.opts))) return
    this.candidates.clear()
    for (const pk of this.peers.keys()) this.dropPeer(pk)
  }

  stop(): void {
    this.stopped = true
    for (const pk of this.peers.keys()) this.dropPeer(pk)
    this.probes.clear()
    this.candidates.clear()
    this.incoming.clear()
  }
}

