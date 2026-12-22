<script setup lang="ts">
import { nsecEncode, hexToBytes } from '~~/core/crypto'
import { getDb } from '~~/core/db'

const identity = useIdentityStore()
const ui = useUiStore()
const install = useInstall()
const settings = useSettingsStore()
const effectEnabled = useVisualEffects()
const router = useRouter()
const { t } = useI18n()
const toast = useToast()
const appIcon = useAppIcon()

type Step = 'identity' | 'name' | 'backup'
const step = ref<Step>('identity')
const name = ref('')
const nsecShown = ref('')
const backupChecked = ref(false)
const wantLock = ref(false)
const pass = ref('')
const pass2 = ref('')
const busy = ref(false)
const restoreMode = ref(false)
const restoreNsec = ref('')

/**
 * Username validation (requirement): ONLY Persian letters, English letters and
 * digits are accepted — no spaces, no punctuation, no separators. The input is
 * sanitized on every keystroke, so forbidden characters never make it into the
 * saved display name in the first place.
 */
const NAME_ALLOWED = /[^A-Za-z\u0621-\u064A\u0672-\u06D3\u0660-\u06690-9]/g
watch(name, (v) => {
  const cleaned = v.replace(NAME_ALLOWED, '')
  if (cleaned !== v) name.value = cleaned
})
const nameValid = computed(() => /^[A-Za-z\u0621-\u064A\u0672-\u06D3\u0660-\u06690-9]+$/.test(name.value.trim()))
const nameInvalid = computed(() => name.value.length > 0 && !nameValid.value)

const scrollArea = ref<HTMLElement>()
watch(step, () => { if (scrollArea.value) scrollArea.value.scrollTop = 0 })

function begin(restore: boolean) {
  restoreMode.value = restore
  restoreNsec.value = ''
  step.value = 'name'
}

const create = async () => {
  if (busy.value || !passValid.value || nameInvalid.value) return
  busy.value = true
  try {
    await settings.persist()
    const lockPass = wantLock.value && pass.value ? pass.value : undefined
    if (restoreMode.value) {
      const ok = await identity.restore(restoreNsec.value.trim(), name.value, lockPass)
      if (!ok) {
        toast.add({ title: t('onboarding.restoreInvalid'), color: 'error' })
        return
      }
      restoreNsec.value = ''
      await finish()
      return
    }
    await identity.create(name.value, lockPass)
    nsecShown.value = nsecEncode(hexToBytes(identity.skHex))

    step.value = 'backup'
  } catch {
    toast.add({ title: t('onboarding.setupFailed'), color: 'error' })
  } finally {
    busy.value = false
  }
}

const passValid = computed(() => !wantLock.value || (pass.value.length >= 8 && pass.value === pass2.value))

const finish = async () => {
  const pending = await getDb().settings.get('pendingInvite')
  await getDb().settings.delete('pendingInvite')
  useTheme().apply()
  if (install.shouldShowBanner.value) install.dismiss()
  await router.replace('/')
  if (ui.pendingInvite) {
    const query = Object.fromEntries(new URLSearchParams(ui.pendingInvite))
    ui.pendingInvite = null
    await router.push({ path: '/add', query })
  } else if (pending) {
    const v = pending.value as { pk: string }
    void router.push(`/add?k=${v.pk}`)
  }
  // persistent storage after identity creation: suggested from THIS gesture,
  // dismissible, and never nagged again for days
  void usePermissionPrompt().suggest('persistent-storage')
}

const lockErr = computed(() =>
  wantLock.value ? (pass.value.length < 8 && pass.value ? t('onboarding.lockTooShort') : pass.value && pass.value !== pass2.value ? t('onboarding.lockMismatch') : '') : '',
)

const copyNsec = async () => {
  try {
    await navigator.clipboard.writeText(nsecShown.value)
    toast.add({ title: t('common.copied'), color: 'neutral' })
  } catch {
    toast.add({ title: t('onboarding.copyManually'), color: 'warning' })
  }
}

/* tab title: «به Telepatty خوش آمدید» (already names the app — no suffix) */
usePageTitle(() => t('onboarding.welcome'))
</script>


