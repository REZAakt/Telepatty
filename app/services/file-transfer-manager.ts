/**
 * File-transfer orchestration: glues the pure state machines in
 * `core/file-transfer.ts` to Dexie (files table), the outbox and the WebRTC
 * transport. All decision logic stays in core; this class only wires it.
 *
 * Honest behaviour: without an open direct DataChannel the file message stays
 * pending ("waiting for a direct connection") â€” relays never carry file bytes.
 */
import type { Envelope, FileAck, FileMeta } from '~~/core/protocol'
import type { TelepattyDb, FileRow, MessageKind } from '~~/core/db'
import type { Clock } from '~~/core/clock'
import type { LamportState } from '~~/core/router'
import { nextLamport } from '~~/core/router'
import { newId } from '~~/core/ids'
import {
  FileReceiver,
  FileSender,
  encodeChunkFrame,
  chunkFrameBytes,
  decodeChunkFrame,
  verifyTransfer,
  shouldAckNow,
  DEFAULT_CHUNK_SIZE,
  type SenderChannel,
} from '~~/core/file-transfer'
import { BUFFER_LOW_WATERMARK, isReceivableSize, sanitizeFileName } from '~~/core/files'
import { messageFromEnvelope, putMessage } from '~~/core/chat-store'
import { emitBus } from '~~/core/bus'

export interface OutboxMessageLike {
  id: string
  chatId: string
  from: string
  to: string
  body: string
  replyTo?: string
  replyExcerpt?: string
  replyFrom?: string
  kind?: MessageKind
  fileMeta?: FileMeta
  ts: number
  lamport: number
}

export interface FileTransferDeps {
  db: TelepattyDb
  clock: Clock
  lamport: LamportState
  /** my public key (hex) */
  myPk: () => string
  /** send a small envelope through the normal router (acks / cancel) */
  send: (env: Envelope) => Promise<boolean>
  /** is the direct DataChannel to this peer open? */
  isDirect: (peerPk: string) => boolean
  checkPeer: (peerPk: string) => void
  bufferedAmount?: (peerPk: string) => number
  /** send one raw chunk frame over the peer channel */
  rawSend: (peerPk: string, raw: string) => boolean
  onChannelOpen: (cb: (peerPk: string, open: boolean) => void) => void
  onBufferLow: (cb: (peerPk: string) => void) => void
  onRawFrame: (cb: (peerPk: string, raw: string) => void) => void
  /** receiver-side auto-download setting (images from friends) */
  autoDownloadImages: () => boolean
  /** is this peer a friend (not just an outgoing-pending invite)? */
  isFriend: (pk: string) => boolean
}

interface SendState {
  chatId: string
  messageId: string
  sender: FileSender
}

interface ReceiveState {
  chatId: string
  messageId: string
  receiver: FileReceiver
  lastAcked: number
  retry?: ReturnType<typeof setTimeout>
  expireAt?: number
}

export function fileEnvelope(base: { from: string; to: string; file: FileMeta; expireAt?: number }, clock: Clock, lamport: LamportState): Envelope {
  return {
    id: newId(),
    v: 1,
    type: 'file',
    from: base.from,
    to: base.to,
    ts: clock.now(),
    lamport: nextLamport(lamport),
    file: base.file,
    expireAt: base.expireAt,
  }
}

export function fileAckEnvelope(base: { from: string; to: string; ack: FileAck }, clock: Clock, lamport: LamportState): Envelope {
  return {
    id: newId(),
    v: 1,
    type: 'file_ack',
    from: base.from,
    to: base.to,
    ts: clock.now(),
    lamport: nextLamport(lamport),
    fileAck: base.ack,
  }
}


export class FileTransferManager {
  private senders = new Map<string, SendState>()
  private receivers = new Map<string, ReceiveState>()
  /** raw bytes held in memory only while a transfer is running */
  private outBytes = new Map<string, Uint8Array>()

