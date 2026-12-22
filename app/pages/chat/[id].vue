<script setup lang="ts">
import { onKeyStroke } from '@vueuse/core'
import { markRaw, shallowRef } from 'vue'
import type { ChatMessageRow } from '~~/core/db'
import { getDb } from '~~/core/db'
import { onBus } from '~~/core/bus'
import { PAGE_SIZE, pageMessages } from '~~/core/chat-store'
import { measureAsync } from '~~/core/perf'
import { compareMessages } from '~~/core/receive'
import { DISAPPEARING_OPTIONS } from '~~/core/theme'
import { makeExcerpt, cycleReplyTarget, canStartReplyCycle, type MessageKind } from '~~/core/reply'
import { formatBytes, MAX_FILE_BYTES } from '~~/core/files'
import { zipFiles } from '~~/core/zip'
import { cancelRecording, stopRecording } from '~~/core/voice-recorder'
import { DESKTOP_POINTER_QUERY } from '~~/core/focus'
import { useAutoFocus } from '../../composables/useAutoFocus'
import { useTypeToFocus } from '../../composables/useTypeToFocus'

definePageMeta({ key: (route) => route.path })

const route = useRoute()
const router = useRouter()
const chats = useChatsStore()
const contacts = useContactsStore()
const identity = useIdentityStore()
const ui = useUiStore()
const settings = useSettingsStore()
const { t } = useI18n()
const fmt = useFormat()
const toast = useToast()

// The route is keyed by path. Keep each page's peer stable during navigation.
const chatId = ref(String(route.params.id ?? ''))
const friend = computed(() => contacts.friend(chatId.value))
const typing = computed(() => (chats.typing[chatId.value] ?? 0) > Date.now())
const replyTo = ref<ChatMessageRow | null>(null)
const input = ref('')
const MAX_DRAFT_LENGTH = 8_000
const pickerOpen = ref(false)
const pickerPanel = ref<HTMLElement | null>(null)
const pickerButton = ref<HTMLElement | null>(null)
onClickOutside(pickerPanel, () => { pickerOpen.value = false }, { ignore: [pickerButton] })
/**
 * Composer text direction auto-detects from CONTENT, not the app language:
 * typing Persian starts from the right, typing English from the left — even
 * when the app UI language is the opposite. Mixed text follows the first
 * strong-directional character.
 */
const RTL_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/
const LTR_RE = /[A-Za-z\u00C0-\u024F]/
const inputDir = computed<'rtl' | 'ltr'>(() => {
  if (RTL_RE.test(input.value)) return 'rtl'
  if (LTR_RE.test(input.value)) return 'ltr'
  return settings.language === 'fa' ? 'rtl' : 'ltr'
})
const composerEl = ref<HTMLElement | null>(null)
const contactOpen = ref(false)
const timerOpen = ref(false)
const busy = ref(false)
const loadingInitial = ref(true)
const loadFailed = ref(false)
const loadingOlder = ref(false)
const hasMore = ref(false)
const cursor = ref<number | null>(null)
const firstUnreadId = ref<string | null>(null)
const newMessageCount = ref(0)
const messages = shallowRef<ChatMessageRow[]>([])
const busOffs: Array<() => void> = []

const listEl = ref<HTMLElement | null>(null)
const messageStack = ref<HTMLElement | null>(null)
let openingPosition: 'bottom' | 'unread' | null = null
let openingFrame = 0

function releasePosition() {
  openingPosition = null
}

function alignOpeningPosition() {
  const list = listEl.value
  if (!openingPosition || !list || chatClosed) return
  const divider = openingPosition === 'unread' && list.querySelector('[data-unread-start]')
  if (divider) {
    list.scrollTop += divider.getBoundingClientRect().top - list.getBoundingClientRect().top - 12
  } else {
    list.scrollTop = list.scrollHeight
  }
}

useResizeObserver([listEl, messageStack], alignOpeningPosition)

// The scrollport extends under the floating composer. Keep a full message
// visible at the end even when the reply strip or a multiline draft grows.
const composeDock = ref<HTMLElement | null>(null)
useResizeObserver(composeDock, () => {
  const list = listEl.value
  if (!list || !composeDock.value) return
  const pinned = list.scrollHeight - list.clientHeight - list.scrollTop < 3
  list.style.setProperty('--dock-height', composeDock.value.offsetHeight + 'px')
  if (pinned) list.scrollTop = list.scrollHeight
  alignOpeningPosition()
})
const vMessageMotion = useMessageMotion(listEl)
const nearBottom = (): boolean => {
  const el = listEl.value
  if (!el) return true
  return el.scrollHeight - el.scrollTop - el.clientHeight < 160
}
const scrollToBottom = (smooth = false): void => {
  const el = listEl.value
  if (!el) return
  openingPosition = 'bottom'
  el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
  newMessageCount.value = 0
}

/* ------------------------- desktop auto-focus ------------------------- */
const { focusNow: focusComposer, resolveElement: resolveComposer } = useAutoFocus(() => composerEl.value)
useTypeToFocus(() => composerEl.value)

const notifications = useNotifications()
async function refocusIfVisible(): Promise<void> {
  if (chats.readingChatId() !== chatId.value || !identity.ready || chatClosed) return
  focusComposer()
  void notifications.dismissChat(chatId.value)
  await chats.markRead(chatId.value)
  void ui.updateBadge()
}

const messageMap = computed(() => new Map(messages.value.map((m) => [m.id, m])))
const replyPreview = (id?: string): ChatMessageRow | undefined => (id ? messageMap.value.get(id) : undefined)

/** localized label used as the excerpt when a reply quotes an attachment */
function excerptOf(m: ChatMessageRow | null): string {
  if (!m) return ''
  const kind: MessageKind = m.kind ?? 'text'
  const label = kind === 'image' ? t('msg.photo') : kind === 'video' ? t('msg.video') : kind === 'file' ? m.fileMeta?.name ?? t('msg.fileLabel') : undefined
  return makeExcerpt(m.body, label)
}

const grouped = computed(() => {
  const out: { day: string; items: ChatMessageRow[] }[] = []
  for (const m of messages.value) {
    const day = fmt.day(m.ts)
    const last = out.at(-1)
    if (last?.day === day) last.items.push(m)
    else out.push({ day, items: [m] })
  }
  return out
})

function restoreDownloads(rows: ChatMessageRow[]) {
  const files = getMessenger()?.files
  if (!files) return
  for (const row of rows) {
    if (row.direction !== 'in' || row.fileId || !row.fileMeta) continue
    const mime = row.fileMeta.mime
    if (row.downloadRequested || mime === 'image/gif' || (settings.autoDownloadImages && mime.startsWith('image/'))) {
      void files.requestDownload(row.id, true)
    }
  }
}

