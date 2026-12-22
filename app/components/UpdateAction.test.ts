import { afterEach, expect, it, vi } from 'vitest'
import { computed, reactive, ref, watch } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import fa from '../../i18n/locales/fa.json'
import en from '../../i18n/locales/en.json'
import UpdateAction from './UpdateAction.vue'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function setup(online = true, path = '/', messages = fa) {
  const ui = reactive({ updateState: 'idle', updateIssue: null as string | null, hasUpdate: true })
  const update = vi.fn().mockRejectedValue(new TypeError('network unavailable'))
  const registration = Object.assign(new EventTarget(), { active: {}, update, installing: null as ServiceWorker | null })
  const getRegistration = vi.fn().mockResolvedValue(registration)
  const t = (key: string) => key.startsWith('update.') ? messages.update[key.slice(7) as keyof typeof fa.update] : key
  const globals = {
    computed, ref, watch, useI18n: () => ({ t }), useUiStore: () => ui,
    useRuntimeConfig: () => ({ app: { baseURL: '/' } }), useRoute: () => ({ path }),
    navigator: { onLine: online, serviceWorker: { getRegistration } },
  }
  for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value)
  const wrapper = mount(UpdateAction, {
    props: { compact: true },
    global: { stubs: {
      UIcon: true,
      UModal: { props: ['open', 'description'], template: '<section v-if="open">{{ description }}<slot name="footer" /></section>' },
      UButton: { props: ['label'], template: '<button>{{ label }}</button>' },
    } },
  })
  return { ui, wrapper, update, registration }
}

it('explains blocked downloads in the header and retries without changing pages', async () => {
  const { wrapper, update } = setup()
  await wrapper.get('button').trigger('click')
  await flushPromises()
  expect(wrapper.get('section').text()).toContain(fa.update.vpnHint)
  await wrapper.get('section button').trigger('click')
  await flushPromises()
  expect(update).toHaveBeenCalledTimes(2)
  wrapper.unmount()
})

it('shows the retry dialog even when the header button is hidden on the install page', async () => {
  const { wrapper, ui } = setup(true, '/settings/install', en)
  ui.updateState = 'failed'
  ui.hasUpdate = false
  await flushPromises()
  expect(wrapper.get('section').text()).toContain(en.update.unchangedBody)
  expect(wrapper.text()).toContain(en.update.vpnHint)
  wrapper.unmount()
})

it('keeps an offline failure distinct from a blocked server', async () => {
  const { wrapper, update } = setup(false)
  await wrapper.get('button').trigger('click')
  await flushPromises()
  expect(wrapper.get('section').text()).toContain(fa.update.offlineBody)
  expect(wrapper.text()).not.toContain('VPN')
  expect(update).not.toHaveBeenCalled()
  wrapper.unmount()
})

it.each(['pending', 'install'])('keeps VPN guidance when a started download ends in %s', async issue => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const { wrapper, ui, registration } = setup()
  const worker = Object.assign(new EventTarget(), { state: 'installing' })
  registration.installing = worker as ServiceWorker
  await wrapper.get('button').trigger('click')
  await flushPromises()
  if (issue === 'pending') await vi.advanceTimersByTimeAsync(45_000)
  else {
    worker.state = 'redundant'
    worker.dispatchEvent(new Event('statechange'))
  }
  await flushPromises()
  expect(ui.updateIssue).toBe(issue)
  expect(wrapper.get('section').text()).toContain(fa.update.vpnHint)
  wrapper.unmount()
})
