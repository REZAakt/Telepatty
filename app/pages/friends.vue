<script setup lang="ts">
import { buildInviteLink, parseInvite } from '~~/core/invites'
import { npubEncode } from '~~/core/crypto'

const identity = useIdentityStore()
const contacts = useContactsStore()
const settings = useSettingsStore()
const router = useRouter()
const { t } = useI18n()
const toast = useToast()
const fmt = useFormat()
const tabs = [
  { value: 'friends', key: 'nav.friends', icon: 'i-lucide-users' },
  { value: 'invite', key: 'friends.myInvite', icon: 'i-lucide-qr-code' },
  { value: 'requests', key: 'friends.requests', icon: 'i-lucide-inbox' },
] as const


const route = useRoute()
const tab = ref<'friends' | 'invite' | 'requests'>(route.query.tab === 'requests' ? 'requests' : route.query.tab === 'invite' ? 'invite' : 'friends')

watch(() => route.query.tab, (value) => {
  if (value === 'requests' || value === 'invite') tab.value = value
})

const baseURL = useRuntimeConfig().app.baseURL
const inviteLink = computed(() => {
  if (!identity.pk || !import.meta.client) return ''
  const base = `${window.location.origin}${baseURL}`.replace(/\/$/, '')
  return buildInviteLink(base, identity.pk, identity.displayName, settings.relays.slice(0, 2))
})
const code = computed(() => npubEncode(identity.pk))

const copy = async (text: string, key: string) => {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    toast.add({ title: t('msg.copyFailed'), color: 'warning' })
    return
  }
  toast.add({ title: t(`friends.${key}`), color: 'neutral' })
}

const share = async () => {
  if (navigator.share) {
    await navigator.share({ title: 'Telepatty', text: identity.displayName, url: inviteLink.value }).catch(() => {})
  } else {
    await copy(inviteLink.value, 'copyLink')
  }
}

const adding = ref(route.query.add === '1')
watch(() => route.query.add, value => {
  if (value === '1') {
    tab.value = 'friends'
    adding.value = true
  }
})
const paste = ref('')
function cancelAdd() {
  adding.value = false
  paste.value = ''
}
const scannerOpen = ref(false)

/**
 * Scan QR click: suggest the camera permission FIRST (from this gesture) and
 * only open the scanner when the prompt is not needed — so the browser's
 * native camera prompt never fires twice or out of context.
 */
const onScanQr = async () => {
  const asked = await usePermissionPrompt().suggest('camera')
  if (!asked) scannerOpen.value = true
}

const addFromCode = async (input: string) => {
  const res = parseInvite(input.trim())
  if (!res.ok) {
    toast.add({ title: t('friends.invalidInvite'), color: 'error' })
    return
  }
  if (res.invite.pubkey === identity.pk) {
    toast.add({ title: t('friends.selfInvite'), color: 'warning' })
    return
  }
  if (contacts.friendPks.has(res.invite.pubkey)) {
    toast.add({ title: t('friends.alreadyFriend'), color: 'neutral' })
    return
  }
  await router.push({ path: '/add', query: { k: npubEncode(res.invite.pubkey), n: res.invite.name ?? '', r: res.invite.relays?.join(',') ?? '', v: '1' } })

}

const submitPaste = () => void addFromCode(paste.value)
const onScanned = (text: string) => void addFromCode(text)

const accept = async (pk: string) => {
  const req = contacts.requests.find((r) => r.pk === pk)
  await contacts.ensureFriend(pk, req?.name, req?.relays)
  await contacts.removeRequest(pk)
  // the request carried the requester's relays: publishing the accept to them is
  // what makes it reach a device that configured a different relay set
  const sent = await getMessenger()?.sendFriendAccept(pk, identity.displayName, req?.relays)
  toast.add({
    title: sent ? t('friends.accept') : t('friends.requestQueued'),
    color: sent ? 'success' : 'warning',
  })
}

const decline = async (pk: string) => {
  await contacts.removeRequest(pk)
  await getMessenger()?.sendFriendDecline(pk)
}

const cancelRequest = async (pk: string) => {
  await contacts.removeRequest(pk)
}

