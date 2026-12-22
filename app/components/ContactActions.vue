<script setup lang="ts">
import { fingerprint } from '~~/core/format'
import { npubEncode } from '~~/core/crypto'

const props = defineProps<{ chatId: string }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'export-text'): void; (e: 'export-json'): void; (e: 'delete-chat'): void; (e: 'clear-history'): void }>()

const contacts = useContactsStore()
const { t } = useI18n()
const toast = useToast()
const identity = useIdentityStore()
const router = useRouter()

const chats = useChatsStore()
const isArchived = computed(() => chats.archivedIds.has(props.chatId))
const friend = computed(() => contacts.friend(props.chatId))
const fp = ref<{ groups: string[] } | null>(null)
const verifyOpen = ref(false)
const renameOpen = ref(false)
const nickname = ref('')

onMounted(async () => {
  fp.value = await fingerprint(identity.pk, props.chatId)
  nickname.value = friend.value?.nickname ?? ''
})

const muted = computed(() => !!friend.value?.mutedUntil && friend.value.mutedUntil > Date.now())

const copyCode = async () => {
  await navigator.clipboard?.writeText(npubEncode(props.chatId)).catch(() => {})
  toast.add({ title: t('common.copied'), color: 'neutral' })
}

const setVerified = async () => {
  await contacts.setVerified(props.chatId, true)
  verifyOpen.value = false
  toast.add({ title: t('friends.verified'), color: 'success' })
}

const rename = async () => {
  await contacts.rename(props.chatId, nickname.value)
  renameOpen.value = false
}

const togglePin = () => void contacts.togglePin(props.chatId)

/**
 * Archive ⇄ unarchive. The label used to be hard-coded to "Archive", so an
 * archived chat still showed "Archive" (the wrong text) and offered no way back.
 * It now mirrors the real state and confirms the result with a toast.
 */
const toggleArchive = async () => {
  const archived = !isArchived.value
  await contacts.setArchived(props.chatId, archived)
  toast.add({ title: t(archived ? 'friends.archive' : 'friends.unarchive'), color: 'neutral' })
  emit('close')
}

const mute = (hours: number) => void contacts.mute(props.chatId, hours ? Date.now() + hours * 3_600_000 : 0)

const unfriend = async () => {
  if (!confirm(t('friends.unfriendConfirm'))) return
  await contacts.unfriend(props.chatId, true)
  emit('close')
  void router.replace('/')
}

const block = async () => {
  if (!confirm(t('friends.blockConfirm'))) return
  // blocking also deletes the chat thread (`contacts.block`) — the list drops the
  // row in the same tick, so nothing stale is left behind
  await contacts.block(props.chatId)
  emit('close')
  void router.replace('/')
}

const unblock = async () => {
  await contacts.unblock(props.chatId)
  emit('close')
  void router.replace('/')
}
</script>