  constructor(private deps: FileTransferDeps) {
    deps.onChannelOpen((pk) => {
      // A reopened sender must wait for the receiver's current resume index.
      // The old channel may have buffered chunks which never arrived.
      for (const [transferId, receiver] of this.receivers) {
        if (receiver.chatId === pk) void this.acceptFile(pk, transferId, receiver)
      }
    })
    deps.onBufferLow((pk) => {
      for (const [, s] of this.senders) {
        if (s.chatId === pk) s.sender.pump()
      }
    })
    deps.onRawFrame((pk, raw) => void this.onRawFrame(pk, raw))
  }

  reconnect(): void {
    for (const [transferId, receiver] of this.receivers) {
      if (!this.deps.isDirect(receiver.chatId)) void this.acceptFile(receiver.chatId, transferId, receiver)
    }
  }

  stop(): void {
    for (const state of this.receivers.values()) clearTimeout(state.retry)
    this.receivers.clear()
    this.senders.clear()
    this.outBytes.clear()
  }

  /* ------------------------- send side ------------------------- */

  /**
   * Enqueue a file message: the metadata rides the normal outbox (pending
   * until the peer is reachable), the blob waits locally in the files table
   * and streams when the direct channel opens. `enqueue` is the outbox hook
   * owned by the messenger.
   */
  async send(opts: {
    chatId: string
    caption?: string
    gifCredit?: string
    blob: Blob
    name: string
    mime: string
    size: number
    sha256: string
    thumb?: string
    reply?: { id: string; senderPubkey: string; excerpt: string } | undefined
    expireAt?: number
    enqueue: (msg: OutboxMessageLike) => Promise<{ id: string; ts: number; lamport: number }>
  }): Promise<{ id: string; transferId: string }> {
    const myPk = this.deps.myPk()
    const transferId = newId()
    const meta: FileMeta = {
      transferId,
      name: sanitizeFileName(opts.name),
      mime: opts.mime,
      size: opts.size,
      sha256: opts.sha256,
      chunkSize: DEFAULT_CHUNK_SIZE,
      thumb: opts.thumb,
      gifCredit: opts.gifCredit,
    }
    const kind: MessageKind = opts.mime.startsWith('image/') ? 'image' : opts.mime.startsWith('video/') ? 'video' : 'file'
    const enqueued = await opts.enqueue({
      id: transferId,
      chatId: opts.chatId,
      from: myPk,
      to: opts.chatId,
      body: opts.caption ?? '',
      replyTo: opts.reply?.id,
      replyExcerpt: opts.reply?.excerpt,
      replyFrom: opts.reply?.senderPubkey,
      kind,
      fileMeta: meta,
      ts: this.deps.clock.now(),
      // FIX: file messages used to be enqueued with lamport 0, which sorted
      // them to the very top (oldest) of the [chatId+lamport] ordering — the
      // send looked like "nothing happened" and the sender clock never moved.
      lamport: nextLamport(this.deps.lamport),
    })
    const row = messageFromEnvelope(
      {
        id: enqueued.id,
        v: 1,
        type: 'chat',
        from: myPk,
        to: opts.chatId,
        ts: enqueued.ts,
        lamport: enqueued.lamport,
        body: opts.caption ?? '',
        replyTo: opts.reply,
        file: meta,
        expireAt: opts.expireAt,
      },
      'out',
      opts.expireAt,
    )
    const fileRow: FileRow = {
      id: transferId,
      chatId: opts.chatId,
      messageId: row.id,
      name: meta.name,
      mime: meta.mime,
      size: meta.size,
      blob: opts.blob,
      direction: 'out',
      createdAt: this.deps.clock.now(),
      expireAt: opts.expireAt,
    }
    /* The BYTES are stored BEFORE the message row is announced. The open chat
     * builds its bubble straight from the `message` bus event and resolves the
     * blob URL (and sniffs the bytes) the moment it appears — so a row that beat
     * its own blob left the SENDER looking at an empty bubble until a full
     * reload. The receiver never had the bug because there the blob is written
     * first and the row is patched afterwards. `file-stored` covers the other
     * order for good (see `useFileUrl`). */
    try {
      await this.deps.db.files.put(fileRow)
    } catch {
      // quota exhausted: keep the message row so the failure is visible, then fail honestly
      row.fileId = transferId
      await putMessage(this.deps.db, row, { countUnread: false })
      emitBus('file-failed', { chatId: opts.chatId, messageId: row.id, reason: 'quota', direction: 'out' })
      throw new Error('quota')
    }
    emitBus('file-stored', { chatId: opts.chatId, messageId: row.id, fileId: transferId, direction: 'out' })
    row.fileId = transferId
    await putMessage(this.deps.db, row, { countUnread: false })
    return { id: row.id, transferId }
  }


