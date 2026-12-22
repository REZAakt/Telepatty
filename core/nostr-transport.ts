import { verifyEvent as verifyRelayEvent } from 'nostr-tools'
import { AbstractSimplePool, type SubCloser } from 'nostr-tools/abstract-pool'
import type { Event as NostrEvent, Filter } from 'nostr-tools'
import { sealEnvelope, openWrap, verifyEvent } from './crypto'
import type { Identity } from './crypto'
import type { Envelope } from './protocol'
import { MAX_ENVELOPE_BYTES, parseEnvelope } from './protocol'
import type { Clock } from './clock'
import type { ReceiveHandler, ReceiveMeta, SendResult, TransportId, TransportStatus } from './router'
import { normalizeURL } from 'nostr-tools/utils'
import { RELEASE_KIND, RELEASE_TAG, validPublisher } from './release.mjs'

// nostr-tools queues subscription CLOSE in a promise, then closes the socket
// synchronously during idle cleanup. Only that redundant frame can be skipped.
export function relaySocket(Base: typeof WebSocket): typeof WebSocket {
  return class extends Base {
    override send(data: Parameters<WebSocket['send']>[0]) {
      if (this.readyState >= Base.CLOSING && typeof data === 'string' && data.startsWith('["CLOSE",')) return
      super.send(data)
    }
  }
}

function createRelayPool() {
  return new AbstractSimplePool({
    verifyEvent: verifyRelayEvent,
    maxWaitForConnection: 3000,
    websocketImplementation: typeof WebSocket === 'undefined' ? undefined : relaySocket(WebSocket),
  })
}

/** Time to show "connecting" and minimum gap between automatic redials. */
const CONNECT_WINDOW_MS = 12_000
/** Re-read the relay picture this often while nothing is up (self-correcting). */
const OFFLINE_POLL_MS = 3_000
/** …and this often once a relay is up (only has to notice a dropped socket). */
const ONLINE_POLL_MS = 20_000
/**
 * Grace period after a relay finishes replaying its mailbox.
 */
const LIVE_AFTER_EOSE_MS = 3_000
/**
 * …and the backstop for a relay that never answers EOSE at all: after this long
 * without one we assume the stream is live. Staying silent forever would be a
 * worse bug than a late ring.
 */
const EOSE_TIMEOUT_MS = 15_000

/**
 * Was the wrap that just arrived part of the LIVE stream — or is a relay
 * replaying the mailbox we missed while the app was closed/offline?
 *
 * A relay answers the subscription with EOSE once it has sent everything it had
 * stored for us. Everything BEFORE that answer was published while nobody was
 * listening here; treating it as live is what made the old build ring (and toast)
 * for messages that had arrived hours earlier, the moment the app opened.
 *
 * `windowStart` is the moment the relay subscription began.
 */
export function isLiveReceive(now: number, windowStart: number, eoseAt: number): boolean {
  if (eoseAt > 0) return now - eoseAt >= LIVE_AFTER_EOSE_MS
  if (windowStart > 0) return now - windowStart >= EOSE_TIMEOUT_MS
  return false
}



export interface NostrTransportOptions {
  relays: string[]
  identity: Identity
  clock: Clock
  /** minimum relays that must accept a publish (capped to relays.length) */
  minAccepts: number
  /** unix seconds to start fetching the mailbox from (default: now - 2 days) */
  since?: number
  /** checked before decrypting a gift wrap */
  isWrapProcessed?: (id: string) => boolean | Promise<boolean>
  /** called after a wrap was opened/ignored so it is never decrypted again */
  markWrapProcessed?: (id: string, createdAt: number, outcome: 'message' | 'ignored') => void | Promise<void>
  onStatus?: (status: TransportStatus, health: Map<string, boolean>) => void
  onUnsupportedVersion?: (from: string) => void
}

/**
 * Nostr transport: NIP-59 gift-wrapped kind-14 rumors published to relays as a
 * public encrypted mailbox. Nothing user-specific is ever cached by the service
 * worker; this is plain WebSocket traffic.
 */
export class NostrTransport {
  readonly id: TransportId = 'nostr'
  private pool = createRelayPool()

  private listening = false
  private subs = new Map<string, SubCloser>()
  private receiving = new Set<string>()
  private cbs = new Set<ReceiveHandler>()
  private health = new Map<string, boolean>()
  private current: TransportStatus = 'disconnected'
  private opts: NostrTransportOptions
  /** when the current connection window began — or when a live relay dropped */
  private windowStart = 0
  private poll: ReturnType<typeof setTimeout> | null = null
  private lastDialAt = 0

  constructor(opts: NostrTransportOptions) {
    this.opts = opts
  }

  connect(): void {
    if (this.listening) return
    this.listening = true
    this.windowStart = Date.now()
    this.dialMissingRelays()
    this.recomputeHealth()
  }