<template>
  <div ref="scrollArea" class="tp-welcome flex-1 overflow-y-auto overflow-x-hidden px-4">
    <div class="mx-auto flex min-h-full w-full max-w-[27rem] flex-col justify-center py-5">
      <div class="mb-4 flex items-center justify-between gap-3 px-1">
        <div class="flex items-center gap-2 font-bold" dir="ltr">
          <img :src="appIcon" alt="" width="30" height="30" class="size-8">
          Telepatty
        </div>
        <UButton
          variant="ghost" color="neutral" icon="i-lucide-languages"
          :label="settings.language === 'fa' ? 'English' : 'فارسی'"
          @click="settings.update({ language: settings.language === 'fa' ? 'en' : 'fa' })"
        />
      </div>
      <section class="tp-setup relative isolate flex flex-col gap-4 rounded-3xl border border-(--tp-border) p-5 sm:p-6">
        <CanvasEffect v-if="step === 'identity' && effectEnabled('flameWrap')" name="flameWrap" />
        <template v-if="step === 'identity'">
          <div class="text-center">
            <h1 class="text-xl font-bold">{{ t('onboarding.welcome') }}</h1>
            <p class="mt-1 text-sm leading-6 text-muted">{{ t('onboarding.intro') }}</p>
          </div>
          <InstallBanner inline />
          <div class="flex items-start gap-2.5 text-sm leading-6">
            <UIcon name="i-lucide-hard-drive" class="mt-0.5 size-5 shrink-0 text-muted" />
            <p>
              <strong class="block">{{ t('onboarding.storageTitle') }}</strong>
              <span class="text-muted">{{ t(install.standalone.value ? 'onboarding.appStorage' : 'onboarding.browserStorage') }}</span>
            </p>
          </div>
          <div class="flex flex-col gap-1">
            <UButton block size="lg" class="min-h-11" :label="t('onboarding.create')" @click="begin(false)" />
            <UButton block variant="ghost" class="min-h-11" :label="t('onboarding.restore')" @click="begin(true)" />
          </div>
        </template>

        <template v-else>
          <div v-if="!restoreMode" class="flex gap-2" aria-hidden="true">
            <span class="h-1 flex-1 rounded-full bg-primary" />
            <span class="h-1 flex-1 rounded-full" :class="step === 'backup' ? 'bg-primary' : 'bg-elevated'" />
          </div>
          <form v-if="step === 'name'" class="flex flex-col gap-4" @submit.prevent="create">
            <h1 class="text-xl font-bold">{{ t(restoreMode ? 'onboarding.restoreTitle' : 'onboarding.nameTitle') }}</h1>
            <template v-if="restoreMode">
              <UFormField :label="t('onboarding.restorePaste')">
                <UTextarea v-model="restoreNsec" :rows="3" dir="ltr" placeholder="nsec1…" class="w-full font-mono" autocomplete="off" :spellcheck="false" />
              </UFormField>
              <p class="text-sm leading-6 text-muted">{{ t('onboarding.restoreHint') }}</p>
            </template>
            <UFormField :label="t('onboarding.nameLabel')" :hint="t('common.optional')" :help="t('onboarding.nameRule')" :error="nameInvalid ? t('onboarding.nameInvalid') : undefined">
              <UInput v-model="name" maxlength="64" size="xl" class="w-full" dir="auto" autocomplete="nickname" />
            </UFormField>
            <USwitch v-model="wantLock" :label="t('onboarding.lockTitle')" :description="t('onboarding.lockHint')" />
            <template v-if="wantLock">
              <UInput v-model="pass" type="password" autocomplete="new-password" :placeholder="t('onboarding.lockPass')" />
              <UInput v-model="pass2" type="password" autocomplete="new-password" :placeholder="t('onboarding.lockPassConfirm')" />
              <p v-if="lockErr" class="text-xs text-error">{{ lockErr }}</p>
            </template>
            <UButton type="submit" size="lg" block class="min-h-11" :loading="busy"
              :label="t(restoreMode ? 'onboarding.restoreTitle' : 'onboarding.continue')"
              :disabled="busy || (restoreMode && !restoreNsec.trim()) || !passValid || nameInvalid" />
            <UButton type="button" :label="t('common.back')" variant="ghost" block :disabled="busy" @click="step = 'identity'" />
          </form>

          <template v-else>
            <h1 class="flex items-center gap-2 text-xl font-bold">
              <UIcon name="i-lucide-key-round" class="size-6 shrink-0 text-primary" />
              {{ t('onboarding.backupTitle') }}
            </h1>
            <p class="text-sm leading-6">{{ t('onboarding.backupWarn') }}</p>
            <div class="flex flex-col gap-3 rounded-xl border border-(--tp-border) bg-(--tp-bg) p-3">
              <p class="tp-mono text-sm break-all select-all" dir="ltr">{{ nsecShown }}</p>
              <UButton block icon="i-lucide-copy" :label="t('onboarding.copyKey')" variant="soft" @click="copyNsec" />
            </div>
            <p class="text-sm leading-6 text-muted">{{ t('onboarding.restoreHint') }}</p>
            <UCheckbox v-model="backupChecked" :label="t('onboarding.backupDone')" />
            <UButton :label="t('onboarding.finish')" size="lg" class="min-h-11" block :disabled="!backupChecked" @click="finish" />
          </template>
        </template>
      </section>
      <details class="mt-3 px-2 text-xs leading-5 text-muted">
        <summary class="cursor-pointer py-2 text-center">{{ t('onboarding.privacyTitle') }}</summary>
        <p>{{ t('onboarding.privacyBody') }}</p>
      </details>
    </div>
  </div>
</template>

<style scoped>
.tp-welcome {
  background: radial-gradient(ellipse at 50% 20%, color-mix(in srgb, var(--tp-accent) 9%, transparent), transparent 70%);
  padding-block: env(safe-area-inset-top) env(safe-area-inset-bottom);
}
.tp-setup {
  background: color-mix(in srgb, var(--tp-panel) 94%, transparent);
  box-shadow: 0 16px 60px rgb(0 0 0 / 10%);
}
</style>
