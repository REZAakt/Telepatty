<script setup lang="ts">
const identity = useIdentityStore()
const router = useRouter()
const { t } = useI18n()
const effectEnabled = useVisualEffects()

const pass = ref('')
const busy = ref(false)
const wrong = ref(false)

const ui = useUiStore()
const expired = ref(false)

onMounted(() => {
  expired.value = !!identity.sessionExpiresAt && identity.sessionExpiresAt < Date.now()
})

const unlock = async () => {
  if (!pass.value) return
  busy.value = true
  wrong.value = false
  try {
    const ok = await identity.unlock(pass.value)
    if (ok) {
      useTheme().apply()
      const invite = ui.pendingInvite
      ui.pendingInvite = null
      await router.replace(invite ? { path: '/add', query: Object.fromEntries(new URLSearchParams(invite)) } : ui.pendingChat || '/')
      ui.pendingChat = ''
    } else {
      wrong.value = true
    }
  } finally {
    busy.value = false
  }
}

/* tab title: «Telepatty قفل است» — the string already names the app, so
   pageTitle() does not append it again */
usePageTitle(() => t('lock.title'))
</script>

<template>
  <div class="flex-1 flex items-center justify-center overflow-x-clip p-6">
    <div class="tp-panel relative isolate p-6 max-w-sm w-full flex flex-col gap-4 text-center">
      <CanvasEffect v-if="effectEnabled('flameWrap')" name="flameWrap" />
      <UIcon name="i-lucide-lock-keyhole" class="text-4xl text-(--tp-accent) self-center" />
      <h1 class="text-lg font-bold">{{ t('lock.title') }}</h1>
      <p class="text-xs text-dimmed">{{ expired ? t('lock.expired') : t('lock.hint') }}</p>
      <form class="flex flex-col gap-2" @submit.prevent="unlock">
        <UInput v-model="pass" type="password" :placeholder="t('onboarding.lockPass')" v-autofocus-desktop :disabled="busy" />
        <p v-if="wrong" class="text-xs text-error">{{ t('lock.wrong') }}</p>
        <UButton type="submit" :label="t('lock.unlock')" color="primary" block :loading="busy" :disabled="busy || !pass" />
      </form>
    </div>
  </div>
</template>