  private dialMissingRelays(): void {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    const missing = new Set(this.opts.relays.map(relayKey).filter((relay) => !this.subs.has(relay)))
    if (!missing.size) return
    this.lastDialAt = Date.now()
    const since = this.opts.since ?? Math.floor(this.opts.clock.now() / 1000) - 2 * 86_400
    // A failed handshake ends the pool subscription. Retry each missing relay
    // independently so that working subscriptions stay open.
    for (const relay of missing) {
      try {
        const subscribedAt = Date.now()
        let eoseAt = 0
        const filter: Filter = { kinds: [1059], '#p': [this.opts.identity.pk], since }
        const sub = this.pool.subscribeMany([relay], filter, {
          maxWait: 9_000,
          onevent: (event) => {
            if (this.subs.get(relay) !== sub) return
            const live = isLiveReceive(Date.now(), subscribedAt, eoseAt)
            void this.receive(event, { live })
          },
          oneose: () => {
            if (this.subs.get(relay) !== sub || !this.pool.listConnectionStatus().get(relay)) return
            eoseAt = Date.now()
            this.recomputeHealth()
          },
          onclose: () => {
            if (this.subs.get(relay) !== sub) return
            this.subs.delete(relay)
            this.recomputeHealth()
          },
        })
        this.subs.set(relay, sub)
      } catch {
        // A bad relay URL must leave other relays usable.
      }
    }
  }

  private recomputeHealth(): void {
    if (!this.listening) return
    const sockets = this.pool.listConnectionStatus()
    this.health = new Map(this.opts.relays.map((url) => {
      const relay = relayKey(url)
      return [url, this.subs.has(relay) && sockets.get(relay) === true]
    }))
    if ([...this.health.values()].some(Boolean)) {
      this.setStatus('connected')
    } else {
      if (this.current === 'connected') {
        this.windowStart = Date.now()
      }
      const expired = Date.now() - this.windowStart >= CONNECT_WINDOW_MS
      this.setStatus(!this.opts.relays.length || expired ? 'disconnected' : 'connecting')
    }
    this.armPoll()
  }

  private armPoll(): void {
    if (this.poll) clearTimeout(this.poll)
    this.poll = null
    if (!this.opts.relays.length) return
    this.poll = setTimeout(() => {
      this.poll = null
      if (Date.now() - this.lastDialAt >= CONNECT_WINDOW_MS) this.dialMissingRelays()
      this.recomputeHealth()
    }, this.current === 'connected' ? ONLINE_POLL_MS : OFFLINE_POLL_MS)
  }

  private setStatus(s: TransportStatus): void {
    if (this.current === s) return
    this.current = s
    this.opts.onStatus?.(s, this.health)
  }

  private async receive(wrap: NostrEvent, meta: ReceiveMeta): Promise<void> {
    if (this.receiving.has(wrap.id)) return
    this.receiving.add(wrap.id)
    try {
      await this.handleWrap(wrap, meta)
    } catch (error) {
      console.error('[telepatty] relay event processing failed', error)
    } finally {
      this.receiving.delete(wrap.id)
    }
  }

  private async handleWrap(wrap: NostrEvent, meta: ReceiveMeta): Promise<void> {
    // A relay is untrusted. Reject cheaply before NIP-59/NIP-44 work.
    if (!isSafeGiftWrap(wrap)) return
    if (await this.opts.isWrapProcessed?.(wrap.id) || !this.listening) return
    const opened = openWrap(wrap, this.opts.identity.sk)
    if (!opened) {
      await this.opts.markWrapProcessed?.(wrap.id, wrap.created_at, 'ignored')
      return
    }
    if (new TextEncoder().encode(opened.content).byteLength > MAX_ENVELOPE_BYTES) {
      await this.opts.markWrapProcessed?.(wrap.id, wrap.created_at, 'ignored')
      return
    }
    const parsed = parseEnvelope(opened.content)
    if (!parsed.ok) {
      if (parsed.reason === 'unsupported-version') {
        this.opts.onUnsupportedVersion?.(opened.rumor.pubkey)
      }
      await this.opts.markWrapProcessed?.(wrap.id, wrap.created_at, 'ignored')
      return
    }
    // the seal signature verified; the rumor pubkey is the authenticated sender
    if (parsed.env.from !== opened.rumor.pubkey) {
      await this.opts.markWrapProcessed?.(wrap.id, wrap.created_at, 'ignored')
      return
    }
    await this.opts.markWrapProcessed?.(wrap.id, wrap.created_at, 'message')
    if (!this.listening) return
    for (const cb of this.cbs) cb(parsed.env, meta)
  }

  async send(env: Envelope): Promise<SendResult> {
    return this.publish(sealEnvelope(env, this.opts.identity, env.to, env.expireAt), this.opts.relays, this.opts.minAccepts)
  }