  /** Receiver accepted (or resumed): start/continue streaming the bytes. */
  private async startSender(peerPk: string, transferId: string, ack: FileAck): Promise<void> {
    const fileRow = await this.deps.db.files.get(transferId)
    if (!fileRow?.messageId || fileRow.direction !== 'out' || fileRow.chatId !== peerPk) return
    const msg = await this.deps.db.messages.get(fileRow.messageId)
    if (!msg?.fileMeta) return
    const meta: FileMeta = msg.fileMeta
    let bytes = this.outBytes.get(transferId)
    if (!bytes) {
      bytes = new Uint8Array(await fileRow.blob.arrayBuffer())
      this.outBytes.set(transferId, bytes)
    }
    if (this.senders.has(transferId)) {
      this.senders.get(transferId)!.sender.onAck(ack)
      return
    }
    const chatId = fileRow.chatId
    const channel: SenderChannel = {
      sendChunk: (tid, i, chunk) => this.deps.rawSend(chatId, encodeChunkFrame(tid, i, chunk)),
      canSend: () => this.deps.isDirect(chatId) && (this.deps.bufferedAmount?.(chatId) ?? 0) < BUFFER_LOW_WATERMARK,
    }
    const sender = new FileSender({
      meta,
      bytes,
      channel,
      onProgress: (sent, total) => {
        emitBus('file-progress', { chatId, messageId: fileRow.messageId!, progress: Math.min(0.99, sent / total), direction: 'out' })
      },
      onDone: () => {
        this.outBytes.delete(transferId)
        this.senders.delete(transferId)
        emitBus('file-progress', { chatId, messageId: fileRow.messageId!, progress: 1, direction: 'out' })
      },
      onAborted: (reason) => {
        this.senders.delete(transferId)
        emitBus('file-failed', { chatId, messageId: fileRow.messageId!, reason, direction: 'out' })
      },
    })
    this.senders.set(transferId, { chatId, messageId: fileRow.messageId, sender })
    sender.onAck(ack)
  }

  /* ----------------------- receive side ------------------------ */

  /** A chat envelope carrying file metadata just arrived (normal receive path). */
  async onIncomingFileMessage(env: Envelope): Promise<void> {
    const meta = env.file
    if (!meta || !isReceivableSize(meta) || this.receivers.has(meta.transferId)) return
    const auto = this.deps.isFriend(env.from) && (meta.mime === 'image/gif' ||
      (meta.mime.startsWith('image/') && this.deps.autoDownloadImages()))
    if (!auto && !this.deps.isDirect(env.from)) return
    // Install the receiver before ACK: an open channel can deliver the first
    // chunk as soon as the peer reads the ACK.
    const receiver = {
      chatId: env.from,
      messageId: env.id,
      receiver: new FileReceiver(meta),
      lastAcked: -1,
      expireAt: env.expireAt,
    }
    this.receivers.set(meta.transferId, receiver)
    await this.acceptFile(env.from, meta.transferId, receiver)
  }

  // Retry after the 18s WebRTC negotiation window, including when an ACK
  // raced the sender's local storage write.
  private async acceptFile(pk: string, transferId: string, receiver: ReceiveState, attempt = 0): Promise<void> {
    clearTimeout(receiver.retry)
    if (!this.deps.isFriend(pk) || (receiver.expireAt && receiver.expireAt <= this.deps.clock.now())) {
      this.receivers.delete(transferId)
      return
    }
    this.armRetry(pk, transferId, receiver, attempt)
    if (!this.deps.isDirect(pk)) {
      this.deps.checkPeer(pk)
      return
    }
    await this.deps.send(fileAckEnvelope({
      from: this.deps.myPk(),
      to: pk,
      ack: { transferId, accept: true, resumeFrom: receiver.receiver.contiguousIndex },
    }, this.deps.clock, this.deps.lamport))
  }

