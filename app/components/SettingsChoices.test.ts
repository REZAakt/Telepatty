import { mount } from '@vue/test-utils'
import { useId } from 'vue'
import { expect, it, vi } from 'vitest'
import SettingsChoices from './SettingsChoices.vue'

it('keeps groups independent and reflects the stored choice', async () => {
  vi.stubGlobal('useId', useId)
  const view = mount({
    components: { SettingsChoices },
    data: () => ({
      items: [{ value: 'en', label: 'English' }, { value: 'fa', label: 'فارسی' }],
      language: 'en',
    }),
    template: `<div>
      <SettingsChoices label="Language" :items="items" v-model="language" />
      <SettingsChoices label="Second" :items="items" model-value="en" />
    </div>`,
  })
  try {
    const radios = view.findAll<HTMLInputElement>('input[type="radio"]')
    expect(radios.map(r => r.element.checked)).toEqual([true, false, true, false])
    expect(radios[0]!.element.name).not.toEqual(radios[2]!.element.name)
    await radios[1]!.setValue(true)
    expect(view.vm.language).toBe('fa')
    expect(radios.map(r => r.element.checked)).toEqual([false, true, true, false])
  } finally {
    view.unmount()
    vi.unstubAllGlobals()
  }
})