const ignore = (pk: string) => void contacts.removeRequest(pk)

/**
 * Block out of the friends list. Blocking deletes the chat thread too (the same
 * rule everywhere — see `contacts.block`), so the confirm makes that destructive
 * part explicit instead of silently dropping the history.
 */
const blockFriend = async (pk: string): Promise<void> => {
  if (!confirm(t('friends.blockConfirm'))) return
  await contacts.block(pk)
  toast.add({ title: t('friends.block'), description: t('chats.localOnly'), color: 'neutral' })
}

const blockFromRequest = async (pk: string) => {
  // a pending requester has no thread yet, so the chat deletion is a no-op here
  await contacts.block(pk)
  toast.add({ title: t('friends.block'), color: 'neutral' })
}

function shortPk(pk: string): string {
  return pk ? `${pk.slice(0, 6)}…${pk.slice(-4)}` : ''
}

/* tab title: «دوستان — Telepatty» / «Friends — Telepatty» */
usePageTitle(() => t('friends.title'))
</script>

<template>
  <div class="people flex-1 min-h-0 overflow-y-auto tp-nav-scroll">
    <div class="people-shell">
      <div class="switcher" role="group" :aria-label="t('friends.title')">
        <button v-for="item in tabs" :key="item.value" type="button"
          :aria-pressed="tab === item.value" @click="tab = item.value">
          <UIcon :name="item.icon" />
          {{ t(item.key) }}
          <b v-if="item.value === 'requests' && contacts.requests.length">{{ fmt.digits(contacts.requests.length) }}</b>
        </button>
      </div>

      <section v-if="tab === 'friends'" class="stack">
        <div v-if="adding" class="surface add-form" @keydown.esc="cancelAdd">
          <div class="flex items-center gap-3">
            <UIcon name="i-lucide-user-plus" class="accent size-6" />
            <h2 class="grow">{{ t('friends.addFriend') }}</h2>
            <UButton icon="i-lucide-x" variant="ghost" color="neutral" :aria-label="t('common.cancel')" @click="cancelAdd" />
          </div>
          <p>{{ t('friends.addHint') }}</p>
          <form @submit.prevent="submitPaste">
            <UInput autofocus v-model="paste" :placeholder="t('friends.pasteCode')" :aria-label="t('friends.pasteCode')" class="w-full" size="xl" icon="i-lucide-link" />
            <div class="actions">
              <UButton block size="lg" type="submit" icon="i-lucide-check" :label="t('friends.continueAdd')" :disabled="!paste.trim()" />
              <UButton block size="lg" type="button" icon="i-lucide-scan-line" :label="t('friends.scanQr')" variant="soft" @click="onScanQr" />
            </div>
          </form>
        </div>
        <div v-else-if="!contacts.friends.length" class="surface welcome">
          <div class="art" aria-hidden="true">
            <span><UIcon name="i-lucide-message-circle-more" /></span>
            <span><UIcon name="i-lucide-user-plus" /></span>
          </div>
          <h1>{{ t('friends.firstFriend') }}</h1>
          <p>{{ t('friends.firstHint') }}</p>
          <div class="actions">
            <UButton size="lg" block icon="i-lucide-user-plus" :label="t('friends.addFriend')" @click="adding = true" />
            <UButton size="lg" block variant="soft" icon="i-lucide-send" :label="t('friends.inviteFriend')" @click="tab = 'invite'" />
          </div>
        </div>
        <button v-else type="button" class="surface add-row" @click="adding = true">
          <span class="circle"><UIcon name="i-lucide-user-plus" /></span>
          <span class="grow text-start"><strong>{{ t('friends.addFriend') }}</strong><small>{{ t('friends.haveInvite') }}</small></span>
          <UIcon name="i-lucide-arrow-right" class="accent size-6 rtl:rotate-180" />
        </button>
        <div v-if="contacts.friends.length" class="directory">
          <h2>{{ t('friends.myFriends') }} <b>{{ fmt.digits(contacts.friends.length) }}</b></h2>
          <div v-for="f in contacts.friends" :key="f.pk" class="person">
            <NuxtLink class="flex gap-3 items-center min-w-0 flex-1" :to="'/chat/' + f.pk">
              <Avatar :pk="f.pk" :name="contacts.displayName(f.pk)" :size="46" />
              <div class="flex-1 min-w-0">
                <p class="truncate font-medium">{{ contacts.displayName(f.pk) }}</p>
                <p class="tp-mono text-xs text-muted">{{ f.verified ? '✓ ' : '' }}{{ f.pk.slice(0, 12) }}…</p>
              </div>
            </NuxtLink>
            <UButton icon="i-lucide-message-square" variant="ghost" size="sm" :to="`/chat/${f.pk}`" :aria-label="t('nav.chats')" />
            <UDropdownMenu
              :items="[
                [
                  { label: t('friends.rename'), icon: 'i-lucide-pencil', onSelect: () => router.push(`/chat/${f.pk}`) },

                  { label: t('friends.block'), icon: 'i-lucide-ban', onSelect: () => blockFriend(f.pk) },
                ],
              ]"
            >
              <UButton icon="i-lucide-more-vertical" variant="ghost" size="sm" :aria-label="t('common.edit')" />
            </UDropdownMenu>
          </div>
        </div>
      </section>
      <section v-else-if="tab === 'invite'" class="surface ticket">
        <div class="stamp">
          <div class="qr"><QrCode :text="inviteLink" :size="212" /></div>
          <strong v-if="identity.displayName" dir="auto">{{ identity.displayName }}</strong>
        </div>
        <div class="details">
          <h1>{{ t('friends.inviteTitle') }}</h1>
          <p>{{ t('friends.inviteHelp') }}</p>
          <div class="actions">
            <UButton size="lg" block :label="t('friends.copyLink')" icon="i-lucide-link" @click="copy(inviteLink, 'copyLink')" />
            <UButton size="lg" block :label="t('friends.share')" icon="i-lucide-share-2" variant="soft" @click="share" />
          </div>
          <button class="code" type="button" :aria-label="t('friends.copyCode')" @click="copy(code, 'copyCode')">
            <span>{{ t('friends.copyCode') }} <UIcon name="i-lucide-copy" /></span>
            <bdi class="tp-mono" dir="ltr">{{ code }}</bdi>
          </button>
        </div>
      </section>
      <section v-else-if="!contacts.requests.length" class="surface welcome">
        <div class="art" aria-hidden="true">
          <span><UIcon name="i-lucide-send" /></span>
          <span><UIcon name="i-lucide-mail-open" /></span>
        </div>
        <h1>{{ t('friends.noRequests') }}</h1>
        <p>{{ t('friends.requestsHint') }}</p>
        <UButton size="lg" icon="i-lucide-qr-code" :label="t('friends.inviteFriend')" @click="tab = 'invite'" />
      </section>
      <section v-else class="surface inbox">
        <div class="flex items-center gap-3"><span class="circle"><UIcon name="i-lucide-inbox" /></span><h1>{{ t('friends.requestTitle') }}</h1></div>
        <template v-if="contacts.incomingRequests.length">
          <p class="group-title">{{ t('friends.incoming') }}</p>
          <div v-for="r in contacts.incomingRequests" :key="r.pk" class="person request incoming">
            <Avatar :pk="r.pk" :name="r.name" :size="44" />
            <div class="flex-1 min-w-0">
              <p class="truncate font-semibold">{{ r.name || shortPk(r.pk) }}</p>
              <p class="tp-mono text-xs text-muted truncate">{{ r.pk.slice(0, 12) }}…</p>
            </div>
            <div class="decisions">
              <UButton size="sm" color="primary" :label="t('friends.accept')" @click="accept(r.pk)" />
              <UButton size="sm" variant="ghost" color="neutral" :label="t('friends.decline')" @click="decline(r.pk)" />
            </div>
            <UDropdownMenu :items="[[{ label: t('friends.ignore'), onSelect: () => ignore(r.pk) }, { label: t('friends.block'), onSelect: () => blockFromRequest(r.pk) }]]">
              <UButton size="sm" variant="ghost" icon="i-lucide-more-vertical" :aria-label="t('common.edit')" />
            </UDropdownMenu>
          </div>
        </template>
        <template v-if="contacts.outgoingRequests.length">
          <p class="group-title mt-2">{{ t('friends.outgoing') }}</p>
          <div v-for="r in contacts.outgoingRequests" :key="r.pk" class="person request outgoing">
            <Avatar :pk="r.pk" :name="r.name" :size="44" />
            <div class="flex-1 min-w-0">
              <p class="truncate font-semibold">{{ r.name || shortPk(r.pk) }}</p>
              <p class="tp-mono text-xs text-muted truncate">{{ t('friends.pendingOut') }}</p>
            </div>
            <UButton size="sm" variant="soft" color="neutral" :label="t('friends.cancelRequest')" @click="cancelRequest(r.pk)" />
          </div>
        </template>
      </section>
    </div>
    <QrScanner v-model:open="scannerOpen" @scanned="onScanned" />
  </div>
