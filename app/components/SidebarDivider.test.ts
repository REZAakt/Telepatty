import { mount } from '@vue/test-utils'
import { onBeforeUnmount } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import SidebarDivider from './SidebarDivider.vue'

afterEach(() => { vi.unstubAllGlobals() })

it.each([false, true])('resizes with the pointer and keyboard and ends a cancelled drag (rtl=%s)', async rtl => {
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))
  vi.stubGlobal('onBeforeUnmount', onBeforeUnmount)
  const handle = mount(SidebarDivider, {
    props: { rtl, label: 'Chats', controls: 'chat-sidebar', value: 300, min: 264, max: 520 },
  })
  const el = handle.element as HTMLElement
  el.setPointerCapture = vi.fn()
  const direction = rtl ? -1 : 1
  const pointer = (type: string, distance: number) =>
    handle.trigger(type, { button: 0, pointerId: 3, clientX: 350 + direction * distance })
  await pointer('pointerdown', 0)
  expect(el.setPointerCapture).toHaveBeenCalledWith(3)
  await pointer('pointermove', 45)
  await pointer('pointermove', 500)
  await pointer('pointermove', -200)
  await pointer('pointercancel', 0)
  await pointer('pointermove', 100)
  expect(handle.emitted('dragging')).toEqual([[true], [false]])
  await handle.trigger(rtl ? 'keydown.left' : 'keydown.right')
  expect(handle.emitted('resize')).toEqual([[345], [520], [264], [316]])
  handle.unmount()
})
