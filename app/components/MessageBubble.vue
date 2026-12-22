<script setup lang="ts">
import type { ChatMessageRow } from '~~/core/db'
import { BUBBLE_LAYOUT_DIR, bubbleSideClasses } from '~~/core/rtl'
import { SwipeTracker, vibrateReply } from '~~/core/swipe-reply'
import { formatBytes } from '~~/core/files'
import { gifDetails, giphyIdFromLink } from '../services/gifs'
import { useFileUrl } from '../composables/useFileUrl'

const props = defineProps<{
  msg: ChatMessageRow
  name?: string
  reply?: ChatMessageRow | null
  /** live transfer state for file messages (from the bus) */
  transfer?: { progress: number; state: 'waiting' | 'transferring' | 'failed' }
}>()
const emit = defineEmits<{
  (e: 'reply'): void
  (e: 'copy'): void
  (e: 'delete'): void
  (e: 'retry'): void
  (e: 'jump'): void
  (e: 'open-image', src: string, credit?: string): void
  (e: 'download'): void
  (e: 'cancel-file'): void
}>()

const settings = useSettingsStore()
const { t } = useI18n()
const fmt = useFormat()

const mine = computed(() => props.msg.direction === 'out')
/** ONE place defines the physical side of bubbles (Telegram-like, both directions). */
const side = computed(() => bubbleSideClasses(mine.value))

const kind = computed(() => props.msg.kind ?? 'text')
const giphyId = computed(() => kind.value === 'text' && props.msg.body.startsWith('https://') ? giphyIdFromLink(props.msg.body) : undefined)
const failedPreview = ref<string>()
const fileMeta = computed(() => props.msg.fileMeta)
const isGif = computed(() => fileMeta.value?.mime === 'image/gif')
const gif = computed(() => isGif.value ? gifDetails(props.msg.body, fileMeta.value?.gifCredit) : null)
const caption = computed(() => gif.value?.caption ?? props.msg.body)
/** object URL + mime/size/name + the content-sniff verdict (ONE Dexie read) */
const file = useFileUrl(() => props.msg.fileId)
/** an "image" is only rendered as one after a content-sniff of the stored bytes */
const isRenderableImage = computed(() => kind.value === 'image' && !!file.url.value && file.isImage.value)

/** the attachment row: a quiet label until the bytes are local, then a download */
function onFileCardClick(e: MouseEvent): void {
  if (!file.url.value) e.preventDefault() // not downloaded yet — the button row below handles it
}
/** icon for the attachment row (an image that failed the sniff becomes a file) */
const fileIcon = computed(() =>
  kind.value === 'image' ? 'i-lucide-image' : kind.value === 'video' ? 'i-lucide-video' : 'i-lucide-file',
)

const replyName = computed(() => {
  const author = props.reply?.from ?? props.msg.replyFrom
  if (author === props.msg.chatId) return props.name || t('msg.reply')
  return author && author === (mine.value ? props.msg.from : props.msg.to) ? t('chats.you') : t('msg.reply')
})
const replyExcerpt = computed(() => props.msg.replyExcerpt || props.reply?.body || t('msg.replyUnavailable'))

const attachmentKindLabel = computed(() =>
  kind.value === 'image' ? t('msg.photo') : kind.value === 'video' ? t('msg.video') : t('msg.fileLabel'),
)

const items = computed(() => [
  [
    { icon: 'i-lucide-reply', label: t('msg.reply'), onSelect: () => emit('reply') },
    { icon: 'i-lucide-copy', label: t('msg.copyText'), onSelect: () => emit('copy') },
    { icon: 'i-lucide-trash-2', label: t('msg.deleteForMe'), onSelect: () => emit('delete') },
  ],
])

/* ------------------------- swipe-left-to-reply ------------------------- */
const track = new SwipeTracker()
const swipeState = ref<{ active: boolean; dx: number; progress: number }>({ active: false, dx: 0, progress: 0 })
let pointerId: number | null = null

function onPointerDown(e: PointerEvent): void {
  if (e.pointerType !== 'touch') return
  onMenuPointerDown()
  pointerId = e.pointerId
  track.reset()
  track.onDown(e.clientX, e.clientY)
}
function onPointerMove(e: PointerEvent): void {
  if (pointerId !== e.pointerId) return
  const s = track.onMove(e.clientX, e.clientY)
  if (s.phase !== 'undecided') onMenuPointerUp()
  if (s.phase === 'vertical') {
    swipeState.value = { active: false, dx: 0, progress: 0 }
    return
  }
  if (s.phase === 'horizontal' || s.phase === 'triggered') {
    swipeState.value = { active: true, dx: s.dx, progress: s.progress }
  }
}
function onPointerUp(e: PointerEvent): void {
  if (pointerId !== e.pointerId) return
  onMenuPointerUp()
  pointerId = null
  const fired = track.onUp()
  if (fired) {
    vibrateReply()
    emit('reply')
  }
  swipeState.value = { active: false, dx: 0, progress: 0 } // spring back
}
function onPointerCancel(): void {
  onMenuPointerUp()
  pointerId = null
  track.reset()
  swipeState.value = { active: false, dx: 0, progress: 0 }
}

