<script setup lang="ts">
import {
  CONNECTION_LABEL_KEY,
  connectionState,
} from "~~/core/connection";
import { onBus } from "~~/core/bus";
import { getMessenger } from "../services/messenger";

const ui = useUiStore();
const identity = useIdentityStore();
const chats = useChatsStore();
const { t } = useI18n();
const install = useInstall();
const permissionPrompt = usePermissionPrompt();
const router = useRouter();
const appVersion = useRuntimeConfig().public.appVersion as string;

// Telegram-like sidebar: toggle + drag-resize, remembered across sessions
const sidebarOpen = useLocalStorage("tp.sidebarOpen", true);
const sidebarWidth = useLocalStorage("tp.sidebarWidth", 256);
const chatListWidth = useLocalStorage("tp.chatListWidth", 0);
const { width: viewport } = useWindowSize();
const resizing = ref(false);
const menuWidth = computed(() => Math.max(200, Math.min(440, sidebarWidth.value || 256)));
// Preserve the preferred size when the window temporarily gets narrower.
const chatMax = computed(() => Math.max(264, Math.min(520,
  viewport.value - (sidebarOpen.value ? menuWidth.value : 0) - 360,
)));
const listWidth = computed(() => {
  const preferred = chatListWidth.value || Math.min(384, Math.round(viewport.value * 0.26));
  return Math.max(264, Math.min(chatMax.value, preferred));
});

// Header chip: ONLY "online" / "connecting" / "offline" (the mapping lives in
// core/connection.ts). HOW the transport is carried (direct vs relay, queueing)
// is an implementation detail the user never asked for.
// Online = the browser has a network AND the relay socket is up; a socket that
// is still being dialed says "connecting" — the old label said "offline" until
// the first relay came up, which read as a broken app on every cold start.
const connState = computed(() =>
  connectionState(ui.online, ui.transportStatus),
);
const connLabel = computed(() => t(CONNECTION_LABEL_KEY[connState.value]));

/**
 * Manual re-check, next to the chip. The transport already self-corrects
 * (polling + focus/online events), but on a phone the user has no way to say
 * "try again NOW" — the reported «وقتی افلاینه کنارش یه ایکون رفرش باشه، روش
 * زدن دوباره بررسی کنه». Tapping it re-dials the relays, retries the outbox and
 * re-sends pending friend requests.
 */
const refreshing = ref(false);
const refreshConnection = async () => {
  if (refreshing.value) return;
  refreshing.value = true;
  try {
    await getMessenger()?.reconnect();
  } finally {
    // keep the spin visible long enough to read as feedback
    setTimeout(() => (refreshing.value = false), 600);
  }
};

/**
 * Changing identity readiness stops the transports in the bootstrap plugin.
 */
const lockApp = () => {
  identity.lockNow();
  void router.replace("/lock");
};

const nav = [
  { to: "/", icon: "i-lucide-message-square", label: "nav.chats" },
  { to: "/Magazine", icon: "i-lucide-newspaper", label: "nav.Magazine" },
  { to: "/friends", icon: "i-lucide-users", label: "nav.friends" },
  { to: "/settings", icon: "i-lucide-settings", label: "nav.settings" },
];

