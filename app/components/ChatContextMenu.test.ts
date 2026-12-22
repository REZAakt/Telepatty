import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import ChatContextMenu from './ChatContextMenu.vue'

afterEach(() => { vi.unstubAllGlobals() })

function openMenu(hasFriend = true) {
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))
  return mount(ChatContextMenu, {
    props: { x: 40, y: 60, pinned: false, chatName: 'Test', muted: false, hasFriend },
    global: { stubs: { teleport: true, UIcon: true } },
  })
}

it('keeps the menu open while moving the mouse and archives the intended row', async () => {
  const menu = openMenu()
  try {
    for (const clientX of [12, 60]) {
      window.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'mouse', clientX, clientY: 20 }))
    }
    expect(menu.emitted('close')).toBeUndefined()
    await menu.findAll('button').find(item => item.text() === 'friends.archive')!.trigger('click')
    expect(menu.emitted('archive')).toHaveLength(1)
    expect(menu.emitted('close')).toHaveLength(1)
  } finally {
    menu.unmount()
  }
})

it('offers archive and delete on a thread without a contact, and dismisses on Escape', () => {
  const menu = openMenu(false)
  try {
    expect(menu.findAll('button').map(b => b.text())).toEqual(['friends.archive', 'chats.deleteChat'])
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(menu.emitted('close')).toHaveLength(1)
  } finally {
    menu.unmount()
  }
})
