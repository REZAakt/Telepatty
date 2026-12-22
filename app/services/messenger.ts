import { notifyPush, seenPush } from './push'
import type { Envelope } from '~~/core/protocol'
import { PROTOCOL_VERSION } from '~~/core/protocol'

import {
  MessageRouter,
  nextLamport,
  observeLamport,
  receiptEnvelope,
  type LamportState,
  type ReceiveMeta,
} from '~~/core/router'
import { NostrTransport } from '~~/core/nostr-transport'
import { isFreshPeerSignal, WebRtcTransport } from '~~/core/webrtc-transport'
import { Outbox, toEnvelope } from '~~/core/outbox'
import { IncomingTrafficLimiter, validateIncoming } from '~~/core/receive'
import { RequestRateLimiter } from '~~/core/invites'
import { SystemClock, type Clock } from '~~/core/clock'
import { purgeExpired } from '~~/core/purge'
import { getDb } from '~~/core/db'
import {
  messageFromEnvelope,
  putMessage,
  putMessageState,
  markChatRead,
  isEventProcessed,
  markEventsProcessed,
  newestSyncCheckpoint,
  pruneProcessedEvents,
  saveSyncState,
  SYNC_SAFETY_WINDOW_MS,
  type WriteOpts,
} from '~~/core/chat-store'
import { useIdentityStore } from '../stores/identity'
import { useContactsStore } from '../stores/contacts'
import { useChatsStore } from '../stores/chats'
import { useSettingsStore } from '../stores/settings'
import { FileTransferManager } from './file-transfer-manager'
import { assertSendableSize, makeThumbnail, resizeImageBlob, sha256Hex } from '~~/core/files'
import type { FileMeta, ReplyRef } from '~~/core/protocol'


let instance: Messenger | null = null

/**
 * Minimum gap between automatic re-sends of pending friend requests. The receive
 * side rate-limits friend requests to 5 per sender per hour (core/invites.ts),
 * and reconnects fire on every focus/visibility change — so the resend has to be
 * paced well below that budget to stay effective.
 */
const REQUEST_RESEND_INTERVAL_MS = 15 * 60_000

export function getMessenger(): Messenger | null {
  return instance
}

/** Global singleton orchestrating transports, outbox, receive pipeline, receipts. */
export class Messenger {
  router = new MessageRouter((env) => {
    // signaling always via nostr; live chat via webrtc when the peer channel is open
    if (env.type !== 'signal' && this.webrtc?.connected(env.to)) return this.webrtc
    return this.nostr ?? undefined
  })

  nostr: NostrTransport | null = null
  webrtc: WebRtcTransport | null = null
  outbox: Outbox | null = null
  files: FileTransferManager | null = null
  clock: Clock = new SystemClock()
  lamport: LamportState = { last: 0 }
  rateLimiter = new RequestRateLimiter()
  trafficLimiter = new IncomingTrafficLimiter()
  /** last time pending friend requests were re-published (throttle, see below) */
  private lastRequestResend = 0
  purgeTimer: ReturnType<typeof setInterval> | null = null
  private startupVersion = 0
  /** file-transfer event fan-out (registered by FileTransferManager on start) */
  private fileChannelCbs: ((pk: string, open: boolean) => void)[] = []
  private fileBufferCbs: ((pk: string) => void)[] = []
  private fileFrameCbs: ((pk: string, raw: string) => void)[] = []


