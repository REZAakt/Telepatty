<script setup lang="ts">
import { disablePush, enablePush, pushConfigured, pushEnabled, pushStatus, testPush } from '../services/push'
/**
 * Permissions Center rows: live state, explanation, gesture-gated action.
 * Every row shows the REAL state (see usePermissions) and — for storage — the
 * actual usage/quota. A "not granted" storage never nags: the browser decides.
 */
const { t } = useI18n()
const toast = useToast()
const perms = usePermissions()

const settings = useSettingsStore()
const notifications = useNotifications()
const { isIOS, isAndroid, standalone } = useInstall()
const needsInstall = computed(() => isIOS.value && !standalone.value)
const deniedHint = computed(() => t(isIOS.value ? 'permissions.deniedHowIos'
  : isAndroid.value ? 'permissions.deniedHowAndroid' : 'permissions.deniedHow'))
const testing = ref(false)
const testResult = ref('')
async function testNotification() {
  testing.value = true
  try {
    if (pushStatus.value === 'active') {
      testResult.value = await testPush() ? 'permissions.pushQueued' : 'permissions.testFailed'
      return
    }
    const sent = await notifications.show({
      title: 'Telepatty', body: t('permissions.testBody'), to: '/settings/permissions',
    })
    testResult.value = sent ? 'permissions.testSent' : 'permissions.testFailed'
    if (!sent) await perms.refresh()
  } finally {
    testing.value = false
  }
}

const notifDenied = computed(() => perms.states.value.notifications === 'denied')
const cameraDenied = computed(() => perms.states.value.camera === 'denied')
const storageState = computed(() => perms.states.value['persistent-storage'])
const storagePersisted = computed(() => storageState.value === 'granted')
const storageNotGranted = computed(() => storageState.value === 'not-granted')