// on phones an open chat owns the whole screen: the bottom nav would sit on top of
// the composer, so it slides away (Telegram does the same)
const route = useRoute();
const mainContent = ref<HTMLElement | null>(null);
const mobile = useMediaQuery("(max-width: 767px)");
const effectEnabled = useVisualEffects();
const settings = useSettingsStore();
const rtl = computed(() => settings.language === "fa");
const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
const motion = computed(() => !reduced.value && !settings.appearance.reducedMotion);
const preview = ref<number | null>(null);
let swipePage = -1;
let width = 0;
function resetSwipe() {
  swipePage = -1;
  preview.value = null;
  mainContent.value?.style.removeProperty("--drag");
}
const { lengthX, lengthY } = useSwipe(mainContent, {
  threshold: 10,
  passive: true,
  onSwipeStart(event) {
    resetSwipe();
    if (!mobile.value || event.touches.length !== 1) return;
    const page = nav.findIndex(item => item.to === (route.path.replace(/\/$/, "") || "/"));
    if (page < 0 || event.composedPath().some(element => element instanceof HTMLElement && (
      element.matches("input, textarea, select, [contenteditable], [role=slider], [role=dialog], [data-swipe-navigation-ignore]") ||
      (element.scrollWidth > element.clientWidth && /auto|scroll/.test(getComputedStyle(element).overflowX))
    ))) return;
    swipePage = page;
    width = mainContent.value!.clientWidth;
  },
  onSwipe() {
    if (swipePage < 0) return;
    if (Math.abs(lengthX.value) <= Math.abs(lengthY.value) * 1.2) return resetSwipe();
    if (!motion.value) return;
    const distance = lengthX.value * (rtl.value ? -1 : 1);
    const progress = Math.min(1, Math.abs(distance) / (width * .42));
    const next = swipePage + Math.sign(distance);
    preview.value = nav[next] ? swipePage + Math.sign(distance) * progress : swipePage;
    const drag = -Math.sign(lengthX.value) * progress * (nav[next] ? 44 : 12);
    mainContent.value?.style.setProperty("--drag", drag + "px");
  },
  onSwipeEnd(event) {
    const step = Math.sign(lengthX.value) * (rtl.value ? -1 : 1);
    const target = swipePage >= 0 && nav[swipePage + step];
    resetSwipe();
    if (mobile.value && target && event.type === "touchend" && !event.touches.length && Math.abs(lengthX.value) >= 80) {
      void router.push(target.to);
    }
  },
});
const contacts = useContactsStore();
const counts = computed<Record<string, number>>(() => ({
  "/": chats.totalUnread,
  "/friends": contacts.incomingRequests.length,
  "/settings": Number(ui.hasUpdate),
}));

const toast = useToast();
let currentNotice: { id: string | number; to: string } | undefined;
onScopeDispose(onBus("notice", ({ title, body, to }) => {
  if (route.fullPath === to || !identity.ready) return;
  const { id } = toast.add({
    title,
    description: body,
    icon: to.startsWith("/chat/") ? "i-lucide-message-square" : "i-lucide-users",
    ui: { title: "truncate", description: "line-clamp-2 break-all" },
    onClick: (item) => {
      toast.remove(item.id);
      void router.push(to);
    },
  });
  currentNotice = { id, to };
}));
watch([() => route.fullPath, () => chats.openChatId, () => identity.ready], ([path, peer, ready]) => {
  if (currentNotice && (!ready || currentNotice.to === path || currentNotice.to === `/chat/${peer}`)) {
    toast.remove(currentNotice.id);
    currentNotice = undefined;
  }
});

const inChat = computed(() => route.path.startsWith("/chat/"));
const inChatWorkspace = computed(() => route.path === "/" || inChat.value);
const onboarding = computed(() => route.path.replace(/\/$/, "") === "/onboarding");
const inAccountFlow = computed(() => ["/onboarding", "/lock"].includes(route.path.replace(/\/$/, "")));
const currentNav = (to: string) => {
  if (route.path === to || route.path === `${to}/`) return "page";
  if (to !== "/" && route.path.startsWith(`${to}/`)) return "location";
  return undefined;
};
const activeTab = computed(() => nav.findIndex(item => currentNav(item.to)));
watch(activeTab, (next, previous) => {
  resetSwipe();
  const content = mainContent.value;
  if (!content || !motion.value || next < 0 || previous < 0) return;
  const direction = Math.sign(next - previous) * (rtl.value ? -1 : 1);
  content.animate([
    { transform: mobile.value ? `translateX(${direction * 32}px)` : "translateY(6px)", opacity: .78 },
    { transform: "none", opacity: 1 },
  ], { duration: 230, easing: "cubic-bezier(.2,.8,.2,1)" });
}, { flush: "post" });
</script>