  async start(): Promise<void> {
    const id = useIdentityStore()
    const settings = useSettingsStore()
    const sk = id.skBytes
    if (!id.ready || !sk || this.nostr) return
    const pk = id.pk
    const version = ++this.startupVersion
    const db = getDb()
    await pruneProcessedEvents(db)
    const checkpoint = await newestSyncCheckpoint(db, pk)
    const lamport = await db.messages.orderBy('lamport').last()
    if (version !== this.startupVersion || !id.ready || id.pk !== pk) return
    this.lamport.last = lamport?.lamport ?? 0
    const sinceMs = checkpoint ? Math.max(0, checkpoint - SYNC_SAFETY_WINDOW_MS) : this.clock.now() - SYNC_SAFETY_WINDOW_MS

    this.nostr = new NostrTransport({
      relays: settings.relays,
      identity: { sk, pk },
      clock: this.clock,
      minAccepts: settings.minRelays,
      since: Math.floor(sinceMs / 1000),
      isWrapProcessed: (wrapId) => isEventProcessed(db, wrapId),
      markWrapProcessed: async (wrapId, createdAt, outcome) => {
        await markEventsProcessed(db, [wrapId], outcome)
        await Promise.all(settings.relays.map((relay) =>
          saveSyncState(db, { relay, recipientPk: pk, lastEventAt: createdAt * 1000, eose: false }),
        ))
      },
      onStatus: (status) => {
        // per-relay health comes from dedicated REQ→EOSE probes (settings page);
        // pool status only drives the global header chip
        useUiStoreSafe().transportStatus = status
        if (status === 'connected') {
          void this.outbox?.process()
          void this.resendPendingRequests()
        }
      },

    })
    this.webrtc = new WebRtcTransport(id.pk, {
      iceServers: settings.iceServers,
      iceTransportPolicy: settings.webrtcMode === 'relay' ? 'relay' : 'all',
      signal: async (env) => {
        const contacts = useContactsStore()
        const relays = contacts.friend(env.to)?.relays ?? []
        return await this.nostr?.sendTo({ ...env, relays: settings.relays.slice(0, 3) }, relays) ?? { ok: false }
      },
      // the peer's data channel is real time by definition: always live
      onEnvelope: (env) => void this.handleEnvelope(env, { live: true, direct: true }),
      // file-transfer plumbing — the manager registers itself right below
      onRaw: (pk, raw) => this.fileFrameCbs.forEach((cb) => cb(pk, raw)),
      onPeerChannel: (pk, open) => this.fileChannelCbs.forEach((cb) => cb(pk, open)),
      onBufferLow: (pk) => this.fileBufferCbs.forEach((cb) => cb(pk)),
      onStatus: (status, peers) => {
        useUiStoreSafe().directPeers = peers
        useUiStoreSafe().webrtcStatus = status
      },
      onPresence: (pk, until) => useUiStoreSafe().setPeerPresence(pk, until),
    })

    const self = this
    this.files = new FileTransferManager({
      db,
      clock: this.clock,
      lamport: this.lamport,
      myPk: () => id.pk,
      send: (env) => self.sendRaw(env),
      checkPeer: (pk) => self.webrtc?.checkPeer(pk),
      isDirect: (pk) => self.webrtc?.connected(pk) ?? false,
      bufferedAmount: (pk) => self.webrtc?.bufferedAmount(pk) ?? Infinity,
      rawSend: (pk, raw) => self.webrtc?.sendRaw(pk, raw) ?? false,
      onChannelOpen: (cb) => self.fileChannelCbs.push(cb),
      onBufferLow: (cb) => self.fileBufferCbs.push(cb),
      onRawFrame: (cb) => self.fileFrameCbs.push(cb),
      autoDownloadImages: () => useSettingsStore().autoDownloadImages,
      isFriend: (pk) => useContactsStore().friendPks.has(pk),
    })

    this.outbox = new Outbox({
      clock: this.clock,
      send: async (msg) => {
        const env = toEnvelope(msg)
        const direct = self.webrtc?.connected(env.to)
        const res = await self.router.send(env)
        if (res.ok && !direct) void notifyPush(env, sk)
        return res.ok
      },
      onStateChange: () => {},
      save: async (msg) => {
        await putMessage(db, msg, { countUnread: false })
      },
      remove: async (id) => {
        const m = await db.messages.get(id)
        if (m && (m.state === 'delivered' || m.state === 'read')) await db.messages.put(m)
      },
      get: async (id) => (await db.messages.get(id)) as import('~~/core/outbox').Message | undefined,
      due: async (now) =>
        (await db.messages.where('state').equals('pending').toArray()).filter((m) => m.nextAttemptAt <= now) as import('~~/core/outbox').Message[],
      nextAttemptAt: async () => {
        const pend = await db.messages.where('state').equals('pending').toArray()
        if (!pend.length) return null
        return Math.min(...pend.map((m) => m.nextAttemptAt))
      },
    })

    this.router.register(this.nostr)
    this.router.register(this.webrtc)
    this.router.onReceive((env, meta) => void this.handleEnvelope(env, meta))

    this.nostr.connect()
    useUiStoreSafe().transportStatus = this.nostr.status()
    void this.outbox.process()
    const purge = () => void purgeExpired(db, this.clock).catch((error) => {
      console.error('[telepatty] expired message cleanup failed', error)
    })
    purge()
    this.purgeTimer = setInterval(purge, 60_000)
  }