async function loadInitial(): Promise<void> {
  loadingInitial.value = true
  loadFailed.value = false
  const unreadBeforeOpen = chats.unreadFor(chatId.value)
  let page
  try {
    const limit = Math.min(240, Math.max(PAGE_SIZE, unreadBeforeOpen + 4))
    page = await measureAsync('chat-open-ready', () => pageMessages(getDb(), chatId.value, { limit }))
  } catch {
    loadFailed.value = true
    return
  } finally {
    loadingInitial.value = false
  }
  if (chatClosed) return
  // Keep live messages that arrived while IndexedDB was reading the first page.
  const byId = new Map(page.rows.map((row) => [row.id, row]))
  for (const row of messages.value) byId.set(row.id, row)
  messages.value = markRaw([...byId.values()].sort(compareMessages))
  restoreDownloads(page.rows)
  hasMore.value = page.hasMore
  cursor.value = page.cursor
  firstUnreadId.value = unreadBeforeOpen
    ? page.rows.find((m) => m.direction === 'in' && m.state !== 'read')?.id ?? null
    : null
  await nextTick()
  if (chatClosed) return
  openingPosition = firstUnreadId.value ? 'unread' : 'bottom'
  alignOpeningPosition()
  openingFrame = requestAnimationFrame(alignOpeningPosition)
  await refocusIfVisible()
}

async function loadOlder(): Promise<void> {
  if (loadingOlder.value || !hasMore.value || cursor.value === null) return
  releasePosition()
  const el = listEl.value
  const oldHeight = el?.scrollHeight ?? 0
  const oldTop = el?.scrollTop ?? 0
  loadingOlder.value = true
  try {
    const page = await pageMessages(getDb(), chatId.value, { limit: PAGE_SIZE, beforeLamport: cursor.value })
    messages.value = markRaw([...page.rows, ...messages.value].sort(compareMessages).slice(-240))
    restoreDownloads(page.rows)
    hasMore.value = page.hasMore
    cursor.value = page.cursor
    await nextTick()
    if (el) el.scrollTop = el.scrollHeight - oldHeight + oldTop
  } finally {
    loadingOlder.value = false
  }
}

function onListScroll(): void {
  if (!openingPosition && listEl.value?.scrollTop === 0) void loadOlder()
}

function upsertWindow(row: ChatMessageRow): void {
  if (row.chatId !== chatId.value) return
  const stick = !loadingInitial.value && openingPosition !== 'unread' && nearBottom()
  const i = messages.value.findIndex((m) => m.id === row.id)
  const next = i === -1
    ? [...messages.value, row].sort(compareMessages)
    : messages.value.map((m) => (m.id === row.id ? row : m)).sort(compareMessages)
  messages.value = markRaw(next.slice(-240))
  void chats.markRead(chatId.value)
  void nextTick(() => {
    if (stick) scrollToBottom(true)
    else if (i === -1 && !loadingInitial.value) newMessageCount.value += 1
  })
}

function patchState(payload: { chatId: string; id: string; state: ChatMessageRow['state'] }): void {
  if (payload.chatId !== chatId.value) return
  messages.value = markRaw(messages.value.map((m) => (m.id === payload.id ? { ...m, state: payload.state } : m)))
}

/* ------------------------------ send / reply ------------------------------ */
const send = async () => {
  const body = input.value.trim()
  if (!body || busy.value) return
  const messenger = getMessenger()
  if (!messenger?.outbox) return
  input.value = ''
  pickerOpen.value = false
  const reply = replyTo.value
    ? { id: replyTo.value.id, senderPubkey: replyTo.value.direction === 'out' ? identity.pk : replyTo.value.from, excerpt: excerptOf(replyTo.value) }
    : undefined
  replyTo.value = null
  busy.value = true
  try {
    await messenger.sendChat(chatId.value, body, reply)
    // distinct "sent" sound — clearly different from the incoming tone and from
    // system alerts (Settings → Permissions can mute all sounds)
    useSounds().playSent()
    await nextTick()
    focusComposer()
  } catch (e) {
    if (!input.value) input.value = body
    toast.add({ title: t('errors.generic', { e: String(e) }), color: 'error' })
  } finally {
    busy.value = false
  }
}

/** Arrow Up in an empty composer: cycle the reply target (Esc cancels). */
const onComposerKeydown = (e: KeyboardEvent): void => {
  if (e.key === 'Escape' && replyTo.value) {
    e.preventDefault()
    replyTo.value = null
    return
  }
  const target = e.target as HTMLTextAreaElement | null
  if (!target) return
  const composing = e.isComposing || (target as unknown as { composing?: boolean }).composing === true
  if (composing || e.keyCode === 229) return
  if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
    if (!window.matchMedia(DESKTOP_POINTER_QUERY).matches) return
    e.preventDefault()
    void send()
    return
  }
  if (e.key === 'ArrowUp' && canStartReplyCycle({ value: input.value, selectionStart: target.selectionStart ?? 0, selectionEnd: target.selectionEnd ?? 0, isComposing: composing })) {
    e.preventDefault()
    const next = cycleReplyTarget(messages.value, replyTo.value?.id ?? null, 'up')
    replyTo.value = next ? messageMap.value.get(next) ?? replyTo.value : replyTo.value
  } else if (e.key === 'ArrowDown' && replyTo.value && input.value.length === 0) {
    e.preventDefault()
    const next = cycleReplyTarget(messages.value, replyTo.value.id, 'down')
    replyTo.value = next ? messageMap.value.get(next) ?? null : null
  }
}

async function insertEmoji(emoji: string) {
  const field = resolveComposer()
  if (!(field instanceof HTMLTextAreaElement)) return
  const start = field.selectionStart
  const end = field.selectionEnd
  const value = input.value.slice(0, start) + emoji + input.value.slice(end)
  if (value.length > MAX_DRAFT_LENGTH) return
  input.value = value
  await nextTick()
  if (window.matchMedia(DESKTOP_POINTER_QUERY).matches) field.focus({ preventScroll: true })
  field.setSelectionRange(start + emoji.length, start + emoji.length)
}