<template>
  <div
    class="h-dvh overflow-hidden flex flex-col [--tp-mobile-nav-offset:calc(4.75rem_+_env(safe-area-inset-bottom))]"
    :class="{ 'tp-resizing': resizing }"
  >
    <!-- header -->
    <header
      v-if="!onboarding"
      class="app-header sticky top-0 z-30 flex items-center gap-1 sm:gap-2 px-3 sm:px-4 shrink-0 flex-wrap"
    >
      <button v-if="!inAccountFlow" type="button" class="panel-toggle hidden md:inline-flex"
        aria-controls="primary-sidebar" :aria-expanded="sidebarOpen"
        :aria-label="t('common.menu')" :title="t('common.menu')" @click="sidebarOpen = !sidebarOpen">
        <UIcon :name="sidebarOpen ? 'i-lucide-panel-left-close' : 'i-lucide-panel-left-open'" class="rtl:rotate-180" />
      </button>
      <SeasonalBrand :lang="settings.language" home="/" />
      <div class="flex-1" />
      <span v-if="!inAccountFlow" class="connection" :class="connState" role="status">
        {{ connLabel }}
      </span>
      <!-- manual re-check: only while the chip is NOT green (online needs no retry) -->
      <UButton
        v-if="!inAccountFlow && connState !== 'online'"
        icon="i-lucide-refresh-cw"
        variant="ghost"
        color="neutral"
        size="sm"
        :loading="refreshing"
        :aria-label="t('common.check')"
        :title="t('common.check')"
        @click="refreshConnection"
      />
      <NuxtLink v-if="chats.totalUnread && !inAccountFlow" to="/" :class="[inChat ? 'inline-flex' : 'hidden', sidebarOpen ? 'md:hidden' : 'md:inline-flex']" :aria-label="t('nav.chats')">
        <NavBadge :count="chats.totalUnread" />
      </NuxtLink>
      <UButton
        v-if="identity.hasLock && !identity.locked"
        icon="i-lucide-lock"
        variant="ghost"
        size="sm"
        :aria-label="t('lock.title')"
        @click="lockApp"
      />
      <UpdateAction compact />
    </header>
    <LaunchBanner v-if="route.path === '/'" class="chat-launch" :lang="settings.language" />

    <div class="flex flex-1 min-h-0">
      <!-- desktop sidebar (collapsible + drag-resizable like Telegram) -->
      <nav
        v-if="!inAccountFlow"
        id="primary-sidebar" v-show="sidebarOpen"
        class="hidden md:flex shrink-0 relative flex-col gap-1 p-3 border-e border-(--tp-border)"
        :class="{ 'liquid-menu': effectEnabled('liquidObject') && !mobile }"
        :style="{ width: `${menuWidth}px` }"
        aria-label="main"
      >
        <CanvasEffect v-if="effectEnabled('liquidObject') && !mobile && sidebarOpen" name="liquidObject" />
        <UButton
          v-for="n in nav"
          :key="n.to"
          :to="n.to"
          :icon="n.icon"
          :label="t(n.label)"
          :variant="currentNav(n.to) || (n.to === '/' && inChat) ? 'soft' : 'ghost'"
          :color="currentNav(n.to) || (n.to === '/' && inChat) ? 'primary' : 'neutral'"
          class="justify-start"
          block
        >
          <template #trailing>
            <NavBadge :count="counts[n.to] || 0" class="ms-auto" />
          </template>
        </UButton>
        <div class="flex-1" />
        <div dir="ltr" class="tp-mono text-[11px] text-dimmed px-2 self-start">ver {{ appVersion }}</div>
        <SidebarDivider :value="menuWidth" :min="200" :max="440" :rtl="rtl"
          :label="t('nav.primary')" controls="primary-sidebar"
          @resize="sidebarWidth = $event" @dragging="resizing = $event" />
      </nav>

      <aside
        v-if="inChatWorkspace"
        id="chat-sidebar"
        class="relative hidden lg:flex shrink-0 flex-col border-e border-(--tp-border) bg-(--tp-panel)/45"
        :style="{ width: listWidth + 'px' }"
        :aria-label="t('chats.title')"
      >
        <ChatList in-sidebar :focus-search="!inChat" />
        <SidebarDivider :value="listWidth" :min="264" :max="chatMax" :rtl="rtl"
          :label="t('chats.title')" controls="chat-sidebar"
          @resize="chatListWidth = $event" @dragging="resizing = $event" />
      </aside>

      <main
        ref="mainContent"
        class="tp-page flex-1 min-w-0 flex flex-col min-h-0"
        :class="{ dragging: preview !== null }"
        @touchstart.passive="($event.touches.length > 1) && resetSwipe()"
      >
        <slot />
      </main>
    </div>

    <MobileNav
      v-if="!inChat && !inAccountFlow"
      :items="nav"
      :active="activeTab"
      :preview="preview"
      :effects="mobile && effectEnabled('ripple')"
      :rtl="rtl"
      :counts="counts"
      @select="router.push($event)"
    />

    <ClientOnly>
      <InstallBanner v-if="!inAccountFlow && install.shouldShowBanner.value" />
      <NotificationBanner v-if="!inAccountFlow && !permissionPrompt.state.open" class="notification-banner" />
      <UpdateWatcher />
      <!-- the single reusable, dismissible permission prompt (friends/onboarding/settings call suggest()) -->
      <PermissionPrompt />
      <!-- forced multi-tab guard: full-screen block when another tab holds the account -->
      <TabGuard v-if="identity.ready && !ui.isMainTab" />
    </ClientOnly>
  </div>