function bytes(n: number): string {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`
  if (n >= 1024) return `${Math.round(n / 1024)} KB`
  return `${n} B`
}
const usageText = computed(() => {
  const u = perms.usage.value
  if (!u || !u.quota) return ''
  return t('permissions.usage', { used: bytes(u.usage), quota: bytes(u.quota) })
})

const enableNotif = async () => {
  const res = await perms.requestNotifications()
  if (res === 'granted') toast.add({ title: t('permissions.notifications'), color: 'success' })
}

const enableCamera = async () => {
  const res = await perms.requestCamera()
  if (res === 'granted') toast.add({ title: t('permissions.camera'), color: 'success' })
}

const enableStorage = async () => {
  // Real feedback for BOTH outcomes — the browser decides, silence helps nobody.
  const res = await perms.requestPersistentStorage()
  if (res === 'granted') toast.add({ title: t('permissions.storagePersisted'), color: 'success' })
  else if (res === 'not-granted') toast.add({ description: t('permissions.storageNotGranted'), color: 'neutral' })
}

const checkAgain = () => void perms.refresh()

const stateLabel = (s: string) => t(`permissions.state.${s === 'not-granted' ? 'notGranted' : s}`)
const stateColor = (s: string) =>
  s === 'granted' ? 'success' : s === 'denied' ? 'error' : s === 'default' || s === 'not-granted' ? 'warning' : s === 'insecure' ? 'warning' : 'neutral'

/** explicit label keys — no dynamic `permissions.${name}` lookup that can miss */
const rows = computed(() => [
  { name: 'notifications' as const, labelKey: 'permissions.notifications', icon: 'i-lucide-bell', why: t('permissions.notifWhy'), action: enableNotif, supported: perms.states.value.notifications !== 'unsupported' },
  { name: 'camera' as const, labelKey: 'permissions.camera', icon: 'i-lucide-camera', why: t('permissions.cameraWhy'), action: enableCamera, supported: perms.states.value.camera !== 'unsupported' },
  { name: 'persistent-storage' as const, labelKey: 'permissions.storage', icon: 'i-lucide-hard-drive', why: t('permissions.storageWhy'), action: enableStorage, supported: storageState.value !== 'unsupported' },
  {
    name: 'clipboard' as const,
    labelKey: 'permissions.clipboard',
    icon: 'i-lucide-clipboard',
    why: t('permissions.clipboardWhy'),
    action: async () => {
      try {
        await navigator.clipboard.writeText(' ')
        toast.add({ title: t('permissions.clipboard'), color: 'neutral' })
      } catch {
        /* denied — the badge already says so */
      }
    },
    supported: perms.states.value.clipboard !== 'unsupported',
  },
])

let watching: Promise<() => void> | undefined
onMounted(() => {
  checkAgain()
  watching = perms.watchAll()
  window.addEventListener('focus', checkAgain)
  document.addEventListener('visibilitychange', checkAgain)
})
onUnmounted(() => {
  void watching?.then(stop => stop())
  window.removeEventListener('focus', checkAgain)
  document.removeEventListener('visibilitychange', checkAgain)
})
</script>

<template>
  <div class="flex flex-col gap-2">
    <template v-for="row in rows" :key="row.name">
      <div class="tp-panel p-3 flex items-center gap-3">
        <UIcon :name="row.icon" class="text-xl shrink-0" />
        <div class="flex-1 min-w-0">
          <p class="text-sm font-medium">{{ t(row.labelKey) }}</p>
          <p class="text-xs text-dimmed">{{ row.why }}</p>
        </div>
        <UBadge :color="stateColor(perms.states.value[row.name])" size="sm" variant="subtle">
          {{ stateLabel(perms.states.value[row.name]) }}
        </UBadge>
        <UButton v-if="!(row.name === 'notifications' && needsInstall) && row.supported && perms.canRequest(row.name)" size="sm" color="primary" variant="soft" :label="t('permissions.request')" @click="row.action" />
      </div>
      <template v-if="row.name === 'notifications'">
        <UAlert v-if="needsInstall" color="neutral" variant="soft" :description="t('permissions.iosNotInstalled')" />
        <UAlert v-else-if="notifDenied" color="error" variant="soft" icon="i-lucide-shield-x" :title="t('permissions.deniedTitle')" :description="deniedHint">
          <template #actions>
            <UButton size="sm" variant="soft" :label="t('common.check')" @click="checkAgain" />
          </template>
        </UAlert>
        <div v-else-if="perms.states.value.notifications === 'granted'" class="px-3 pb-2 space-y-2">
          <p v-if="!settings.notifMessages" class="text-sm">{{ t('permissions.messagesOff') }}</p>
          <template v-else>
            <div v-if="pushConfigured" class="space-y-2">
              <p class="text-sm font-medium">{{ t('permissions.pushTitle') }}</p>
              <p class="text-xs text-muted" role="status">{{ t('permissions.pushState.' + pushStatus) }}</p>
              <div v-if="pushStatus !== 'unsupported'" class="flex flex-wrap gap-2">
                <UButton v-if="pushStatus !== 'active'" size="sm" icon="i-lucide-bell-plus" :loading="pushStatus === 'busy'" :label="t('permissions.pushEnable')" @click="enablePush()" />
                <UButton v-if="pushEnabled" size="sm" variant="ghost" color="neutral" :disabled="pushStatus === 'busy'" :label="t('permissions.pushDisable')" @click="disablePush()" />
              </div>
            </div>
            <UButton size="sm" variant="soft" icon="i-lucide-bell-ring" :disabled="pushStatus === 'busy'" :loading="testing" :label="t('permissions.testNotification')" @click="testNotification" />
            <p v-if="testResult" role="status" class="text-xs">{{ t(testResult) }}</p>
          </template>
        </div>
      </template>
    </template>

    <!-- storage usage (navigator.storage.estimate) -->
    <div v-if="usageText" class="tp-panel p-3 flex items-center gap-3">
      <UIcon name="i-lucide-database" class="text-xl shrink-0" />
      <div class="min-w-0">
        <p class="text-xs">{{ usageText }}</p>
        <p class="text-[10px] text-dimmed">{{ t('permissions.storageWhy') }}</p>
      </div>
    </div>

    <UAlert v-if="cameraDenied" color="error" variant="soft" icon="i-lucide-shield-x" :title="t('permissions.camera')">
      <template #description>
        <p class="text-xs">{{ t('permissions.cameraDeniedHow') }}</p>
      </template>
      <template #actions>
        <UButton size="sm" variant="soft" :label="t('common.check')" @click="checkAgain" />
      </template>
    </UAlert>

    <!-- persistent storage: explain the browser-decided state, never nag -->
    <UAlert v-if="storageNotGranted" color="warning" variant="soft" icon="i-lucide-hard-drive" :description="t('permissions.storageNotGranted')">
      <template #actions>
        <UButton size="sm" variant="soft" :label="t('permissions.request')" @click="enableStorage" />
      </template>
    </UAlert>

    <UAlert v-if="storagePersisted" color="success" variant="soft" icon="i-lucide-database" :description="t('permissions.storagePersisted')" />
  </div>
</template>