/** Jump to the quoted message, loading older pages until it is in the window. */
const highlightId = ref<string | null>(null)
let highlightTimer: ReturnType<typeof setTimeout> | null = null
async function jumpToReply(id: string | undefined): Promise<void> {
  if (!id) return
  releasePosition()
  let tries = 0
  while (!messageMap.value.has(id) && hasMore.value && tries < 20) {
    await loadOlder()
    tries += 1
  }
  const el = document.getElementById(`msg-${id}`)
  if (!el) {
    toast.add({ title: t('msg.replyUnavailable'), color: 'neutral' })
    return
  }
  el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  highlightId.value = id
  if (highlightTimer) clearTimeout(highlightTimer)
  highlightTimer = setTimeout(() => (highlightId.value = null), 1600)
}

/* ------------------------------ files: attach ----------------------------- */
/** Prepare attachments locally while the direct connection is negotiated. */
const canQueueAttachment = (): boolean => {
  const m = getMessenger()
  if (typeof RTCPeerConnection === 'undefined' || settings.iceServers.length === 0) {
    toast.add({ title: t('files.disabledTitle'), description: t('files.disabledNoIce'), color: 'warning' })
    return false
  }
  if (!m?.files) {
    toast.add({ title: t('files.waitingDirect'), color: 'neutral' })
    return false
  }
  m.webrtc?.checkPeer(chatId.value)
  return true
}
const fileInput = ref<HTMLInputElement | null>(null)
const staged = ref<{ file: File; preview?: string }[]>([])
const stageCaption = ref('')
const original = ref(false)
const canResize = computed(() => {
  const mime = staged.value[0]?.file.type
  return staged.value.length === 1 && mime?.startsWith('image/') && mime !== 'image/gif'
})
const stageOpen = ref(false)
const sendingFiles = ref(false)
/** live transfer state per message id (drives the bubbles) */
const transfers = ref<Record<string, { progress: number; state: 'waiting' | 'transferring' | 'failed' }>>({})
const lightbox = ref<{ src: string; credit?: string } | null>(null)
/** refocus the composer after any dialog/sheet/lightbox closes (desktop only) */
watch([contactOpen, timerOpen, stageOpen, lightbox], (_next, prev) => {
  const [pc, ptm, pst, plb] = prev
  if ((pc && !contactOpen.value) || (ptm && !timerOpen.value) || (pst && !stageOpen.value) || (plb && !lightbox.value)) focusComposer()
})

function clearStaged() {
  for (const { preview } of staged.value) if (preview) URL.revokeObjectURL(preview)
  staged.value = []
  stageCaption.value = ''
  original.value = false
}

watch(stageOpen, (open) => { if (!open) clearStaged() })

async function addFiles(files: File[]): Promise<void> {
  if (!files.length || !canQueueAttachment()) return
  // hard 5 MB cap — checked on selection, BEFORE the user types any caption
  const oversized = files.filter((f) => f.size > MAX_FILE_BYTES)
  const usable = files.filter((f) => f.size <= MAX_FILE_BYTES)
  if (oversized.length) {
    toast.add({ title: t('files.tooBig', { max: t('files.maxLabel') }), description: oversized.map((f) => f.name).join(', '), color: 'error' })
  }
  if (!usable.length) return

  // multiple selection → zip them client-side into ONE file (total still ≤ 5 MB;
  // STORE method, so the archive can never exceed the input total)
  let toStage: File[] = usable
  if (usable.length > 1) {
    const total = usable.reduce((n, f) => n + f.size, 0)
    if (total > MAX_FILE_BYTES) {
      toast.add({ title: t('files.tooBig', { max: t('files.maxLabel') }), description: t('files.zipTooBig'), color: 'error' })
      return
    }
    const blob = await zipFiles(usable)
    toStage = [new File([blob], `telepatty-files-${new Date().toISOString().slice(0, 10)}.zip`, { type: 'application/zip' })]
  }

  clearStaged()
  staged.value = toStage.map((f) => ({ file: f, preview: f.type.startsWith('image/') ? URL.createObjectURL(f) : undefined }))
  stageOpen.value = true
}

const pickFiles = (): void => {
  if (canQueueAttachment()) fileInput.value?.click()
}

function removeStaged(item: (typeof staged.value)[number]) {
  if (item.preview) URL.revokeObjectURL(item.preview)
  staged.value = staged.value.filter((s) => s !== item)
  if (!staged.value.length) stageOpen.value = false
}

async function sendGiphy(url: string) {
  const messenger = getMessenger()
  if (!messenger?.outbox || busy.value) return
  pickerOpen.value = false
  busy.value = true
  try {
    await messenger.sendChat(chatId.value, url)
    useSounds().playSent()
  } catch {
    toast.add({ title: t('files.failed'), color: 'error' })
  } finally {
    busy.value = false
  }
}

async function sendGif(file: File, credit: string) {
  const messenger = getMessenger()
  if (!messenger || !canQueueAttachment()) return
  pickerOpen.value = false
  try {
    const id = await messenger.sendFileMessage(chatId.value, file, {
      name: file.name, mime: 'image/gif', gifCredit: credit,
    })
    if (!id) throw new Error(t('files.failed'))
    if (!chatClosed && !transfers.value[id]) transfers.value[id] = { progress: 0, state: 'waiting' }
  } catch (error) {
    toast.add({ title: t(error instanceof Error && error.message === 'quota' ? 'errors.storageFull' : 'files.failed'), color: 'error' })
  }
}

const onFilePick = (e: Event): void => {
  const input = e.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  input.value = ''
  void addFiles(files)
}

const onPaste = (e: ClipboardEvent): void => {
  const files = [...(e.clipboardData?.files ?? [])]
  if (files.length) {
    e.preventDefault()
    void addFiles(files)
  }
}

const dragDepth = ref(0)
function onDragEnter(e: DragEvent): void {
  if (e.dataTransfer?.types.includes('Files')) dragDepth.value += 1
}
function onDragOver(e: DragEvent): void {
  if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
}
function onDragLeave(): void {
  dragDepth.value = Math.max(0, dragDepth.value - 1)
}
function onDrop(e: DragEvent): void {
  dragDepth.value = 0
  const files = [...(e.dataTransfer?.files ?? [])]
  if (files.length) {
    e.preventDefault()
    void addFiles(files)
  }
}