  stop(): void {
    this.startupVersion++
    this.files?.stop()
    this.router.stopAll()
    useUiStoreSafe().clearPeerPresence()
    if (this.purgeTimer) clearInterval(this.purgeTimer)
    this.purgeTimer = null
    this.outbox?.stop()
    this.nostr = null
    this.webrtc = null
    this.outbox = null
    this.files = null
    this.fileChannelCbs = []
    this.fileBufferCbs = []
    this.fileFrameCbs = []
  }

  async reconnect(): Promise<void> {
    this.nostr?.reconnect()
    this.files?.reconnect()
    // a reconnect is the moment to retry everything that was waiting on it:
    // queued chat messages AND friend requests, which have no outbox of their own
    void this.outbox?.process()
    void this.resendPendingRequests()
  }

  /**
   * Settings → Relays / Connection changed at RUNTIME.
   *
   * Both transports snapshot their relay list / ICE config at `start()`, so
   * editing the settings used to leave the app talking to the relay set it booted
   * with — the reported «کانکشن رو عوض کردم کلا افلاین شد دیگه انلاین نمیشه»,
   * with messages that could never go out. Re-point both transports, then retry
   * everything that is waiting (queued messages + pending friend requests).
   */
  applySettings(): void {
    const settings = useSettingsStore()
    this.nostr?.configure({ relays: [...settings.relays], minAccepts: settings.minRelays })
    this.webrtc?.configure({
      iceServers: settings.iceServers,
      iceTransportPolicy: settings.webrtcMode === 'relay' ? 'relay' : 'all',
    })
    void this.outbox?.process()
    void this.resendPendingRequests()
  }

  /**
   * Friend requests/accepts are ONE-SHOT publishes (no outbox row), so a request
   * sent while offline — or against a relay set the peer does not read — was lost
   * forever: the reported «ریکوستی که میدی نمیرسه بهش». Re-send every
   * still-pending outgoing request whenever the transport (re)connects.
   *
   * Throttled: a reconnect fires on every focus/visibility change, and the
   * receiving side rate-limits friend requests to 5 per sender per hour — an
   * unthrottled resend storm would burn that budget and the request would be
   * dropped as rate-limited.
   */
  async resendPendingRequests(): Promise<void> {
    const id = useIdentityStore()
    const nostr = this.nostr
    if (!id.ready || nostr?.status() !== 'connected') return
    const contacts = useContactsStore()
    if (!contacts.outgoingRequests.length) return
    const now = this.clock.now()
    if (now - this.lastRequestResend < REQUEST_RESEND_INTERVAL_MS) return
    this.lastRequestResend = now
    for (const req of [...contacts.outgoingRequests]) {
      if (this.nostr !== nostr) return
      if (contacts.friendPks.has(req.pk)) continue
      await this.sendFriendRequest(req.pk, id.displayName, req.relays)
    }
  }

  async sendChat(chatId: string, body: string, reply?: { id: string; senderPubkey: string; excerpt: string }): Promise<void> {
    const id = useIdentityStore()
    const contacts = useContactsStore()
    const chats = useChatsStore()
    const settings = useSettingsStore()
    if (!id.skBytes || !this.outbox) return
    const friend = contacts.friend(chatId)
    const expireAfter = friend?.expireAfter
    const expireAt = expireAfter ? Date.now() + expireAfter * 1000 : undefined
    const msg = await this.outbox.enqueue({
      chatId,
      from: id.pk,
      to: chatId,
      body,
      replyTo: reply?.id,
      replyExcerpt: reply?.excerpt,
      replyFrom: reply?.senderPubkey,
      kind: 'text',
      ts: this.clock.now(),
      lamport: nextLamport(this.lamport),
      expireAt,
        })
    await putMessage(getDb(), msg, { countUnread: false })
  }