<template>
  <div class="contact-view">
    <div class="identity-card">
      <div class="avatar-frame"><Avatar :pk="chatId" :name="contacts.displayName(chatId)" :size="68" /></div>
      <div class="min-w-0">
        <div class="flex items-center gap-1.5">
          <h2 dir="auto" class="truncate text-lg font-semibold">{{ contacts.displayName(chatId) }}</h2>
          <UIcon v-if="friend?.verified" name="i-lucide-badge-check" class="size-5 shrink-0 text-primary" :aria-label="t('friends.verified')" />
        </div>
        <p class="mt-1 text-xs text-muted font-mono"><bdi dir="ltr">{{ chatId.slice(0, 10) }}…{{ chatId.slice(-6) }}</bdi></p>
      </div>
      <button class="edit-name" type="button" :aria-label="t('friends.rename')" :title="t('friends.rename')" @click="renameOpen = true">
        <UIcon name="i-lucide-pencil" />
      </button>
    </div>

    <div class="shortcuts">
      <button type="button" :aria-pressed="!!friend?.pinned" @click="togglePin">
        <UIcon :name="friend?.pinned ? 'i-lucide-pin-off' : 'i-lucide-pin'" />
        {{ t(friend?.pinned ? 'friends.unpin' : 'friends.pin') }}
      </button>
      <UDropdownMenu :items="muted
        ? [[{ label: t('friends.unmute'), onSelect: () => mute(0) }]]
        : [[{ label: t('friends.mute8h'), onSelect: () => mute(8) },
            { label: t('friends.mute1w'), onSelect: () => mute(168) },
            { label: t('friends.muteAlways'), onSelect: () => mute(24 * 365 * 10) }]]">
        <button type="button" :aria-pressed="muted">
          <UIcon :name="muted ? 'i-lucide-bell' : 'i-lucide-bell-off'" />
          {{ t(muted ? 'friends.unmute' : 'friends.mute') }}
        </button>
      </UDropdownMenu>
      <button type="button" :aria-pressed="!!isArchived" @click="toggleArchive">
        <UIcon :name="isArchived ? 'i-lucide-archive-restore' : 'i-lucide-archive'" />
        {{ t(isArchived ? 'friends.unarchive' : 'friends.archive') }}
      </button>
    </div>

    <div class="action-group">
      <button type="button" @click="copyCode"><UIcon name="i-lucide-copy" />{{ t('friends.copyCode') }}</button>
      <button type="button" @click="verifyOpen = true">
        <UIcon name="i-lucide-scan-eye" />{{ t('friends.verify') }}
        <span v-if="friend?.verified" class="ms-auto text-xs text-success">{{ t('friends.verified') }}</span>
      </button>
    </div>
    <p class="text-xs text-muted px-1 mt-1">{{ t('chats.localOnly') }}</p>
    <div class="action-group">
      <button type="button" @click="emit('export-text')"><UIcon name="i-lucide-file-text" />{{ t('settings.backup.exportChat') }}</button>
      <button type="button" @click="emit('export-json')"><UIcon name="i-lucide-file-json" />{{ t('settings.backup.exportChatJson') }}</button>
      <button type="button" class="text-warning" @click="emit('clear-history')"><UIcon name="i-lucide-eraser" />{{ t('chats.clearHistory') }}</button>
    </div>
    <div class="action-group text-error">
      <button type="button" @click="emit('delete-chat')"><UIcon name="i-lucide-trash-2" />{{ t('chats.deleteChat') }}</button>
      <template v-if="!contacts.blockedPks.has(chatId)">
        <button type="button" @click="unfriend"><UIcon name="i-lucide-user-x" />{{ t('friends.unfriend') }}</button>
        <button type="button" @click="block"><UIcon name="i-lucide-ban" />{{ t('friends.block') }}</button>
      </template>
      <button v-else type="button" class="text-default" @click="unblock"><UIcon name="i-lucide-shield-check" />{{ t('chats.unblock') }}</button>
    </div>

    <UModal v-model:open="verifyOpen" :title="t('friends.verify')">
      <template #body>
        <p class="text-xs text-dimmed mb-3">{{ t('friends.verifyHint') }}</p>
        <div class="grid grid-cols-3 gap-2 mb-3">
          <div v-for="(g, i) in fp?.groups ?? []" :key="i" class="tp-panel p-2 text-center tp-mono text-lg">{{ g }}</div>
        </div>
        <UButton :label="t('friends.markVerified')" color="primary" block @click="setVerified" />
      </template>
    </UModal>

    <UModal v-model:open="renameOpen" :title="t('friends.rename')">
      <template #body>
        <UInput v-model="nickname" :placeholder="t('friends.nickname')" class="w-full" @keydown.enter="rename" />
      </template>
      <template #footer>
        <UButton :label="t('common.save')" color="primary" block @click="rename" />
      </template>
    </UModal>
  </div>
</template>

<style scoped>
.contact-view { display: grid; grid-template-columns: minmax(0, 1fr); gap: .8rem; font-size: .875rem; }
.identity-card, .action-group, .shortcuts button {
  background: var(--tp-panel);
  border: 1px solid var(--tp-border);
  border-radius: 1rem;
  overflow: hidden;
}
.identity-card {
  display: flex;
  gap: .9rem;
  align-items: center;
  padding: 1rem;
  background: linear-gradient(125deg, color-mix(in srgb, var(--tp-accent) 13%, var(--tp-panel)), var(--tp-panel) 85%);
}
.avatar-frame { padding: 3px; border: 1px solid var(--tp-border); border-radius: 1.1rem; flex-shrink: 0; }
.avatar-frame :deep([role=img]) { border-radius: .9rem; }
.contact-view button { display: flex; align-items: center; cursor: pointer; text-align: start; min-height: 2.8rem; }
.contact-view button:hover { background: color-mix(in srgb, currentColor 6%, var(--tp-panel)); }
.contact-view button:focus-visible { outline: 2px solid var(--tp-accent); outline-offset: -3px; }
.edit-name { justify-content: center; min-width: 2.6rem; margin-inline-start: auto; border-radius: .8rem; }
.shortcuts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .55rem; }
.shortcuts button { flex-direction: column; justify-content: center; gap: .4rem; padding: .75rem .25rem; text-align: center; font-size: .78rem; }
.shortcuts button[aria-pressed=true] { background: color-mix(in srgb, var(--tp-accent) 11%, var(--tp-panel)); }
.shortcuts :deep(.iconify), .edit-name :deep(.iconify) { color: color-mix(in srgb, var(--tp-accent) 70%, var(--ui-text)); font-size: 1.22rem; }
.action-group button { padding: .7rem 1rem; width: 100%; gap: .8rem; }
.action-group button + button { border-top: 1px solid var(--tp-border); }
.action-group :deep(.iconify) { font-size: 1.05rem; flex-shrink: 0; }
</style>