const sendStaged = async (sendOriginal = false) => {
  const m = getMessenger()
  if (!m || sendingFiles.value || !staged.value.length || !canQueueAttachment()) return
  sendingFiles.value = true
  try {
    for (const s of staged.value) {
      const messageId = await m.sendFileMessage(chatId.value, s.file, {
        name: s.file.name || t('msg.fileLabel'),
        mime: s.file.type || 'application/octet-stream',
        caption: staged.value.length === 1 ? stageCaption.value.trim() : undefined,
        sendOriginal,
      })
      // seed the waiting state so the bubble shows honest feedback from the
      // first frame ("waiting for a direct connection" → progress → done/failed)
      if (messageId) transfers.value = { ...transfers.value, [messageId]: { progress: 0, state: 'waiting' } }
    }
    stageOpen.value = false
    await nextTick()
    focusComposer()
  } catch (e) {
    const reason = e instanceof Error && e.message === 'quota' ? t('errors.storageFull') : t('files.tooBig', { max: t('files.maxLabel') })
    toast.add({ title: reason, color: 'error' })
  } finally {
    sendingFiles.value = false
  }
}

/* ------------------------------ voice messages ---------------------------- */
/**
 * Voice notes ride the SAME live-only path as files: the bytes move over the
 * direct DataChannel only, so recording+sending requires both peers to be
 * online at the same time (relays cannot store recordings). Recorded audio is
 * sent as a `file` message with an audio mime — the bubble renders a player.
 */
const recording = ref(false)
const voiceStarting = ref(false)
let chatClosed = false
const recSeconds = ref(0)
let recorder: MediaRecorder | null = null
let recChunks: Blob[] = []
let recStream: MediaStream | null = null
let recTimer: ReturnType<typeof setInterval> | null = null

const recClock = (s: number): string =>
  `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`

const startVoice = async (): Promise<void> => {
  if (recording.value || voiceStarting.value || busy.value || !canQueueAttachment()) return
  voiceStarting.value = true
  try {
    recStream = await navigator.mediaDevices.getUserMedia({ audio: true })
  } catch {
    toast.add({ title: t('errors.micDenied'), color: 'error' })
    return
  } finally {
    voiceStarting.value = false
  }
  if (chatClosed) {
    cancelVoice()
    return
  }
  try {
    recChunks = []
    const mime = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : ''
    recorder = new MediaRecorder(recStream, mime ? { mimeType: mime } : undefined)
    recorder.ondataavailable = (e) => {
      if (e.data.size) recChunks.push(e.data)
    }
    recorder.onstop = onVoiceRecorded
    recorder.start()
    recording.value = true
    recSeconds.value = 0
    recTimer = setInterval(() => {
      recSeconds.value += 1
    }, 1000)
  } catch (e) {
    cancelVoice()
    toast.add({ title: t('errors.generic', { e: String(e) }), color: 'error' })
  }
}

/** stop WITHOUT sending (trash button): handlers off first, nothing enqueued */
const cancelVoice = (): void => {
  if (recTimer) clearInterval(recTimer)
  recTimer = null
  recChunks = []
  const rec = recorder
  recorder = null
  recording.value = false
  // Detach BEFORE stop: `MediaRecorder.stop()` fires one last `dataavailable`
  // (+ `onstop`), so stopping with the handlers attached refilled the buffer and
  // SENT the recording the user had just discarded. `cancelRecording` drops both
  // handlers first, so the send path is unreachable (core/voice-recorder.ts).
  cancelRecording(rec)
  recStream?.getTracks().forEach((t) => t.stop())
  recStream = null
}

/** stop and send (send button): assemble + reuse the file pipeline */
const stopVoice = (): void => {
  if (recTimer) clearInterval(recTimer)
  recTimer = null
  stopRecording(recorder) // no-op when it is already inactive (stop() would throw)
}

const onVoiceRecorded = async (): Promise<void> => {
  const chunks = recChunks
  const stream = recStream
  recChunks = []
  recStream = null
  recording.value = false
  stream?.getTracks().forEach((t) => t.stop())
  const mime = recorder?.mimeType || chunks[0]?.type || 'audio/webm'
  const blob = new Blob(chunks, { type: mime })
  recorder = null
  if (!blob.size) return
  if (blob.size > MAX_FILE_BYTES) {
    toast.add({ title: t('files.tooBig', { max: t('files.maxLabel') }), color: 'error' })
    return
  }
  const m = getMessenger()
  if (!m) return
  try {
    const messageId = await m.sendFileMessage(chatId.value, blob, {
      name: `voice-${new Date().toISOString().slice(0, 10)}.${mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm'}`,
      mime,
    })
    if (messageId) transfers.value = { ...transfers.value, [messageId]: { progress: 0, state: 'waiting' } }
  } catch (e) {
    toast.add({ title: t('errors.generic', { e: String(e) }), color: 'error' })
  }
}

/* ------------------------------ misc actions ------------------------------ */
const retry = async (m: ChatMessageRow) => {
  await getMessenger()?.outbox?.retryFailed(m.id)
  await getMessenger()?.outbox?.process()
  if (m.kind && m.kind !== 'text') delete transfers.value[m.id]
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.add({ title: t('common.copied'), color: 'neutral' })
    return true
  } catch {
    toast.add({ title: t('msg.copyFailed'), color: 'warning' })
    return false
  }
}

const selection = reactive(new Set<string>())
const selected = computed(() => messages.value.filter(m => selection.has(m.id)))
watch(messages, rows => {
  if (!selection.size) return
  const ids = new Set(rows.map(m => m.id))
  for (const id of selection) if (!ids.has(id)) selection.delete(id)
})
function toggleSelected(id: string) {
  if (!selection.delete(id)) selection.add(id)
}
function selectClick(event: MouseEvent, id: string) {
  if (!selection.size) return
  event.preventDefault()
  event.stopPropagation()
  toggleSelected(id)
}
onKeyStroke('Escape', () => selection.clear())
async function copySelected() {
  const text = selected.value.map(m => m.body).filter(Boolean).join('\n')
  if (text && await copyText(text)) selection.clear()
}
async function deleteSelected() {
  const rows = selected.value
  if (!confirm(t('msg.confirmSelected', { n: rows.length }))) return
  for (const row of rows) await chats.removeMessage(row.chatId, row.id)
  selection.clear()
}

const onExpiry = async (seconds: number) => {
  await contacts.setDisappearing(chatId.value, seconds)
  timerOpen.value = false
}

const disappearLabel = computed(() => {
  const secs = (friend.value?.expireAfter ?? 0)
  if (!secs) return t('chats.expireOff')
  const o = DISAPPEARING_OPTIONS.find((x) => x.value === secs)
  return o?.label ?? String(secs)
})