/* ---------------------------- long-press menu --------------------------- */
const menuOpen = ref(false)
let pressTimer: ReturnType<typeof setTimeout> | null = null
function onMenuPointerDown(): void {
  if (pressTimer) clearTimeout(pressTimer)
  pressTimer = setTimeout(() => {
    menuOpen.value = true
    vibrateReply(8)
  }, 450)
}
function onMenuPointerUp(): void {
  if (pressTimer) clearTimeout(pressTimer)
  pressTimer = null
}

onBeforeUnmount(onMenuPointerUp)

const bubbleStyle = computed(() => {
  // pan-y keeps native vertical scroll (and the iOS edge-swipe) alive; we only
  // observe horizontal movement for the reply gesture
  const base: Record<string, string> = { touchAction: 'pan-y' }
  if (swipeState.value.active) base.transform = `translateX(${swipeState.value.dx}px)`
  return base
})
const swipeOpacity = computed(() => (swipeState.value.active ? Math.min(1, swipeState.value.progress * 2) : 0))
const replyIconSide = computed(() => (mine.value ? 'end-0' : 'start-0'))
</script>


<template>
  <!-- physically locked subtree (see BUBBLE_LAYOUT_DIR): own bubble on the
       right, peer's on the left — identically in en and fa. The root carries a
       definite width (w-full max-w-85%) so bubbleSideClasses()' physical auto
       margin really resolves; the rows then pack on the physical axis. -->
  <div class="group flex flex-col w-full max-w-[85%]" :class="side" :dir="BUBBLE_LAYOUT_DIR">
    <div class="relative w-fit max-w-full" :class="mine ? 'self-end' : 'self-start'">
      <div class="flex items-center" :class="mine ? 'flex-row-reverse' : ''">
        <!-- reply icon that follows the swipe (Telegram-style) -->
        <UIcon
          name="i-lucide-reply"
          class="absolute size-4 text-(--tp-accent) transition-opacity shrink-0"
          :class="replyIconSide"
          :style="{ opacity: swipeOpacity }"
          aria-hidden="true"
        />
        <div
          class="max-w-full px-3 py-1.5 min-w-0 relative tp-bubble rounded-(--ui-radius)"
          :class="[
            isGif && !caption ? 'p-1!' : '',
            settings.appearance.bubbleStyle === 'classic' ? 'tp-panel' : '',
            mine ? 'tp-bubble-mine' : 'tp-bubble-theirs',
            swipeState.active ? '' : 'transition-transform duration-150',
          ]"
          :style="bubbleStyle"
          dir="auto"
          @pointerdown="onPointerDown"
          @pointermove="onPointerMove"
          @pointerup="onPointerUp"
          @pointercancel="onPointerCancel"
        >
          <!-- quoted block: tap to scroll to the original -->
          <button
            v-if="msg.replyTo"
            type="button"
            class="tp-bubble-reply mb-1.5 border-s-2 border-(--tp-accent) ps-2 pe-2 py-1 rounded-sm bg-(--tp-accent)/8 text-xs text-start w-full"
            :title="t('msg.jumpToReply')"
            @click.stop="emit('jump')"
          >
            <p class="tp-mono text-[10px] text-(--tp-accent) truncate">{{ replyName }}</p>
            <p class="truncate text-dimmed">{{ replyExcerpt }}</p>
          </button>

          <!-- IMAGE: blob URL only, sniffed before rendering; SVG/HTML → file card -->
          <img
            v-if="isRenderableImage"
            :src="file.url.value ?? undefined"
            :alt="fileMeta?.name ?? t('msg.photo')"
            class="rounded-md max-w-full max-h-64 w-auto cursor-zoom-in"
            loading="lazy"
            @click.stop="file.url.value && emit('open-image', file.url.value, gif?.credit)"
          >
          <!-- VIDEO: controls, never autoplay with sound -->
          <video
            v-else-if="kind === 'video' && file.url.value"
            :src="file.url.value"
            class="rounded-md max-h-64 w-auto"
            controls
            preload="metadata"
            playsinline
          />

          <!-- VOICE/AUDIO: inline player (voice notes arrive as audio/* files) -->
          <audio
            v-else-if="file.mime.value.startsWith('audio/') && file.url.value"
            :src="file.url.value"
            class="h-9 max-w-full"
            controls
            preload="metadata"
          />

          <!-- ATTACHMENT (a file, or an image whose bytes failed the sniff): a real
               row with the name + size. It downloads the stored blob once the bytes
               are local; before that it still shows the honest name from the
               envelope, so an attachment message is never an empty bubble. -->
          <a
            v-if="kind !== 'text' && !isRenderableImage && !(kind === 'video' && file.url.value) && !file.mime.value.startsWith('audio/')"
            :href="file.url.value || undefined"
            :download="file.url.value ? file.name.value || fileMeta?.name || '' : undefined"
            class="mt-1 flex items-center gap-2 min-w-0 max-w-full rounded-md border border-(--tp-border) bg-(--tp-bg)/50 px-2 py-1.5"
            :class="file.url.value ? 'cursor-pointer hover:border-(--tp-accent)' : ''"
            @click="onFileCardClick"
          >
            <UIcon :name="fileIcon" class="size-4 shrink-0 text-(--tp-accent)" aria-hidden="true" />
            <span class="flex flex-col min-w-0">
              <span class="truncate text-(--tp-font-size)" dir="auto">{{ isGif ? t('picker.gif') : file.name.value || fileMeta?.name || attachmentKindLabel }}</span>
              <span class="tp-mono text-[10px] text-dimmed">{{ formatBytes(file.size.value || fileMeta?.size) }}</span>
            </span>
          </a>

          <!-- transfer progress / waiting / failed state for file messages -->
          <div v-if="kind !== 'text' && (transfer || !file.url.value)" class="mt-1 flex flex-col gap-1">
            <div v-if="transfer && transfer.state === 'transferring'" class="h-1 rounded-full bg-(--tp-border) overflow-hidden">
              <div class="h-full bg-(--tp-accent) transition-all" :style="{ width: `${Math.round(transfer.progress * 100)}%` }" />
            </div>
            <div class="flex items-center gap-2 justify-end">
              <span v-if="transfer?.state === 'waiting'" class="tp-mono text-[10px] text-dimmed">{{ t('files.waitingDirect') }}</span>
              <span v-else-if="transfer?.state === 'failed'" class="tp-mono text-[10px] text-error">{{ t('files.failed') }}</span>
              <UButton
                v-if="transfer?.state === 'failed' && mine"
                size="xs"
                variant="ghost"
                icon="i-lucide-refresh-cw"
                :aria-label="t('common.retry')"
                @click.stop="emit('retry')"
              />
              <UButton
                v-if="transfer?.state === 'transferring' && mine"
                size="xs"
                variant="ghost"
                icon="i-lucide-x"
                :aria-label="t('common.cancel')"
                @click.stop="emit('cancel-file')"
              />
              <UButton
                v-if="!mine && !file.url.value"
                size="xs"
                variant="soft"
                icon="i-lucide-download"
                :label="t('common.download')"
                @click.stop="emit('download')"
              />
            </div>
          </div>

          <div v-if="giphyId" class="flex flex-col items-start gap-1">
            <img v-if="failedPreview !== giphyId" :src="'https://media.giphy.com/media/' + giphyId + '/giphy.gif'"
              class="w-56 max-w-full rounded-lg" alt="GIPHY" loading="lazy" referrerpolicy="no-referrer"
              @error="failedPreview = giphyId" />
            <iframe v-else :src="'https://giphy.com/embed/' + giphyId"
              title="GIPHY" class="w-56 max-w-full aspect-square rounded-lg border-0" referrerpolicy="no-referrer"
              sandbox="allow-scripts allow-same-origin" loading="lazy" />
            <a :href="'https://giphy.com/gifs/' + giphyId" class="text-xs underline" target="_blank" rel="noopener noreferrer" @click.stop>GIPHY ↗</a>
          </div>
          <p v-else-if="msg.body && kind === 'text'" class="whitespace-pre-wrap break-words text-(--tp-font-size)">{{ msg.body }}</p>
          <p v-else-if="caption" class="whitespace-pre-wrap break-words text-(--tp-font-size) mt-1">{{ caption }}</p>
          <div dir="ltr" class="tp-message-meta flex items-center gap-1 justify-end mt-0.5">
            <span v-if="msg.expireAt" class="tp-mono text-[10px] text-dimmed" :title="t('msg.expireApplied')">
              <UIcon name="i-lucide-timer" class="size-3" />
            </span>
            <span class="tp-mono text-[10px] text-dimmed">{{ fmt.time(msg.ts) }}</span>
            <StatusTicks v-if="mine" :msg="msg" />
          </div>
          <div v-if="msg.state === 'failed' && kind === 'text'" class="flex justify-end mt-1">
            <UButton size="xs" color="error" variant="soft" :label="t('common.retry')" icon="i-lucide-refresh-cw" @click="$emit('retry')" />
          </div>
        </div>
      </div>
      <!-- hover controls (desktop); long-press opens the same menu on touch -->
      <div
        class="tp-panel absolute top-0 z-10 flex items-center gap-1 opacity-0 pointer-events-none focus-within:opacity-100 focus-within:pointer-events-auto tp-message-actions"
        :class="mine ? 'end-full flex-row-reverse' : 'start-full'"
      >
        <UButton size="xs" variant="ghost" icon="i-lucide-reply" :aria-label="t('msg.reply')" @click="$emit('reply')" />
        <UDropdownMenu v-model:open="menuOpen" :items="items">
          <UButton size="xs" variant="ghost" icon="i-lucide-more-horizontal" :aria-label="t('common.menu')" @pointerdown="onMenuPointerDown" @pointerup="onMenuPointerUp" @pointerleave="onMenuPointerUp" />
        </UDropdownMenu>
      </div>
    </div>
  </div>
</template>