  /**
   * Send a file: enforce the 5 MB cap, downscale+re-encode images (strips
   * EXIF/GPS) unless the user explicitly sends the original, hash the bytes,
   * then hand off to the FileTransferManager (metadata via outbox, bytes via
   * the direct DataChannel only).
   */
  async sendFileMessage(
    chatId: string,
    file: File | Blob,
    opts: { name: string; mime: string; caption?: string; gifCredit?: string; sendOriginal?: boolean; reply?: ReplyRef } = { name: 'file', mime: 'application/octet-stream' },
  ): Promise<string | null> {
    const id = useIdentityStore()
    const contacts = useContactsStore()
    const settings = useSettingsStore()
    if (!id.skBytes || !this.outbox || !this.files) return null
    assertSendableSize(file.size)
    const isImage = opts.mime.startsWith('image/')
    const resize = isImage && opts.mime !== 'image/gif' && !opts.sendOriginal
    let blob = file
    if (resize) {
      // canvas re-encode strips EXIF/GPS and shrinks long side to <=1600px
      const prepared = await resizeImageBlob(file)
      blob = prepared.blob
      assertSendableSize(blob.size)
    }
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const sha256 = await sha256Hex(bytes)
    const thumb = isImage ? await makeThumbnail(blob) : undefined
    const friend = contacts.friend(chatId)
    const expireAfter = friend?.expireAfter
    const expireAt = expireAfter ? Date.now() + expireAfter * 1000 : undefined
    const res = await this.files.send({
      chatId,
      caption: opts.caption,
      gifCredit: opts.gifCredit,
      blob,
      name: opts.name,
      mime: resize ? 'image/webp' : opts.mime,
      size: blob.size,
      sha256,
      thumb,
      reply: opts.reply,
      expireAt,
      enqueue: (m) => this.outbox!.enqueue(m),
    })
    return res.id
  }

  /** Receiver side: user tapped "download" on a non-auto attachment. */
  async requestFileDownload(messageId: string): Promise<void> {
    await this.files?.requestDownload(messageId)
  }

  /** Sender side: cancel a running/waiting transfer. */
  async cancelFileTransfer(messageId: string): Promise<void> {
    await this.files?.cancel(messageId)
  }

  /** Send a raw envelope via the router (signals, receipts, friend requests). */
  async sendRaw(env: Envelope): Promise<boolean> {
    const res = await this.router.send(env)
    return res.ok
  }


  /**
   * Ask someone to become a friend. `relays` are the ones the PEER advertised
   * (invite `r=` param, or their own friend request) — publishing to them is what
   * makes the request land on a device that configured a different relay set.
   * Returns whether at least one relay accepted it.
   */
  async sendFriendRequest(toPk: string, name?: string, relays?: string[]): Promise<boolean> {
    const id = useIdentityStore()
    if (!id.skBytes) return false
    const env: Envelope = {
      id: crypto.randomUUID(),
      v: PROTOCOL_VERSION,
      type: 'friend_request',
      from: id.pk,
      to: toPk,
      ts: Date.now(),
      lamport: nextLamport(this.lamport),
      name: name?.slice(0, 64),
      // our own relays travel along so the ACCEPT can be routed back to us
      relays: useSettingsStore().relays.slice(0, 3),
    }
    if (relays?.length && this.nostr) {
      const res = await this.nostr.sendTo(env, relays)
      return res.ok
    }
    return this.sendRaw(env)
  }