  private armRetry(pk: string, transferId: string, receiver: ReceiveState, attempt = 0): void {
    receiver.retry = setTimeout(() => {
      if (this.receivers.get(transferId) !== receiver) return
      if (attempt < 2) {
        void this.acceptFile(pk, transferId, receiver, attempt + 1)
        return
      }
      // Keep the contiguous prefix briefly for a returning peer, without
      // retaining partial files indefinitely when the sender stays offline.
      receiver.retry = setTimeout(() => {
        if (this.receivers.get(transferId) === receiver) this.receivers.delete(transferId)
      }, 5 * 60_000)
      emitBus('file-failed', { chatId: pk, messageId: receiver.messageId, reason: 'connection-timeout', direction: 'in' })
    }, 20_000)
  }

  /** Incoming `file` metadata envelope (dedicated type; E2EE like chat). */
  async onFileOffer(env: Envelope): Promise<void> {
    const meta = env.file
    if (!meta || !isReceivableSize(meta)) return
    const existing = await this.deps.db.messages.get(env.id)
    if (existing) return
    const row = messageFromEnvelope(env, 'in', env.expireAt)
    row.state = 'delivered'
    await putMessage(this.deps.db, row, { countUnread: true })
    await this.onIncomingFileMessage(env)
  }

  /** Incoming ack for one of our outgoing transfers. */
  onFileAck(env: Envelope): void {
    const ack = env.fileAck
    if (!ack) return
    const state = this.senders.get(ack.transferId)
    if (state) {
      if (state.chatId === env.from) state.sender.onAck(ack)
      return
    }
    if (ack.accept) void this.startSender(env.from, ack.transferId, ack)
  }

  /** Peer cancelled the transfer. */
  onFileCancel(env: Envelope): void {
    const transferId = env.fileAck?.transferId
    if (!transferId) return
    const send = this.senders.get(transferId)
    if (send?.chatId === env.from) {
      send.sender.cancel()
      this.senders.delete(transferId)
      emitBus('file-failed', { chatId: send.chatId, messageId: send.messageId, reason: 'cancelled', direction: 'out' })
    }
    if (this.receivers.get(transferId)?.chatId === env.from) this.receivers.delete(transferId)
  }


  /** Raw chunk frame from the DataChannel. */
  private async onRawFrame(peerPk: string, raw: string): Promise<void> {
    const frame = decodeChunkFrame(raw)
    if (!frame) return
    let recv = this.receivers.get(frame.transferId)
    if (!recv) {
      // chunks arrived without ack bookkeeping — rebuild from the message row
      const msg = await this.deps.db.messages.get(frame.transferId)
      if (msg?.fileMeta?.transferId !== frame.transferId || msg.direction !== 'in' || msg.chatId !== peerPk || msg.fileId) return
      recv = this.receivers.get(frame.transferId) ?? {
        chatId: msg.chatId,
        messageId: msg.id,
        receiver: new FileReceiver({ ...msg.fileMeta }),
        lastAcked: -1,
        expireAt: msg.expireAt,
      }
      this.receivers.set(frame.transferId, recv)
    }
    if (recv.chatId !== peerPk) return
    clearTimeout(recv.retry)
    const verdict = recv.receiver.onChunk(frame.i, chunkFrameBytes(frame))
    if ('rejected' in verdict) {
      await this.deps.send(
        fileAckEnvelope({ from: this.deps.myPk(), to: peerPk, ack: { transferId: frame.transferId, ok: false, error: verdict.rejected } }, this.deps.clock, this.deps.lamport),
      )
      this.receivers.delete(frame.transferId)
      emitBus('file-failed', { chatId: recv.chatId, messageId: recv.messageId, reason: verdict.rejected, direction: 'in' })
      return
    }
    if (!verdict.complete) {
      this.armRetry(peerPk, frame.transferId, recv)
      emitBus('file-progress', { chatId: recv.chatId, messageId: recv.messageId, progress: recv.receiver.progress, direction: 'in' })
      if (shouldAckNow(recv.lastAcked, recv.receiver.contiguousIndex, recv.receiver.total)) {
        recv.lastAcked = recv.receiver.contiguousIndex
        await this.deps.send(
          fileAckEnvelope({ from: this.deps.myPk(), to: peerPk, ack: { transferId: frame.transferId, resumeFrom: recv.receiver.contiguousIndex } }, this.deps.clock, this.deps.lamport),
        )
      }
      return
    }
    await this.completeReceive(peerPk, frame.transferId, verdict.bytes)
  }