  /**
   * Publish to the configured relays AND to relays the RECIPIENT advertised (the
   * invite's `r=` list, or a friend request's `relays`). One accept is enough
   * here: the point is that the PEER's own relay carries the event, not that a
   * quorum of OUR relays does — without this, a request only arrived when both
   * devices happened to share a relay, which is exactly why the bare friend code
   * (no relay list in the link) looked broken while the invite link worked.
   */
  async sendTo(env: Envelope, extraRelays: string[]): Promise<SendResult> {
    const targets = [...new Set([...this.opts.relays, ...extraRelays.map(relayKey)])]
    return this.publish(sealEnvelope(env, this.opts.identity, env.to, env.expireAt), targets, 1)
  }

  /** Publish one sealed wrap to `relays`, requiring `min` accepts (never < 1). */
  private async publish(wrap: NostrEvent, relays: string[], min: number): Promise<SendResult> {
    if (!relays.length) return { ok: false, error: 'no-relays' }
    try {
      const publishes = this.pool.publish(relays, wrap)
      const quorum = Math.max(1, Math.min(min, relays.length))
      if (quorum === 1) {
        await Promise.any(publishes)
        return { ok: true }
      }
      const results = await Promise.allSettled(publishes)
      const ok = results.filter((r) => r.status === 'fulfilled').length
      return ok >= quorum ? { ok: true } : { ok: false, error: 'min-relays' }
    } catch {
      return { ok: false, error: 'relay-down' }
    }
  }

  /**
   * Re-point the transport at a NEW relay set at runtime (Settings → Relays).
   *
   * The transport snapshots `relays` at construction, so editing the list used to
   * leave the app subscribing and publishing on the OLD relays — a changed list
   * could never come back online and messages stayed unsent. Closing the old
   * sockets and re-subscribing opens a FRESH window with the new set.
   */
  configure(next: Partial<Pick<NostrTransportOptions, 'relays' | 'minAccepts'>>): void {
    const prev = this.opts.relays
    const changed =
      !!next.relays && (next.relays.length !== prev.length || next.relays.some((r, i) => r !== prev[i]))
    const wasListening = this.listening
    if (changed) this.stop()
    this.opts = { ...this.opts, ...next }
    if (changed && wasListening) this.connect()
  }

  onReceive(cb: ReceiveHandler): () => void {
    this.cbs.add(cb)
    return () => this.cbs.delete(cb)
  }

  status(): TransportStatus {
    return this.current
  }

  relayHealth(): Map<string, boolean> {
    return new Map(this.health)
  }

  checkReleases(publisher: string, onRelease: (event: NostrEvent) => void): SubCloser | undefined {
    if (!this.listening || !validPublisher(publisher)) return
    const connected = this.opts.relays.filter(url => this.health.get(url))
    if (!connected.length) return
    return this.pool.subscribeManyEose(connected, {
      authors: [publisher], kinds: [RELEASE_KIND], '#d': [RELEASE_TAG], limit: 1,
    }, { maxWait: 8_000, onevent: onRelease })
  }

  /** Re-evaluate relay connections (on focus/online). */
  reconnect(): void {
    if (!this.listening) {
      this.connect()
      return
    }
    if (this.current === 'disconnected') this.windowStart = Date.now()
    this.dialMissingRelays()
    this.recomputeHealth()
  }

  stop(): void {
    this.listening = false
    this.subs.clear()
    if (this.poll) clearTimeout(this.poll)
    this.poll = null
    this.pool.destroy()
    this.pool = createRelayPool()
    this.health = new Map()
    this.setStatus('disconnected')
  }
}

function relayKey(url: string): string {
  try {
    return normalizeURL(url)
  } catch {
    return url
  }
}

const MAX_WRAP_CONTENT_CHARS = 160 * 1024

/** Structural and signature checks for relay-supplied outer events. */
export function isSafeGiftWrap(wrap: unknown): wrap is NostrEvent {
  if (!wrap || typeof wrap !== 'object') return false
  const event = wrap as Partial<NostrEvent>
  if (event.kind !== 1059 || typeof event.id !== 'string' || !/^[0-9a-f]{64}$/.test(event.id)) return false
  if (typeof event.pubkey !== 'string' || !/^[0-9a-f]{64}$/.test(event.pubkey)) return false
  if (typeof event.sig !== 'string' || !/^[0-9a-f]{128}$/.test(event.sig)) return false
  if (typeof event.created_at !== 'number' || !Number.isSafeInteger(event.created_at)) return false
  if (typeof event.content !== 'string' || event.content.length > MAX_WRAP_CONTENT_CHARS) return false
  if (!Array.isArray(event.tags) || event.tags.length > 32) return false
  try {
    // nostr-tools memoizes verification on the event object. Build a clean
    // record so a relay cannot reuse a previously verified mutable object.
    return verifyEvent({
      id: event.id,
      pubkey: event.pubkey,
      created_at: event.created_at,
      kind: event.kind,
      tags: event.tags as string[][],
      content: event.content,
      sig: event.sig,
    })
  } catch {
    return false
  }
}