  /** Accept a request; `relays` (from the incoming request) route the accept back. */
  async sendFriendAccept(toPk: string, name?: string, relays?: string[]): Promise<boolean> {
    const id = useIdentityStore()
    if (!id.skBytes) return false
    const env: Envelope = {
      id: crypto.randomUUID(),
      v: PROTOCOL_VERSION,
      type: 'friend_accept',
      from: id.pk,
      to: toPk,
      ts: Date.now(),
      lamport: nextLamport(this.lamport),
      name: name?.slice(0, 64),
      relays: useSettingsStore().relays.slice(0, 3),
    }
    if (relays?.length && this.nostr) {
      const res = await this.nostr.sendTo(env, relays)
      return res.ok
    }
    return this.sendRaw(env)
  }

  async sendFriendDecline(toPk: string): Promise<void> {
    const id = useIdentityStore()
    if (!id.skBytes) return
    await this.sendRaw({
      id: crypto.randomUUID(),
      v: PROTOCOL_VERSION,
      type: 'friend_decline',
      from: id.pk,
      to: toPk,
      ts: Date.now(),
      lamport: nextLamport(this.lamport),
    })
  }

  async sendTyping(chatId: string): Promise<void> {
    if (!this.webrtc?.connected(chatId)) return // typing only over WebRTC
    const id = useIdentityStore()
    await this.sendRaw({
      id: crypto.randomUUID(),
      v: PROTOCOL_VERSION,
      type: 'typing',
      from: id.pk,
      to: chatId,
      ts: Date.now(),
      lamport: nextLamport(this.lamport),
    })
  }

  /**
   * Central receive pipeline: validate → dedupe → dispatch by type.
   *
   * `meta.live === false` marks envelopes a transport handed over as catch-up
   * traffic (the relay mailbox we missed while this device was closed/offline).
   * They are stored and counted as unread exactly like live ones — they just do
   * not ring, toast or pop a system notification.
   */
  async handleEnvelope(env: Envelope, meta: ReceiveMeta = { live: true }): Promise<void> {
    const id = useIdentityStore()
    const contacts = useContactsStore()
    const chats = useChatsStore()
    const db = getDb()
    if (!id.pk) return

    const verdict = validateIncoming(env, id.pk, {
      friends: contacts.friendPks,
      outgoingPending: contacts.outgoingPending,
      blocked: contacts.blockedPks,
      rateLimiter: this.rateLimiter,
      trafficLimiter: this.trafficLimiter,
      now: Date.now(),
    })
    if (!verdict.allow) return

    // idempotent receive
    if (await db.messages.get(env.id)) {
      if (env.type === 'receipt') void this.applyReceipt(env)
      return
    }
    observeLamport(this.lamport, env.lamport)

    switch (env.type) {
            case 'chat': {
        // a message from someone we invited but hadn't marked as friend yet
        // means their accept never reached us (or arrived out of order) — heal
        await this.finalizeFriendship(env)
        const msg = messageFromEnvelope(env, 'in', env.expireAt)
        msg.state = 'delivered'
        const friend = contacts.friend(env.from)
        const muted = !!friend?.mutedUntil && friend.mutedUntil > Date.now()
        const opts: WriteOpts = {
          countUnread: true,
          openChatId: chats.readingChatId(),
          muted,
        }
        await putMessage(db, msg, opts)
        if (!meta.direct && (meta.live || Math.abs(Date.now() - env.ts) < 120000)) void seenPush(env)
        void this.sendRaw(receiptEnvelope({ from: id.pk, to: env.from, refId: env.id, read: false }, this.clock, this.lamport))
        if (env.file) void this.files?.onIncomingFileMessage(env)
        useUiStoreSafe().notifyIncoming(env, meta.live)
        break
      }
      case 'receipt':
        await this.applyReceipt(env)
        break
      case 'typing':
        chats.setTyping(env.from, Date.now() + 5_000)
        break
      case 'file':
        await this.files?.onFileOffer(env)
        break
      case 'file_ack':
        this.files?.onFileAck(env)
        break
      case 'file_cancel':
        this.files?.onFileCancel(env)
        break
      case 'friend_request': {
        // heal: we are already friends, but the peer still sees the request as
        // pending (their side missed our accept) — accept again, no new row
        if (contacts.friendPks.has(env.from)) {
          await this.sendFriendAccept(env.from, id.displayName, env.relays)
          break
        }
        const alreadyOut = contacts.outgoingPending.has(env.from)
        await contacts.addRequest(env.from, env.name, 'in', env.relays)
        if (alreadyOut) {
          await contacts.ensureFriend(env.from, env.name, env.relays)
          await contacts.removeRequest(env.from)
          await this.sendFriendAccept(env.from, id.displayName, env.relays)
          useUiStoreSafe().notifyFriendAccepted(env)
        } else {
          useUiStoreSafe().notifyFriendRequest(env)
        }
        break
      }
      case 'friend_accept': {
        const wasPending = contacts.outgoingPending.has(env.from) && !contacts.friendPks.has(env.from)
        await contacts.ensureFriend(env.from, env.name, env.relays)
        await contacts.removeRequest(env.from)
        if (wasPending) useUiStoreSafe().notifyFriendAccepted(env)
        break
      }
      case 'friend_decline': {
        await contacts.removeRequest(env.from)
        break
      }
      case 'signal':
        if (isFreshPeerSignal(env)) {
          if (contacts.friendPks.has(env.from) && env.relays?.length) {
            await contacts.ensureFriend(env.from, undefined, env.relays)
          }
          await this.webrtc?.handleSignal(env)
        }
        break
      default:
        break
    }
  }

