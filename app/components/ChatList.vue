<script setup lang="ts">
import ChatContextMenu from './ChatContextMenu.vue'
import { MAX_PINNED_CHATS } from '~~/core/conversations'

const props = defineProps<{ focusSearch?: boolean; inSidebar?: boolean }>()
const route = useRoute()
const effectEnabled = useVisualEffects()
const wide = useMediaQuery('(min-width: 1024px)')
const selectedChat = computed(() => route.params.id)
const search = ref<HTMLElement | null>(null)
const { focusNow } = useAutoFocus(() => search.value)
onMounted(() => {
  if (props.focusSearch) requestAnimationFrame(() => {
    if (search.value?.offsetParent) focusNow()
  })
})

const chats = useChatsStore()
const contacts = useContactsStore()
const { t } = useI18n()
const fmt = useFormat()
const toast = useToast()
const q = ref('')
const filters = ['all', 'unreadTab', 'pinnedTab'] as const
const filter = ref<typeof filters[number]>('all')
const unreadChats = computed(() => chats.visible.filter(row => row.unread > 0).length)

const filterBar = ref<HTMLElement | null>(null)
const highlight = ref<{ width: string; transform: string } | null>(null)
function positionHighlight() {
  const button = filterBar.value?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')
  highlight.value = button?.offsetWidth ? {
    width: button.offsetWidth + 'px',
    transform: `translateX(${button.offsetLeft}px)`,
  } : null
}
// Font loading, unread counts and sidebar resizing can change individual tab widths.
useResizeObserver(computed(() => Array.from(filterBar.value?.querySelectorAll('button') ?? [])), positionHighlight)
watch([filter, unreadChats, fmt.dir], positionHighlight, { flush: 'post' })
onMounted(positionHighlight)

/** Attachment previews show a localized label instead of (usually empty) text. */
const kindLabel = (kind?: 'image' | 'video' | 'file'): string =>
  kind === 'image' ? t('msg.photo') : kind === 'video' ? t('msg.video') : kind === 'file' ? t('msg.fileLabel') : ''

/**
 * Chat list renders ONLY what the conversations table already carries — the list
 * never touches the messages table (read `list` getter), so it stays O(chats) no
 * matter how many thousands of messages a thread holds.
 */
const rows = computed(() => {
  if (!chats.loaded) return []
  return chats.visible
    .filter(r => filter.value === 'all' || (filter.value === 'unreadTab' ? r.unread > 0 : r.pinned))
    .filter(r => r.name.toLowerCase().includes(q.value.trim().toLowerCase()))
    .map((r) => {
      const friend = contacts.friend(r.id)
      return {
        id: r.id,
        name: r.name,
        pinned: r.pinned,
        kind: r.lastKind,
        friend,
        preview: r.lastKind ? kindLabel(r.lastKind) : r.preview,
        time: r.activityAt ? fmt.time(r.activityAt) : '',
        unread: r.unread,
        typing: (chats.typing[r.id] ?? 0) > Date.now(),
        blocked: contacts.blockedPks.has(r.id),
        muted: r.muted,
        verified: friend?.verified === true,
        lastStatus: r.lastStatus,
        lastDirection: r.lastDirection,
      }
    })
})

/* --------------------- context menu: secondary click / long-press --------------------- */
const menu = ref<{ x: number; y: number; chatId: string; pinned: boolean } | null>(null)

const openMenuAt = (chatId: string, pinned: boolean, x: number, y: number): void => {
  menu.value = { x, y, chatId, pinned }
}

/** desktop: the `contextmenu` event (secondary click) opens Pin/Unpin */
const onContextMenu = (e: MouseEvent, chatId: string, pinned: boolean): void => {
  e.preventDefault()
  openMenuAt(chatId, pinned, e.clientX, e.clientY)
}

/** mobile: LONG-PRESS (≥500 ms, without dragging) opens the same menu */
const LONG_PRESS_MS = 500
let pressTimer: ReturnType<typeof setTimeout> | null = null
let pressStart: { x: number; y: number } | null = null