const exportChat = (json: boolean) => {
  const rows = messages.value.map((m) => ({
    ts: new Date(m.ts).toISOString(),
    from: m.direction === 'out' ? 'me' : friend.value?.nickname || friend.value?.name || m.from,
    body: m.body || (m.kind === 'image' ? t('msg.photo') : m.kind === 'video' ? t('msg.video') : m.fileMeta?.name || t('msg.fileLabel')),
  }))
  const text = json ? JSON.stringify(rows, null, 2) : rows.map((r) => `[${r.ts}] ${r.from}: ${r.body}`).join('\n')
  const blob = new Blob([text], { type: json ? 'application/json' : 'text/plain' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `telepatty-chat-${chatId.value.slice(0, 8)}.${json ? 'json' : 'txt'}`
  a.click()
  URL.revokeObjectURL(a.href)
}

const deleteChat = async () => {
  if (!confirm(t('chats.deleteChatConfirm'))) return
  // `chats.deleteChat` (not removeConvo): it also clears the ephemeral per-chat
  // state (typing flag, open-chat marker) for a thread that no longer exists
  await chats.deleteChat(chatId.value)
  toast.add({ title: t('chats.localOnly'), color: 'neutral' })
  void router.replace('/')
}

const clearHistory = async () => {
  if (!confirm(t('chats.clearConfirm'))) return
  await chats.clearHistory(chatId.value)
  messages.value = markRaw([])
}

const directConnected = computed(() => ui.directPeers.includes(chatId.value))
watch(directConnected, (open) => {
  if (open) restoreDownloads(messages.value)
})
const presenceNow = ref(Date.now())
const checkingSince = ref(0)
const peerOnline = computed(() => directConnected.value || (ui.peerOnlineUntil[chatId.value] ?? 0) > presenceNow.value)
const peerStatusLabel = computed(() => {
  if (peerOnline.value) return t('chats.online')
  if (!ui.online) return t('chats.presenceNoNetwork')
  if (ui.transportStatus !== 'connected') return t('chats.presenceChecking')
  if (checkingSince.value && presenceNow.value - checkingSince.value >= 9_000) return t('chats.presenceUnreachable')
  return t('chats.presenceChecking')
})

let presenceTimer: ReturnType<typeof setInterval> | null = null
function presenceCheck(): void {
  if (document.hidden) return
  presenceNow.value = Date.now()
  if (!ui.online || ui.transportStatus !== 'connected' || !friend.value) return
  if (!checkingSince.value) checkingSince.value = presenceNow.value
  getMessenger()?.webrtc?.checkPeer(chatId.value)
}
watch(() => ui.transportStatus, presenceCheck)

async function refreshMessage(id: string): Promise<void> {
  const row = await getDb().messages.get(id)
  if (!row) return
  messages.value = markRaw(messages.value.map((m) => (m.id === row.id ? row : m)))
}

const replyBarExcerpt = computed(() => excerptOf(replyTo.value))
const replyBarName = computed(() => {
  const r = replyTo.value
  if (!r) return ''
  return r.direction === 'out' ? t('chats.you') : contacts.displayName(r.from)
})

const transferOf = (m: ChatMessageRow) => transfers.value[m.id]
const onDownload = (m: ChatMessageRow) => {
  const messenger = getMessenger()
  if (!directConnected.value) {
    transfers.value[m.id] = { progress: 0, state: 'waiting' }
  }
  void messenger?.requestFileDownload(m.id)
}
const onCancelFile = (m: ChatMessageRow) => void getMessenger()?.cancelFileTransfer(m.id)


onMounted(() => {
  if (!friend.value) {
    // The peer is not a contact (anymore): either we blocked them (their traffic
    // is dropped silently — see chats.blockedNotice) or they were removed and
    // this chat no longer exists. "Invalid invite" was simply wrong here.
    toast.add({
      title: contacts.blockedPks.has(chatId.value) ? t('chats.blockedNotice') : t('chats.unavailable'),
      color: 'error',
    })
    void router.replace('/')
    return
  }
  chats.openChat(chatId.value)
  busOffs.push(
    onBus('message', upsertWindow),
    onBus('message-state', patchState),
    onBus('message-removed', (payload) => {
      if (payload.chatId === chatId.value) messages.value = markRaw(messages.value.filter((m) => m.id !== payload.id))
    }),
    onBus('read', (payload) => {
      if (payload.chatId !== chatId.value) return
      const set = new Set(payload.ids)
      messages.value = markRaw(messages.value.map((m) => (set.has(m.id) ? { ...m, state: 'read' } : m)))
    }),
    // file-transfer progress, straight from the pipeline
    onBus('file-done', (p: { chatId: string; messageId: string; direction?: string }) => {
      if (p.chatId !== chatId.value) return
      const next = { ...transfers.value }
      delete next[p.messageId]
      transfers.value = next
      void refreshMessage(p.messageId)
    }),
    onBus('file-progress', (p: { chatId: string; messageId: string; progress: number; direction?: string }) => {
      if (p.chatId !== chatId.value) return
      // SENDER completion: the sender's own bubble used to stay stuck on the
      // progress line forever, because the final progress=1 event only updated
      // `transfers` while the message row (and its fileId) was never refreshed
      // — the bubble kept rendering "no file" until a manual reload.
      if (p.progress >= 1) {
        void refreshMessage(p.messageId)
        const next = { ...transfers.value }
        delete next[p.messageId]
        transfers.value = next
        return
      }
      transfers.value = { ...transfers.value, [p.messageId]: { progress: p.progress, state: 'transferring' } }
    }),
    onBus('file-failed', (p: { chatId: string; messageId: string; reason: string }) => {
      if (p.chatId !== chatId.value) return
      transfers.value = { ...transfers.value, [p.messageId]: { progress: 0, state: 'failed' } }
      toast.add({ title: t('files.failed'), description: p.reason === 'connection-timeout' ? t('files.connectionTimeout') : p.reason, color: 'error' })
    }),
  )
  void loadInitial()
  presenceCheck()
  presenceTimer = setInterval(presenceCheck, 3_000)
  document.addEventListener('visibilitychange', presenceCheck)
  window.addEventListener('focus', refocusIfVisible)
  document.addEventListener('visibilitychange', refocusIfVisible)
})

onBeforeUnmount(() => {
  chatClosed = true
  cancelAnimationFrame(openingFrame)
  clearStaged()
  chats.closeChat(chatId.value)
  cancelVoice()
  for (const off of busOffs) off()
  messages.value = markRaw([])
  if (presenceTimer) clearInterval(presenceTimer)
  presenceTimer = null
  document.removeEventListener('visibilitychange', presenceCheck)
  window.removeEventListener('focus', refocusIfVisible)
  document.removeEventListener('visibilitychange', refocusIfVisible)
})

/* tab title: the PEER's name — «نام مخاطب — Telepatty» (chat list until it loads) */
usePageTitle(() => contacts.displayName(chatId.value) || t('chats.title'))
</script>

<template>
  <div
    class="flex-1 flex flex-col min-h-0 relative"
    @dragenter="onDragEnter"
    @dragover="onDragOver"
    @dragleave="onDragLeave"
    @drop="onDrop"
  >
    <div v-if="dragDepth > 0" class="absolute inset-0 z-40 border-2 border-dashed border-(--tp-accent) bg-(--tp-accent)/5 flex items-center justify-center pointer-events-none">
      <p class="tp-mono text-sm text-(--tp-accent)">{{ t('files.dropHere') }}</p>
    </div>

    <div class="tp-chat-header flex items-center gap-2 p-2 border-b border-(--tp-border)">
      <UButton icon="i-lucide-arrow-left" to="/" variant="ghost" size="sm" :aria-label="t('nav.back')" class="rtl:rotate-180 lg:hidden" />
      <button class="flex items-center gap-2 min-w-0" @click="contactOpen = true">
        <Avatar :pk="chatId" :name="contacts.displayName(chatId)" :size="36" />
        <div class="min-w-0 text-start">
          <p class="font-semibold truncate text-sm">{{ contacts.displayName(chatId) }}</p>
          <p class="flex items-center gap-1.5 text-xs" :class="peerOnline ? 'text-primary' : 'text-muted'">
            <span v-if="peerOnline" class="size-1.5 rounded-full bg-(--tp-accent)" aria-hidden="true" />
            {{ typing ? t('chats.typing') : peerStatusLabel }}
          </p>
        </div>
      </button>
      <UBadge v-if="disappearLabel !== t('chats.expireOff')" size="sm" variant="subtle" class="tp-mono">
        {{ disappearLabel }}
      </UBadge>
      <div class="flex-1" />
      <UButton icon="i-lucide-more-vertical" variant="ghost" size="sm" aria-label="menu" @click="contactOpen = true" />
    </div>

    <div v-if="selection.size" class="flex shrink-0 items-center gap-2 px-3 py-2 bg-(--tp-panel)">
      <UButton icon="i-lucide-x" variant="ghost" :aria-label="t('common.cancel')" @click="selection.clear()" />
      <span class="flex-1 text-sm">{{ t('msg.selected', { n: selection.size }) }}</span>
      <UButton v-if="selected.length === 1" icon="i-lucide-reply" variant="soft" :aria-label="t('msg.reply')" @click="replyTo = selected[0] ?? null; selection.clear()" />
      <UButton icon="i-lucide-copy" variant="soft" :disabled="!selected.some(m => m.body)" :aria-label="t('msg.copyText')" @click="copySelected" />
      <UButton icon="i-lucide-trash-2" variant="soft" color="error" :aria-label="t('msg.deleteForMe')" @click="deleteSelected" />
    </div>
    <div v-if="chats.archivedIds.has(chatId)" class="text-center px-3 pt-2 shrink-0">
      <UButton size="sm" variant="soft" icon="i-lucide-archive-restore"
        :label="t('friends.unarchive')" @click="contacts.setArchived(chatId, false)" />
    </div>

    <div class="relative flex flex-1 min-h-0 flex-col">
    <div
      ref="listEl"
      class="message-scroll flex-1 overflow-y-auto min-h-0 px-3 py-2 flex flex-col"
      :aria-busy="loadingInitial || loadingOlder"
      @scroll="onListScroll"
      @wheel.passive="releasePosition"
      @touchmove.passive="releasePosition"
      @pointerdown.self="releasePosition"
      @keydown="releasePosition"
      @click.self="focusComposer"
    >
      <div ref="messageStack" class="flex flex-col flex-auto shrink-0 min-w-0" @click.self="focusComposer">
      <ActivityLoader v-if="loadingInitial && !messages.length" class="flex-1" />
      <UButton v-else-if="loadFailed" class="m-auto" variant="soft" icon="i-lucide-refresh-cw" :label="t('common.retry')" @click="loadInitial" />
      <ActivityLoader v-else-if="loadingOlder" class="h-7 shrink-0" />
      <UButton v-else-if="hasMore" class="self-center h-7 shrink-0" variant="ghost" size="xs" icon="i-lucide-arrow-up" @click="loadOlder" />
      <template v-for="g in grouped" :key="g.day">
        <div class="text-center my-2">
          <span class="tp-mono text-xs text-dimmed tp-panel px-2 py-1">{{ g.day }}</span>
        </div>
        <template v-for="m in g.items" :key="m.id">
          <div v-if="m.id === firstUnreadId" data-unread-start class="text-center my-2">
            <span class="tp-mono text-[10px] text-(--tp-accent) tp-panel px-2 py-1">{{ t('msg.unreadDivider') }}</span>
          </div>
          <div v-message-motion :id="`msg-${m.id}`" class="py-0.5 rounded-lg transition-colors duration-700" @click.capture="selectClick($event, m.id)" :class="selection.has(m.id) ? 'bg-(--tp-accent)/25 ring-1 ring-inset ring-(--tp-accent)' : m.id === highlightId ? 'bg-(--tp-accent)/15' : ''">
            <MessageBubble
              :msg="m"
              :name="contacts.displayName(chatId)"
              :reply="replyPreview(m.replyTo)"
              :transfer="transferOf(m)"
              @select="toggleSelected(m.id)"
              @reply="selection.clear(); replyTo = m"
              @copy="copyText(m.body)"
              @delete="chats.removeMessage(chatId, m.id)"
              @retry="retry(m)"
              @jump="jumpToReply(m.replyTo)"
              @open-image="(src, credit) => (lightbox = { src, credit })"
              @download="onDownload(m)"
              @cancel-file="onCancelFile(m)"
            />
          </div>
        </template>
      </template>
      <div v-if="typing" class="tp-mono text-xs text-(--tp-accent) ps-2">{{ t('chats.typing') }}</div>
      </div>
    </div>
    </div>

    <div ref="composeDock" class="compose-dock relative shrink-0">
      <UButton
        v-if="newMessageCount"
        class="absolute -top-11 end-3 shadow"
        size="xs"
        color="primary"
        icon="i-lucide-arrow-down"
        :label="String(newMessageCount)"
        @click="scrollToBottom(true)"
      />
      <div v-if="friend" class="tp-compose-surface">
        <!-- reply bar: sender + excerpt + cancel -->
        <div v-if="replyTo" class="tp-compose-reply flex items-center gap-2 text-xs border-s-2 border-(--tp-accent) px-2 py-1.5">
          <UIcon name="i-lucide-reply" />
          <span class="tp-mono text-[10px] text-(--tp-accent) shrink-0">{{ replyBarName }}</span>
          <span class="truncate flex-1">{{ replyBarExcerpt }}</span>
          <UButton icon="i-lucide-x" size="xs" variant="ghost" :aria-label="t('common.cancel')" @click="replyTo = null" />
        </div>
        <div v-if="contacts.blockedPks.has(chatId)" class="text-center text-xs text-error tp-mono py-2">{{ t('chats.blockedNotice') }}</div>
        <div v-else class="relative">
          <div v-if="recording" class="tp-compose-row tp-recording">
            <button type="button" class="tp-compose-action text-error" :aria-label="t('common.delete')" @click="cancelVoice">
              <UIcon name="i-lucide-trash-2" class="size-5" />
            </button>
            <div class="flex min-w-0 flex-1 items-center gap-2 text-sm self-center">
              <span class="size-2 shrink-0 rounded-full bg-error animate-pulse" aria-hidden="true" />
              <span class="tp-mono shrink-0">{{ recClock(recSeconds) }}</span>
              <span class="truncate text-muted">{{ t('msg.recording') }}</span>
            </div>
            <button type="button" class="tp-compose-action tp-compose-send" :aria-label="t('common.send')" @click="stopVoice">
              <UIcon name="i-lucide-send" class="size-5 rtl:-scale-x-100" />
            </button>
          </div>
          <form v-else ref="composerEl" class="tp-compose-row" @click.self="resolveComposer()?.focus()" @submit.prevent="send" @keydown.esc="pickerOpen = false">
            <button type="button" class="tp-compose-action" :aria-label="t('files.attach')" :title="t('files.attach')" @click="pickFiles">
              <UIcon name="i-lucide-paperclip" class="size-6" />
            </button>
            <div class="tp-compose-field" @click.self="resolveComposer()?.focus()">
              <UTextarea
                v-model="input"
                :placeholder="t('msg.placeholder')"
                :aria-label="t('msg.placeholder')"
                variant="none"
                autoresize
                :rows="1"
                :maxrows="6"
                enterkeyhint="enter"
                :maxlength="MAX_DRAFT_LENGTH"
                :dir="inputDir"
                class="min-w-0 flex-1 self-center"
                :ui="{ base: 'resize-none rounded-none border-0 shadow-none px-1 py-2 text-base leading-6' }"
                @keydown="onComposerKeydown"
                @paste="onPaste"
              />
              <button
                ref="pickerButton"
                type="button"
                class="tp-compose-action"
                :aria-label="t('picker.title')"
                :title="t('picker.title')"
                :aria-expanded="pickerOpen"
                aria-controls="chat-media-picker"
                @click="pickerOpen = !pickerOpen"
              >
                <UIcon name="i-lucide-smile" class="size-6" />
              </button>
            </div>
            <button v-if="input.trim()" type="submit" class="tp-compose-action tp-compose-send" :disabled="busy" :aria-label="t('common.send')">
              <UIcon name="i-lucide-send" class="size-5 rtl:-scale-x-100" />
            </button>
            <button v-else type="button" class="tp-compose-action" :disabled="voiceStarting" :aria-label="t('msg.voice')" :title="t('msg.voice')" @click="startVoice">
              <UIcon name="i-lucide-mic" class="size-6" />
            </button>
          </form>
          <div
            v-if="pickerOpen"
            id="chat-media-picker"
            ref="pickerPanel"
            class="tp-compose-panel"
            @keydown.esc.stop="pickerOpen = false; pickerButton?.focus()"
          >
            <ChatMediaPicker @emoji="insertEmoji" @gif="sendGif" @giphy="sendGiphy" />
          </div>
        </div>
        <input ref="fileInput" type="file" multiple class="hidden" @change="onFilePick">
      </div>
    </div>

    <!-- staged files preview + caption -->
    <UModal v-model:open="stageOpen" :title="t('files.previewTitle')" :dismissible="!sendingFiles"
      :ui="{ content: 'max-w-md rounded-[16px]!', header: 'min-h-14', body: 'sm:p-5', footer: 'sm:p-4' }">
      <template #body>
        <div class="stage">
          <div v-for="s in staged" :key="s.file.name + s.file.size" class="stage-item">
            <img v-if="s.preview" :src="s.preview" :alt="s.file.name">
            <div class="flex items-center gap-3 min-w-0">
              <span class="file-symbol"><UIcon :name="s.preview ? 'i-lucide-image' : s.file.type.startsWith('video/') ? 'i-lucide-film' : 'i-lucide-file'" /></span>
              <div class="min-w-0 flex-1">
                <bdi class="block font-semibold truncate">{{ s.file.name }}</bdi>
                <div class="text-xs text-muted mt-1"><bdi dir="ltr">{{ fmt.digits(formatBytes(s.file.size)) }}</bdi> · {{ t('files.maxHint') }}</div>
              </div>
              <UButton icon="i-lucide-x" color="neutral" variant="soft" :disabled="sendingFiles" :aria-label="t('common.delete')" @click="removeStaged(s)" />
            </div>
          </div>
          <UTextarea v-if="staged.length === 1" v-model="stageCaption" size="lg" class="w-full" :ui="{ base: 'rounded-[10px]! text-base' }"
            :placeholder="t('files.caption')" :aria-label="t('files.caption')" autoresize :rows="2" :maxrows="4" />
          <template v-if="canResize">
            <USwitch v-model="original" :disabled="sendingFiles" :label="t('files.sendOriginal')"
              :description="t(original ? 'files.originalNote' : 'files.reencodeNote')" />
          </template>
          <p v-if="!directConnected" class="transfer-note"><UIcon name="i-lucide-clock" class="shrink-0 size-5" />{{ t('files.transferHint') }}</p>
        </div>
      </template>
      <template #footer>
        <div class="stage-actions">
          <UButton size="lg" block icon="i-lucide-send" :label="t('common.send')" :loading="sendingFiles" @click="sendStaged(!!canResize && original)" />
          <UButton size="lg" block :label="t('common.cancel')" color="neutral" variant="soft" :disabled="sendingFiles" @click="stageOpen = false" />
        </div>
      </template>
    </UModal>

    <Lightbox v-if="lightbox" :items="[lightbox]" :index="0" @close="lightbox = null" />

    <USlideover v-model:open="contactOpen" :title="t('friends.details')" :ui="{ content: 'bg-(--tp-bg)', body: 'p-4 sm:p-5' }">
      <template #body>
        <ContactActions
          :chat-id="chatId"
          @close="contactOpen = false"
          @export-text="exportChat(false)"
          @export-json="exportChat(true)"
          @delete-chat="deleteChat"
          @clear-history="clearHistory"
        />
      </template>
    </USlideover>

    <UModal v-model:open="timerOpen" :title="t('chats.disappearingTitle')">
      <template #body>
        <p class="text-xs text-dimmed mb-2">{{ t('settings.relays.hint') }}</p>
        <div class="flex flex-col gap-1">
          <UButton
            v-for="o in DISAPPEARING_OPTIONS"
            :key="o.value"
            :label="o.label === 'off' ? t('chats.expireOff') : o.label"
            :variant="Number(friend?.expireAfter ?? 0) === o.value ? 'soft' : 'ghost'"
            :color="Number(friend?.expireAfter ?? 0) === o.value ? 'primary' : 'neutral'"
            class="justify-start"
            @click="onExpiry(o.value)"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>

<style scoped>
.stage {display:grid;gap:1rem;grid-template-columns:minmax(0,1fr)}
.stage-item {
  padding:14px;border-radius:12px;
  border:1px solid color-mix(in srgb,var(--tp-accent) 22%,var(--tp-border));
  background:radial-gradient(ellipse at top,color-mix(in srgb,var(--tp-accent) 14%,transparent),transparent 90%),var(--tp-panel);
}
.stage-item img {width:100%;max-height:28dvh;object-fit:contain;border-radius:8px;margin-bottom:12px}
.file-symbol {display:grid;place-items:center;width:42px;height:42px;border-radius:9px;font-size:22px;color:var(--tp-accent);background:color-mix(in srgb,var(--tp-accent) 13%,transparent)}
.transfer-note {display:flex;gap:10px;align-items:center;font-size:.87rem;line-height:1.65;color:var(--ui-text-muted)}
.transfer-note span {color:var(--tp-accent)}
.stage-actions {width:100%;display:grid;grid-template-columns:1.6fr 1fr;gap:10px}
.stage-actions :deep(button) {border-radius:9px;min-height:44px}

.tp-chat-header {
  background: color-mix(in srgb, var(--tp-panel) 78%, transparent);
  -webkit-backdrop-filter: blur(18px);
  backdrop-filter: blur(18px);
}

.tp-compose-surface {
  position: relative;
  padding: 0.25rem 0.375rem max(0.25rem, env(safe-area-inset-bottom));
}

.tp-compose-surface::before {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: color-mix(in srgb, var(--tp-panel) 78%, transparent);
  -webkit-backdrop-filter: blur(20px) saturate(135%);
  backdrop-filter: blur(20px) saturate(135%);
}

.tp-compose-field {
  display: contents;
}

.tp-compose-surface > div {
  position: relative;
}

.tp-compose-row :deep(textarea),
.tp-compose-row :deep(textarea:focus),
.tp-compose-row :deep(textarea:focus-visible) {
  background: transparent;
  border: 0;
  box-shadow: none;
  outline: none;
  caret-color: currentColor;
}

.tp-compose-row {
  display: flex;
  min-height: 44px;
  align-items: flex-end;
  gap: 0.125rem;
}

.tp-compose-action {
  display: grid;
  width: 44px;
  min-height: 44px;
  flex: none;
  place-items: center;
  border-radius: 0.55rem;
  color: var(--ui-text-muted);
  transition: background-color 140ms, color 140ms;
}

.tp-compose-action:hover,
.tp-compose-action[aria-expanded="true"] {
  background: color-mix(in srgb, var(--tp-accent) 9%, transparent);
  color: var(--ui-text);
}

.tp-compose-action:focus-visible {
  outline: 2px solid var(--tp-accent);
  outline-offset: -2px;
}

.tp-compose-action:disabled {
  opacity: 0.45;
}

.tp-compose-send,
.tp-compose-send:hover {
  color: var(--tp-accent);
}

.tp-compose-panel {
  position: absolute;
  z-index: 25;
  inset-inline-end: 0.25rem;
  inset-block-end: calc(100% + 0.5rem);
  width: min(25rem, calc(100% - 0.5rem));
}

@media (width < 48rem) {
  .compose-dock {
    position: absolute;
    inset: auto 0 0;
    z-index: 20;
  }
  .message-scroll {
    padding-bottom: calc(var(--dock-height, 60px) + 8px);
    scroll-padding-bottom: calc(var(--dock-height, 60px) + 8px);
  }
  .tp-compose-surface {
    padding: 6px max(10px, env(safe-area-inset-right)) max(8px, env(safe-area-inset-bottom)) max(10px, env(safe-area-inset-left));
  }

  .tp-compose-surface::before {
    background: linear-gradient(transparent, color-mix(in srgb,var(--tp-bg) 38%, transparent));
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }

  .tp-compose-row {
    gap: 7px;
    direction: ltr;
  }

  .tp-compose-field,
  .tp-compose-row > .tp-compose-action,
  .tp-compose-reply,
  .tp-recording {
    background: rgb(24 26 31 / 54%);
    color: white;
    box-shadow: inset 0 1px 1px rgb(255 255 255 / 24%), inset 0 0 0 1px rgb(255 255 255 / 10%), 0 2px 6px rgb(0 0 0 / 15%);
    -webkit-backdrop-filter: blur(5px) saturate(140%);
    backdrop-filter: blur(5px) saturate(140%);
    border-radius: 23px;
  }

  .tp-compose-field {
    display: flex;
    flex: 1;
    align-items: flex-end;
    min-width: 0;
    min-height: 46px;
    padding-inline-start: 10px;
  }

  .tp-compose-field :deep(textarea) {
    color: white;
    scrollbar-width: none;
    padding-block: 10px;
  }

  .tp-compose-field :deep(textarea::placeholder),
  .tp-compose-field .tp-compose-action {
    color: rgb(255 255 255 / 70%);
  }

  .tp-compose-action {
    width: 46px;
    min-height: 46px;
    border-radius: 50%;
  }

  .tp-compose-row > .tp-compose-send {
    background: color-mix(in srgb, var(--tp-accent) 45%, #12202e);
    color: white;
  }

  .tp-compose-reply {
    margin-bottom: 6px;
    border-radius: 14px;
  }

  .tp-recording .text-muted {
    color: white;
  }

  .tp-recording > .tp-compose-action:first-child {
    color: #ff9a9a;
  }
}
</style>