  /** Promote a pending-outgoing sender to a friend: only someone whose invite
   *  we answered can reach us this way, and their traffic proves acceptance. */
  private async finalizeFriendship(env: Envelope): Promise<void> {
    const contacts = useContactsStore()
    if (contacts.friendPks.has(env.from)) return
    if (!contacts.outgoingPending.has(env.from)) return
    await contacts.ensureFriend(env.from, env.name)
    await contacts.removeRequest(env.from)
    useUiStoreSafe().notifyFriendAccepted(env)
  }

  private async applyReceipt(env: Envelope): Promise<void> {
    if (!env.refId) return
    const db = getDb()
    const msg = await db.messages.get(env.refId)
    if (!msg || msg.direction !== 'out') return
    if (env.receipt === 'delivered' && (msg.state === 'sent' || msg.state === 'pending')) {
      await putMessageState(db, msg.id, 'delivered')
    } else if (env.receipt === 'read') {
      await putMessageState(db, msg.id, 'read', { readAt: env.ts })
    }
  }

  /** Drain unread for a chat and reply with one read receipt per flipped message. */
  async sendReadReceipts(chatId: string): Promise<void> {
    const id = useIdentityStore()
    if (!id.skBytes) return
    const db = getDb()
    const ids = await markChatRead(db, chatId)
    if (!useSettingsStore().readReceipts) return
    for (const refId of ids) {
      void this.sendRaw(receiptEnvelope({ from: id.pk, to: chatId, refId, read: true }, this.clock, this.lamport))
    }
  }
}

interface UiStoreLike {
  transportStatus: string
  webrtcStatus: string
  directPeers: string[]
  setPeerPresence(pk: string, until: number): void
  clearPeerPresence(): void
  notifyIncoming(env: Envelope, live?: boolean): void
  notifyFriendRequest(env: Envelope): void
  notifyFriendAccepted(env: Envelope): void
}

let uiStoreRef: UiStoreLike | null = null

/** Late-bound ui store (avoids circular imports at module load). */
export function setUiStoreRef(s: UiStoreLike | null): void {
  uiStoreRef = s
}

function useUiStoreSafe(): UiStoreLike {
  if (uiStoreRef) return uiStoreRef
  return {
    transportStatus: 'disconnected',
    webrtcStatus: 'disconnected',
    directPeers: [] as string[],
    setPeerPresence: () => {},
    clearPeerPresence: () => {},
    notifyIncoming: (_e: Envelope, _live?: boolean) => {},
    notifyFriendRequest: (_e: Envelope) => {},
    notifyFriendAccepted: (_e: Envelope) => {},
  }
}

export function createMessenger(): Messenger {
  instance = new Messenger()
  return instance
}