const onPressStart = (e: PointerEvent, chatId: string, pinned: boolean): void => {
  if (e.pointerType === 'mouse') return // desktop uses the contextmenu event
  pressStart = { x: e.clientX, y: e.clientY }
  pressTimer = setTimeout(() => {
    if (pressStart) openMenuAt(chatId, pinned, pressStart.x, pressStart.y)
    pressTimer = null
  }, LONG_PRESS_MS)
}
const onPressMove = (e: PointerEvent): void => {
  // a real drag cancels the long-press (scrolling, swipe)
  if (!pressTimer || !pressStart) return
  if (Math.abs(e.clientX - pressStart.x) > 10 || Math.abs(e.clientY - pressStart.y) > 10) cancelPress()
}
const cancelPress = (): void => {
  if (pressTimer) clearTimeout(pressTimer)
  pressTimer = null
  pressStart = null
}
const onPressEnd = (): void => cancelPress()

/** a long-press must NOT also navigate — swallow the click right after the menu */
const onClickCapture = (e: MouseEvent): void => {
  if (!menu.value) return
  // clicks INSIDE the context menu belong to the menu itself
  if ((e.target as HTMLElement | null)?.closest?.('[role="menu"]')) return
  // any other click just closes the menu instead of navigating
  e.preventDefault()
  e.stopPropagation()
  menu.value = null
}

function toggleMenuMute(id: string) {
  const now = Date.now()
  const muted = (contacts.friend(id)?.mutedUntil ?? 0) > now
  return contacts.mute(id, muted ? 0 : now + 8 * 3_600_000)
}

const onPinAction = async (pin: boolean): Promise<void> => {
  const target = menu.value
  if (!target) return
  const ok = await contacts.togglePin(target.chatId)
  if (ok) {
    toast.add({
      title: t(pin ? 'friends.pin' : 'friends.unpin'),
      description: contacts.displayName(target.chatId),
      color: 'neutral',
    })
  } else {
    toast.add({ title: t('chats.pinLimit', { n: MAX_PINNED_CHATS }), color: 'warning' })
  }
}

/**
 * Delete chat (context-menu action): removes the thread — messages, blobs and
 * the summary — from THIS device only. It is the manual cleanup for a thread
 * whose contact is gone (blocked / unfriended / unblocked-but-not-re-added);
 * the friends list and the block list are deliberately untouched, so the block
 * logic keeps working exactly as before.
 */
const onDeleteChat = async (): Promise<void> => {
  const target = menu.value
  if (!target) return
  if (!confirm(t('chats.deleteChatConfirm'))) return
  const name = contacts.displayName(target.chatId)
  await chats.deleteChat(target.chatId)
  toast.add({ title: t('chats.deleteChat'), description: name, color: 'neutral' })
}


const { list: virtualRows, containerProps, wrapperProps } = useVirtualList(rows, {
  itemHeight: 76,
  overscan: 8,
})

const virtual = computed(() => rows.value.length > 50)
const displayed = computed(() => virtual.value ? virtualRows.value.map(item => item.data) : rows.value)
watch([filter, q], () => {
  if (containerProps.ref.value) containerProps.ref.value.scrollTop = 0
})
onBeforeUnmount(cancelPress)
</script>

