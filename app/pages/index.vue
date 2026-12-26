<script setup lang="ts">
definePageMeta({ alias: ['/en'] })
const identity = useIdentityStore()
const { t } = useI18n()
if (identity.exists) usePageTitle(() => t('chats.title'))
</script>

<template>
  <LazyPublicHome v-if="!identity.exists" />
  <div v-else class="flex flex-1 min-h-0 flex-col">
    <div class="flex flex-1 min-h-0 flex-col lg:hidden">
      <ChatList focus-search />
    </div>
    <div class="hidden lg:flex flex-1 min-h-0 items-center justify-center p-8">
      <section class="welcome-chat">
        <div class="chat-art" aria-hidden="true" dir="ltr">
          <div class="sample"><UIcon name="i-lucide-message-circle-more" /><i /></div>
          <div class="sample answer"><i /><UIcon name="i-lucide-check-check" /></div>
          <span><UIcon name="i-lucide-send" /></span>
        </div>
        <h1>{{ t('chats.startConversation') }}</h1>
        <p>{{ t('chats.selectConversation') }}</p>
        <UButton to="/friends" size="lg" icon="i-lucide-square-pen" :label="t('chats.newChat')" />
      </section>
    </div>
  </div>
</template>

<style scoped>
.welcome-chat {
  --a: var(--tp-accent);
  --edge: color-mix(in srgb,var(--a) 25%,var(--tp-border));
  --glow: color-mix(in srgb,var(--a) 14%,transparent);
  display:grid; justify-items:center; text-align:center;
  width:min(100%,32rem); padding:2rem 1.25rem;
  background:radial-gradient(ellipse closest-side at 50% 37%,var(--glow),transparent);
}
.welcome-chat h1 {font-size:clamp(1.35rem,2vw,1.9rem);font-weight:800}
.welcome-chat p {max-width:34ch;line-height:1.8;margin:.5rem 0 1.4rem;color:var(--ui-text-muted)}
.welcome-chat a {border-radius:14px;padding:.8rem 1.5rem}
.chat-art {width:240px;height:160px;position:relative;margin-bottom:24px}
.chat-art::before,.chat-art::after {content:"";position:absolute;inset:12px -10px;border:1px dashed var(--edge);border-radius:50%;transform:rotate(-21deg)}
.chat-art::after {inset:-6px -38px;border:1px solid var(--glow)}
.sample,.chat-art>span {position:absolute;z-index:1;display:flex;align-items:center;gap:14px;box-shadow:0 15px 28px #0002}
.sample {top:26px;left:13px;padding:16px 20px;color:var(--a);background:var(--tp-panel);border:1px solid var(--edge);border-radius:22px 22px 22px 5px;transform:rotate(-6deg);font-size:26px}
.sample i {width:78px;height:6px;border-radius:10px;background:currentColor;opacity:.45}
.answer {top:88px;left:66px;border-radius:22px 22px 5px 22px;color:var(--tp-bg);background:linear-gradient(135deg,color-mix(in srgb,var(--a) 65%,white),var(--a));transform:rotate(4deg)}
.chat-art>span {top:2px;right:15px;background:var(--tp-panel);color:var(--a);border:1px solid var(--edge);padding:13px;border-radius:50%;font-size:24px}
@media(prefers-reduced-motion:no-preference) {
  html:not(.tp-reduced-motion,.tp-effects-off) .sample {animation:float-chat 4s ease-in-out infinite alternate}
  html:not(.tp-reduced-motion,.tp-effects-off) .answer {animation-delay:-3s}
}
@keyframes float-chat {to{translate:0 -7px}}
</style>