</template>

<style scoped>
.app-header {
  --ui-radius: 8px;
  min-height: 58px;
  padding-block: 5px;
  border-radius: 0;
  background: linear-gradient(var(--angle,105deg),color-mix(in srgb,var(--tp-accent) 8%,transparent),transparent 42%),var(--tp-panel);
  border-bottom: 1px solid var(--tp-border);
}
.app-header:dir(rtl) {--angle:255deg}
.app-header::after {
  content:"";position:absolute;inset:auto 0 -1px;height:1px;
  background:linear-gradient(90deg,transparent,var(--tp-accent),transparent);
  opacity:.45;pointer-events:none;
}
.connection {
  display:inline-flex;align-items:center;gap:8px;white-space:nowrap;
  font-size:.8rem;font-weight:600;color:var(--ui-text-muted);padding-inline:6px;
}
.connection::before {
  content:"";width:7px;height:7px;border-radius:50%;background:var(--signal,currentColor);
  box-shadow:0 0 0 4px color-mix(in srgb,var(--signal,currentColor) 13%,transparent);
}
.online {--signal:var(--ui-success)}
.connecting {--signal:var(--ui-warning)}
@media (max-width:380px) {
  .app-header {padding-inline:8px;gap:2px}
  .connection {font-size:.72rem}
}

.panel-toggle {
  width: 36px; height: 36px; align-items: center; justify-content: center;
  cursor: pointer; border-radius: 12px; font-size: 20px;
  color: var(--ui-text-muted);
}
.panel-toggle[aria-expanded=true] { color: var(--tp-accent); background: color-mix(in srgb,var(--tp-accent) 9%,transparent); }
.panel-toggle:hover { background: color-mix(in srgb,var(--tp-accent) 16%,transparent); }

.chat-launch:has(~ .notification-banner) { display:none; }
.tp-page { transition: translate 300ms var(--tp-spring); }
.tp-page.dragging { translate: var(--drag) 0; transition: none; }
.liquid-menu > a { transition: transform .42s var(--tp-spring), border-radius .32s ease, background-color .25s ease; }
.liquid-menu > a:is(:hover, :focus-visible) {
  transform: scale(1.035, 1.07);
  border-radius: 1.25rem;
  background: color-mix(in srgb, var(--tp-accent) 17%, var(--tp-panel));
}
.liquid-menu > a:active { transform: scale(.965, .94); }
</style>