<template>
  <div class="relative isolate flex flex-col min-h-0 flex-1">
    <div class="threads" @click.capture="onClickCapture">
      <div class="tools">
        <div class="heading">
          <h1>{{ t('chats.title') }}</h1>
          <UButton v-if="chats.archivedIds.size" to="/settings/archived" variant="ghost" color="neutral" icon="i-lucide-archive"
            :aria-label="t('settings.sections.archived')" :title="t('settings.sections.archived')" />
          <UButton to="/friends" icon="i-lucide-square-pen" :aria-label="t('chats.newChat')" :title="t('chats.newChat')" />
        </div>
        <div ref="search" class="search-box">
          <UIcon name="i-lucide-search" />
          <input v-model="q" type="search" :aria-label="t('chats.search')" :placeholder="t('chats.search')" />
        </div>
        <div ref="filterBar" class="filters" role="group" :aria-label="t('chats.title')">
          <span v-if="highlight" class="filter-highlight" aria-hidden="true" :style="highlight" />
          <button v-for="item in filters" :key="item" type="button" :aria-pressed="filter === item" @click="filter = item">
            {{ t('chats.' + item) }}
            <b v-if="item === 'unreadTab' && unreadChats">{{ fmt.digits(unreadChats) }}</b>
          </button>
        </div>
        <NuxtLink v-if="contacts.incomingRequests.length" class="reviews" to="/friends?tab=requests">
          <UIcon name="i-lucide-user-plus" />{{ t('friends.requests') }}
          <b>{{ fmt.digits(contacts.incomingRequests.length) }}</b>
          <UIcon name="i-lucide-chevron-right" class="ms-auto rtl:rotate-180" />
        </NuxtLink>
      </div>
      <ActivityLoader v-if="!chats.loaded" class="flex-1" />
      <div v-else-if="!rows.length" class="empty">
        <UIcon name="i-lucide-messages-square" class="size-9 text-(--tp-accent)" />
        <template v-if="filter === 'all' && !q.trim()">
          <p class="font-semibold">{{ t('chats.empty') }}</p>
          <p class="text-sm text-muted">{{ t('chats.emptyHint') }}</p>
          <UButton to="/friends?add=1" icon="i-lucide-user-plus" :label="t('friends.addFriend')" class="mt-2" />
        </template>
        <p v-else class="text-sm text-muted">{{ t('chats.noMatches') }}</p>
      </div>
      <div v-show="rows.length" v-bind="containerProps" class="thread-scroll flex-1 min-h-0 overflow-y-auto">
        <div v-bind="virtual ? wrapperProps : {}">
          <NuxtLink
            v-for="r in displayed" :key="r.id" :to="`/chat/${r.id}`"
            class="thread" :class="{ pinned: r.pinned }"
            :aria-current="selectedChat === r.id ? 'page' : undefined"
            @contextmenu="onContextMenu($event, r.id, !!r.friend?.pinned)"
            @pointerdown="onPressStart($event, r.id, !!r.friend?.pinned)"
            @pointermove="onPressMove" @pointerup="onPressEnd" @pointercancel="onPressEnd"
          >
            <Avatar :pk="r.id" :name="r.name" :size="54" />
            <div class="summary">
              <div class="topline">
                <bdi class="truncate font-bold">{{ r.name }}</bdi>
                <UIcon v-if="r.verified" name="i-lucide-badge-check" class="text-(--tp-accent)" />
                <UIcon v-if="r.muted" name="i-lucide-volume-x" class="text-muted" />
                <div class="time">
                  <StatusTicks v-if="r.lastStatus && r.lastDirection === 'out'" :msg="{ state: r.lastStatus, direction: 'out' }" />
                  <bdi>{{ r.time }}</bdi>
                </div>
              </div>
              <div class="preview">
                <span v-if="r.typing" class="text-(--tp-accent)">{{ t('chats.typing') }}</span>
                <span v-else-if="r.blocked" class="text-error">{{ t('chats.blocked') }}</span>
                <template v-else>
                  <UIcon v-if="r.kind" :name="r.kind === 'image' ? 'i-lucide-image' : r.kind === 'video' ? 'i-lucide-video' : 'i-lucide-file'" />
                  <bdi class="line-clamp-2 min-w-0 [overflow-wrap:anywhere]">{{ r.preview }}</bdi>
                </template>
                <b v-if="r.unread" class="counter" :class="{ muted: r.muted }" dir="ltr">{{ fmt.digits(Math.min(r.unread,99)) }}{{ r.unread > 99 ? '+' : '' }}</b>
                <UIcon v-else-if="r.pinned" name="i-lucide-pin" class="ms-auto -rotate-12" />
              </div>
            </div>
          </NuxtLink>
        </div>
      </div>
      <!-- Pin/Unpin + Delete chat context menu (secondary click on desktop, long-press on mobile) -->
      <ChatContextMenu
        v-if="menu"
        :key="menu.chatId + ':' + menu.x + ':' + menu.y"
        :has-friend="!!contacts.friend(menu.chatId)"
        :muted="(contacts.friend(menu.chatId)?.mutedUntil ?? 0) > Date.now()"
        @archive="contacts.setArchived(menu.chatId, true)"
        @mute="toggleMenuMute(menu.chatId)"
        :x="menu.x"
        :y="menu.y"
        :pinned="menu.pinned"
        :chat-name="contacts.displayName(menu.chatId)"
        @pin="onPinAction(true)"
        @unpin="onPinAction(false)"
        @delete="onDeleteChat"
        @close="menu = null"
      />
    </div>
    <CanvasEffect v-if="effectEnabled('droplets') && (wide ? inSidebar : !inSidebar)" name="droplets" />
  </div>
