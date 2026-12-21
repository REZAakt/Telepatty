<script setup lang="ts">
import {
  CONNECTION_BADGE_COLOR,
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
const appIcon = useAppIcon();

// Telegram-like sidebar: toggle + drag-resize, remembered across sessions
const sidebarOpen = useLocalStorage("tp.sidebarOpen", true);
const sidebarWidth = useLocalStorage("tp.sidebarWidth", 256);
const resizing = ref(false);

const onResizeStart = (e: PointerEvent) => {
  e.preventDefault();
  resizing.value = true;
  const startX = e.clientX;
  const startWidth = sidebarWidth.value;
  const rtl = document.documentElement.dir === "rtl";
  const onMove = (ev: PointerEvent) => {
    const dx = ev.clientX - startX;
    sidebarWidth.value = Math.min(
      440,
      Math.max(200, Math.round(startWidth + (rtl ? -dx : dx))),
    );
  };
  const onUp = () => {
    resizing.value = false;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
};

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
const connColor = computed(() => CONNECTION_BADGE_COLOR[connState.value]);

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
let swipePage = -1;
const { lengthX, lengthY } = useSwipe(mainContent, {
  threshold: 80,
  passive: true,
  onSwipeStart(event) {
    swipePage = -1;
    if (!mobile.value || event.touches.length !== 1) return;
    if (event.composedPath().some(element => element instanceof HTMLElement && (
      element.matches("input, textarea, select, [contenteditable], [role=slider], [role=dialog], [data-swipe-navigation-ignore]") ||
      (element.scrollWidth > element.clientWidth && /auto|scroll/.test(getComputedStyle(element).overflowX))
    ))) return;
    swipePage = nav.findIndex(item => item.to === (route.path.replace(/\/$/, "") || "/"));
  },
  onSwipeEnd(event, direction) {
    if (swipePage < 0 || event.type === "touchcancel" || event.touches.length) return;
    if (Math.abs(lengthX.value) <= Math.abs(lengthY.value)) return;
    if (direction !== "left" && direction !== "right") return;
    const forward = (direction === "right") === (document.documentElement.dir === "rtl");
    const target = nav[swipePage + (forward ? 1 : -1)];
    if (target) void router.push(target.to);
  },
});
const contacts = useContactsStore();
const counts = computed<Record<string, number>>(() => ({
  "/": chats.totalUnread,
  "/friends": contacts.incomingRequests.length,
  "/settings": Number(ui.updateReady),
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
</script>

<template>
  <div
    class="h-dvh overflow-hidden flex flex-col [--tp-mobile-nav-offset:calc(4.75rem_+_env(safe-area-inset-bottom))]"
    :class="{ 'tp-resizing': resizing }"
  >
    <!-- header -->
    <header
      v-if="!onboarding"
      class="sticky top-0 z-30 tp-panel border-x-0 border-t-0 rounded-none flex items-center gap-1.5 px-2 sm:gap-2 sm:px-3 min-h-13 shrink-0 flex-wrap py-1"
    >
      <UButton
        :icon="
          sidebarOpen ? 'i-lucide-panel-left-close' : 'i-lucide-panel-left-open'
        "
        variant="ghost"
        size="sm"
        class="hidden md:inline-flex rtl:rotate-180"
        :aria-label="t('common.menu')"
        @click="sidebarOpen = !sidebarOpen"
      />
      <NuxtLink
        to="/"
        class="flex items-center gap-2 font-bold tracking-wide"
        aria-label="Telepatty"
      >
        <img
          :src="appIcon"
          alt=""
          width="24"
          height="24"
          class="size-6 shrink-0"
        />
        <span :class="{ 'max-[380px]:text-xs': ui.updateReady || ui.updateState !== 'idle' }">Telepatty</span>
      </NuxtLink>
      <UBadge v-if="!inAccountFlow" :color="connColor" variant="subtle" size="sm" class="tp-mono" role="status">
        {{ connLabel }}
      </UBadge>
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
      <div class="flex-1" />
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
      <NuxtLink to="/settings" class="relative"
        ><UButton
          icon="i-lucide-settings"
          variant="ghost"
          size="sm"
          :aria-label="t('nav.settings')"
      />
        <span v-if="ui.updateReady" class="absolute end-0 top-0 size-2 rounded-full bg-error" :aria-label="t('notifications.updateReady')" />
      </NuxtLink>
    </header>

    <div class="flex flex-1 min-h-0">
      <!-- desktop sidebar (collapsible + drag-resizable like Telegram) -->
      <nav
        v-if="!inAccountFlow"
        v-show="sidebarOpen"
        class="hidden md:flex shrink-0 relative flex-col gap-1 p-3 border-e border-(--tp-border)"
        :style="{ width: `${sidebarWidth}px` }"
        aria-label="main"
      >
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
        <!-- drag handle -->
        <div
          class="absolute top-0 bottom-0 end-0 w-1.5 cursor-col-resize touch-none hover:bg-(--tp-accent)/20 transition-colors"
          :aria-label="t('common.resize')"
          @pointerdown="onResizeStart"
        />
      </nav>

      <aside
        v-if="inChatWorkspace"
        class="hidden lg:flex w-[clamp(16rem,26vw,24rem)] shrink-0 flex-col border-e border-(--tp-border) bg-(--tp-panel)/45"
        :aria-label="t('chats.title')"
      >
        <ChatList :focus-search="!inChat" />
      </aside>

      <main ref="mainContent" class="flex-1 min-w-0 flex flex-col min-h-0">
        <slot />
      </main>
    </div>

    <!-- mobile bottom nav -->
    <nav
      v-if="!inChat && !inAccountFlow"
      class="md:hidden shrink-0 tp-mobile-nav-shell"
      :aria-label="t('nav.primary')"
    >
      <div class="tp-mobile-nav">
        <NuxtLink
          v-for="n in nav"
          :key="n.to"
          :to="n.to"
          :aria-current="currentNav(n.to)"
          class="tp-mobile-nav-link"
        >
          <span class="tp-mobile-nav-icon">
            <UIcon :name="n.icon" class="size-5" />
            <NavBadge :count="counts[n.to] || 0" class="absolute -top-1 -end-2" />
          </span>
          <span>{{ t(n.label) }}</span>
        </NuxtLink>
      </div>
    </nav>

    <ClientOnly>
      <InstallBanner v-if="!inAccountFlow && install.shouldShowBanner.value" />
      <NotificationBanner v-if="!inAccountFlow && !permissionPrompt.state.open" />
      <UpdateWatcher />
      <!-- the single reusable, dismissible permission prompt (friends/onboarding/settings call suggest()) -->
      <PermissionPrompt />
      <!-- forced multi-tab guard: full-screen block when another tab holds the account -->
      <TabGuard v-if="identity.ready && !ui.isMainTab" />
    </ClientOnly>
  </div>
</template>

<style scoped>
.tp-mobile-nav-shell {
  padding: 0.35rem 0.625rem max(0.5rem, env(safe-area-inset-bottom));
  padding-left: max(0.625rem, env(safe-area-inset-left));
  padding-right: max(0.625rem, env(safe-area-inset-right));
}

.tp-mobile-nav {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.25rem;
  padding: 0.25rem;
  border: 1px solid color-mix(in srgb, var(--tp-accent) 20%, var(--tp-border));
  border-radius: 1.25rem;
  background: linear-gradient(160deg, color-mix(in srgb, var(--tp-accent) 9%, var(--tp-panel)), var(--tp-panel) 65%);
  box-shadow: 0 0.5rem 1.5rem -0.5rem color-mix(in srgb, var(--tp-accent) 18%, var(--tp-bg));
}

.tp-mobile-nav-link {
  --nav-highlight: color-mix(in srgb, var(--tp-accent) 48%, var(--ui-text));
  display: flex;
  min-height: 3.125rem;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.15rem;
  border: 1px solid transparent;
  border-radius: 1rem;
  color: var(--ui-text-muted);
  font-size: clamp(0.625rem, 3.1vw, 0.75rem);
  font-weight: 600;
  line-height: 1.3;
  text-align: center;
  transition: background-color 160ms ease, color 160ms ease, transform 160ms ease;
}

.tp-mobile-nav-link[aria-current] {
  color: var(--nav-highlight);
  border-color: color-mix(in srgb, var(--tp-accent) 24%, transparent);
  background: color-mix(in srgb, var(--tp-accent) 13%, var(--tp-panel));
}

.tp-mobile-nav-link:focus-visible {
  outline: 2px solid var(--nav-highlight);
  outline-offset: -2px;
}

.tp-mobile-nav-link:active {
  transform: scale(0.96);
}

.tp-mobile-nav-icon {
  position: relative;
  display: grid;
  width: 2.5rem;
  height: 1.6rem;
  place-items: center;
  border-radius: 0.65rem;
}

.tp-mobile-nav-link[aria-current] .tp-mobile-nav-icon {
  background: color-mix(in srgb, var(--tp-accent) 15%, transparent);
}

</style>