</template>

<style scoped>
.people {
  --a: var(--tp-accent);
  --soft: color-mix(in srgb,var(--a) 10%,var(--tp-panel));
  --edge: color-mix(in srgb,var(--a) 24%,var(--tp-border));
  --glow: color-mix(in srgb,var(--a) 16%,transparent);
  padding: clamp(12px,3vw,40px) 14px 48px;
}
.people-shell { width:min(100%,780px);margin:auto }
.switcher,.stack,.actions,.person,.add-row,.ticket,.circle,.art,.code span,.switcher button {display:flex;align-items:center}
.switcher {max-width:560px;padding:5px;gap:4px;margin:0 auto clamp(18px,3vw,32px);border:1px solid var(--tp-border);background:var(--tp-panel);border-radius:18px}
.switcher button {cursor:pointer;flex:1;justify-content:center;gap:7px;min-height:44px;color:var(--ui-text-muted);font-size:.91rem;font-weight:600;border-radius:13px;transition:background .2s}
.switcher button:hover,.person:hover,.code:hover {background:var(--soft)}
.switcher button[aria-pressed=true] {background:var(--soft);color:var(--a);box-shadow:inset 0 0 0 1px var(--edge)}
.switcher button span {font-size:1.16rem}
.people b {font-size:.76rem;display:inline-grid;place-items:center;border-radius:12px;padding:0 6px;min-width:21px;height:21px;background:var(--glow);color:var(--a)}
.stack {flex-direction:column;align-items:stretch;gap:26px}
.surface {position:relative;isolation:isolate;overflow:hidden;border:1px solid var(--edge);border-radius:26px;background:var(--tp-panel);box-shadow:0 18px 50px #0001}
.surface::before,.surface::after {content:"";position:absolute;inset:0;pointer-events:none;z-index:-1}
.surface::before {background:radial-gradient(ellipse at 50% 0%,var(--glow),transparent 70%)}
.surface::after {background-image:linear-gradient(var(--glow) 1px,transparent 1px),linear-gradient(90deg,var(--glow) 1px,transparent 1px);background-size:34px 34px;opacity:.4;mask-image:linear-gradient(black,transparent 70%)}
.welcome {display:flex;flex-direction:column;align-items:center;text-align:center;padding:clamp(32px,5vw,66px) 18px}
.art {position:relative;width:214px;height:134px;justify-content:center;margin-bottom:24px;direction:ltr}
.art::before,.art::after {content:"";position:absolute;width:195px;height:110px;border:1px dashed color-mix(in srgb,var(--a) 45%,transparent);border-radius:50%;transform:rotate(-24deg)}
.art::after {width:236px;height:137px;border-style:solid;opacity:.36;box-shadow:0 0 0 20px var(--glow);mask-image:linear-gradient(black,transparent)}
.art > span {z-index:1;display:grid;place-items:center;border-radius:26px;background:linear-gradient(145deg,var(--soft),var(--tp-panel));width:78px;height:78px;color:var(--a);font-size:40px;transform:translateY(-14px) rotate(-14deg);border:1px solid var(--edge);box-shadow:0 12px 24px #0003}
.art > span + span {margin-inline-start:-13px;transform:translateY(10px) rotate(12deg);background:linear-gradient(140deg,color-mix(in srgb,var(--a) 60%,white),var(--a));color:var(--tp-bg);box-shadow:0 12px 36px var(--glow)}
@media(prefers-reduced-motion:no-preference) {
  html:not(.tp-reduced-motion,.tp-effects-off) .art > span {animation:drift 4s ease-in-out alternate infinite}
  html:not(.tp-reduced-motion,.tp-effects-off) .art > span + span {animation-delay:-3s}
}
@keyframes drift {to{translate:0 -8px}}
.people h1 {font-size:clamp(1.35rem,3vw,2rem);line-height:1.45;font-weight:800;letter-spacing:-.025em}
.people h2,.add-row strong {font-size:1.15rem;font-weight:700}
.welcome p,.details p,.add-form p,.add-row small {color:var(--ui-text-muted);line-height:1.8}
.welcome p,.details p {max-width:40ch;margin:10px 0 26px}
.actions {gap:10px;width:100%}
.actions :deep(button),.welcome>button {min-height:46px;border-radius:14px;cursor:pointer}
.actions :deep(button) {flex:1;white-space:nowrap}
.welcome .actions {max-width:375px}
.add-row,.person {gap:12px}
.add-row {padding:20px;cursor:pointer}
.add-row:is(:hover,:focus-visible) {border-color:var(--a)}
.add-row small {display:block;font-size:.87rem}
.add-form,.inbox,.details,.stamp {padding:clamp(18px,3vw,36px)}
.add-form p {margin:14px 0}
.add-form .actions {margin-top:14px}
.accent,.circle,.code span {color:var(--a)}
.circle {width:48px;height:48px;border-radius:16px;justify-content:center;background:var(--soft);border:1px solid var(--edge);font-size:24px;flex:none}
.directory {padding:0 4px}
.directory h2 {padding-inline:8px;margin-bottom:10px}
.person {padding:13px 8px;border-bottom:1px solid var(--tp-border)}
.person :deep([role=img]) {border-radius:50%}
.ticket {align-items:stretch}
.stamp {display:flex;flex-direction:column;justify-content:center;align-items:center;gap:16px;border-inline-end:1px dashed var(--edge);min-width:40%;background:var(--glow)}
.stamp strong {overflow-wrap:anywhere;text-align:center}
.qr {background:var(--tp-bg);padding:14px;border-radius:20px;box-shadow:0 0 0 1px var(--edge)}
.qr :deep(canvas) {border-radius:0;max-width:100%;height:auto}
.details {flex:1;min-width:0;align-self:center}
.code {cursor:pointer;width:100%;text-align:start;border-radius:15px;margin-top:20px;padding:14px;border:1px solid var(--edge);background:var(--tp-bg)}
.code span {justify-content:space-between;font-weight:600;font-size:.88rem}
.code bdi {display:block;word-break:break-all;font-size:.78rem;color:var(--ui-text-muted);margin-top:7px}
.group-title {color:var(--a);font-size:.88rem;font-weight:700;margin-top:26px;padding:0 8px}
@media(max-width:700px) {
  .ticket {flex-direction:column}
  .stamp {border-inline-end:0;border-bottom:1px dashed var(--edge)}
  .details {text-align:center;width:100%}
  .details p {margin:5px auto 18px}
  .switcher button {flex-direction:column;gap:3px;font-size:.78rem;min-height:56px;position:relative}
  .switcher b {position:absolute;top:1px;inset-inline-end:3px}
}
.decisions {display:flex;gap:6px}
.request :deep(button) {min-height:38px;justify-content:center}
@media(max-width:500px) {
  .request {display:grid;grid-template-columns:auto 1fr auto;gap:10px}
  .decisions,.outgoing>button {grid-row:2;grid-column:1/-1}
  .decisions :deep(button) {flex:1}
  .outgoing>div:nth-child(2) {grid-column:2/-1}
  .incoming>button {grid-row:1;grid-column:3}
}
@media(max-width:410px) {
  .welcome .actions,.add-form .actions {flex-direction:column}
  .actions :deep(button) {padding-inline:8px}
}
</style>