</template>

<style scoped>
.threads {
  --active: color-mix(in srgb,var(--tp-accent) 12%,var(--tp-panel));
  --subtle: color-mix(in srgb,var(--ui-text) 6%,var(--tp-panel));
  container-type:inline-size;
  position:relative;z-index:1;
  display:flex;flex-direction:column;flex:1;min-height:0;
  background:color-mix(in srgb,var(--tp-bg) 74%,transparent)
}
.tools {padding:12px 12px 7px;display:grid;grid-template-columns:minmax(0,1fr);gap:10px}
.heading,.thread,.time,.topline,.preview,.filters,.search-box,.reviews,.filters button {display:flex;align-items:center}
.heading {gap:6px}
.heading h1 {flex:1;font-size:1.4rem;font-weight:800;letter-spacing:-.03em}
.heading :deep(a) {border-radius:50%;width:38px;height:38px;justify-content:center}
.search-box {gap:8px;border-radius:22px;background:var(--subtle);padding:0 14px;height:41px;color:var(--ui-text-muted)}
.search-box:focus-within {box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--tp-accent) 55%,transparent)}
.search-box input {flex:1;min-width:0;outline:none;color:var(--ui-text);font-size:1rem}
.filters {position:relative;border-radius:24px;background:var(--subtle);padding:3px;gap:2px;overflow-x:auto;scrollbar-width:none}
.filters button {gap:5px;flex:1;justify-content:center;font-weight:600;font-size:.86rem;padding:0 8px;min-height:33px;border-radius:20px;cursor:pointer;color:var(--ui-text-muted);white-space:nowrap}
.filters button {position:relative}
.filters button[aria-pressed=true] {color:var(--ui-text-highlighted)}
.filter-highlight {
  position:absolute;left:0;top:3px;bottom:3px;pointer-events:none;
  border-radius:20px;background:var(--tp-bg);box-shadow:0 1px 4px #0001;
}
@media (prefers-reduced-motion:no-preference) {
  .filter-highlight {transition:transform 300ms var(--tp-spring),width 300ms var(--tp-spring)}
}
.filters b,.reviews b,.counter {border-radius:20px;font-size:.76rem;font-weight:700;padding:0 6px;min-width:20px;text-align:center;line-height:20px;background:var(--tp-accent);color:var(--tp-bg)}
.reviews {color:var(--tp-accent);gap:9px;font-size:.9rem;padding:6px 8px}
.empty {display:flex;flex:1;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:10px;padding:24px;max-width:330px;margin:auto}
.thread {height:76px;padding:0 12px;gap:12px;transition:background .15s}
.thread :deep([role=img]) {border-radius:50%;box-shadow:inset 0 0 0 1px var(--tp-border)}
.pinned {background:color-mix(in srgb,var(--tp-accent) 4%,var(--tp-panel))}
.thread:hover {background:var(--subtle)}
.thread[aria-current=page] {background:var(--active);box-shadow:inset 3px 0 var(--tp-accent)}
.summary {flex:1;min-width:0;height:100%;display:flex;flex-direction:column;justify-content:center;gap:3px;border-bottom:1px solid var(--tp-border)}
.topline,.preview {gap:5px;min-width:0}
.topline {color:var(--ui-text-highlighted);line-height:1.3}
.topline>span,.preview>span {flex:none}
.time,.preview {color:var(--ui-text-muted)}
.time {margin-inline-start:auto;gap:4px;white-space:nowrap;font-size:.78rem;font-variant-numeric:tabular-nums}
.preview {font-size:.92rem;line-height:1.3}
.counter {margin-inline-start:auto;flex:none;line-height:22px;min-width:22px}
.counter.muted {color:var(--ui-text);background:var(--tp-border)}
@media (width < 48rem) {
  .thread-scroll {scroll-padding-bottom:var(--tp-mobile-nav-offset)}
  .thread-scroll::after {content:"";display:block;height:var(--tp-mobile-nav-offset)}
  .empty {padding-bottom:var(--tp-mobile-nav-offset)}
}
@container(max-width:310px) {
  .filters button {font-size:.79rem;padding-inline:4px}
  .thread {padding-inline:9px;gap:9px}
  .thread :deep([role=img]) {height:46px!important;width:46px!important}
}
</style>