  /** Verify + store the assembled bytes, then ACK the result. */
  private async completeReceive(peerPk: string, transferId: string, assembled: Uint8Array): Promise<void> {
    const recv = this.receivers.get(transferId)
    if (!recv) return
    const result = await verifyTransfer(assembled, recv.receiver.meta)
    if (!result.ok) {
      await this.deps.send(
        fileAckEnvelope({ from: this.deps.myPk(), to: peerPk, ack: { transferId, ok: false, error: result.reason } }, this.deps.clock, this.deps.lamport),
      )
      this.receivers.delete(transferId)
      emitBus('file-failed', { chatId: recv.chatId, messageId: recv.messageId, reason: result.reason, direction: 'in' })
      return
    }
    const meta = recv.receiver.meta
    const blob = new Blob([assembled as BlobPart], { type: meta.mime || 'application/octet-stream' })
    const fileRow: FileRow = {
      id: transferId,
      chatId: recv.chatId,
      messageId: recv.messageId,
      name: sanitizeFileName(meta.name),
      mime: meta.mime,
      size: meta.size,
      blob,
      direction: 'in',
      createdAt: this.deps.clock.now(),
      expireAt: recv.expireAt,
    }
    try {
      await this.deps.db.files.put(fileRow)
      emitBus('file-stored', { chatId: recv.chatId, messageId: recv.messageId, fileId: transferId, direction: 'in' })
      const msg = await this.deps.db.messages.get(recv.messageId)
      if (msg) {
        delete msg.downloadRequested
        msg.fileId = transferId
        await this.deps.db.messages.put(msg)
      }
    } catch {
      this.receivers.delete(transferId)
      emitBus('file-failed', { chatId: recv.chatId, messageId: recv.messageId, reason: 'quota', direction: 'in' })
      return
    }
    this.receivers.delete(transferId)
    await this.deps.send(
      fileAckEnvelope({ from: this.deps.myPk(), to: peerPk, ack: { transferId, ok: true } }, this.deps.clock, this.deps.lamport),
    )
    emitBus('file-done', { chatId: recv.chatId, messageId: recv.messageId, fileId: transferId, direction: 'in' })
  }

  /** Tap-to-download on the receiver side (non-auto images / other files). */
  async requestDownload(messageId: string, restoring = false): Promise<void> {
    const msg = await this.deps.db.messages.get(messageId)
    if (!msg?.fileMeta || msg.fileId || msg.direction !== 'in' || !isReceivableSize(msg.fileMeta)) return
    if (msg.expireAt && msg.expireAt <= this.deps.clock.now()) return
    const { transferId } = msg.fileMeta
    if (restoring && this.receivers.has(transferId)) return
    if (!restoring && !msg.downloadRequested) {
      await this.deps.db.messages.update(messageId, { downloadRequested: true })
    }
    const state = this.receivers.get(transferId) ?? {
      chatId: msg.chatId,
      messageId,
      receiver: new FileReceiver(msg.fileMeta),
      lastAcked: -1,
      expireAt: msg.expireAt,
    }
    if (state.chatId !== msg.chatId || state.messageId !== messageId) return
    this.receivers.set(transferId, state)
    await this.acceptFile(msg.chatId, transferId, state)
  }

  /** Sender-side cancel (button on the bubble). */
  async cancel(messageId: string): Promise<void> {
    const msg = await this.deps.db.messages.get(messageId)
    if (!msg?.fileMeta) return
    const transferId = msg.fileMeta.transferId
    this.senders.get(transferId)?.sender.cancel()
    this.senders.delete(transferId)
    this.outBytes.delete(transferId)
    await this.deps.send(
      fileAckEnvelope({ from: this.deps.myPk(), to: msg.chatId, ack: { transferId, error: 'cancelled' } }, this.deps.clock, this.deps.lamport),
    )
    emitBus('file-failed', { chatId: msg.chatId, messageId, reason: 'cancelled', direction: 'out' })
  }
}

