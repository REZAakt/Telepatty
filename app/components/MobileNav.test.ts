import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import MobileNav from './MobileNav.vue'

function menu(rtl = false) {
  const items = ['/', '/Magazine', '/friends', '/settings'].map(to => ({ to, label: to, icon: '' }))
  const wrapper = mount(MobileNav, {
    props: { items, counts: {}, active: 0, preview: null, rtl },
    global: {
      mocks: { $t: (key: string) => key },
      stubs: { NuxtLink: { template: '<a><slot /></a>' }, UIcon: true, NavBadge: true },
    },
  })
  const track = wrapper.get<HTMLElement>('.track')
  track.element.setPointerCapture = vi.fn()
  vi.spyOn(track.element, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 0, 320, 50))
  const pointer = (type: string, clientX: number) => track.trigger(type, {
    clientX, pointerId: 5, isPrimary: true, button: 0, pointerType: 'touch',
  })
  return { wrapper, pointer }
}

describe('mobile navigation', () => {
  it.each([false, true])('previews the tab under the finger, navigating once on release (rtl=%s)', async rtl => {
    const { wrapper, pointer } = menu(rtl)
    const destination = rtl ? 130 : 210
    await pointer('pointerdown', rtl ? 290 : 50)
    await pointer('pointermove', destination)
    expect(wrapper.get('.selected').text()).toBe('/friends')
    expect(wrapper.emitted('select')).toBeUndefined()
    await pointer('pointerup', destination)
    expect(wrapper.emitted('select')).toEqual([['/friends']])
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })
    wrapper.get('a').element.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(true)
  })

  it('leaves taps to the link and restores the active tab after cancellation', async () => {
    const { wrapper, pointer } = menu()
    await pointer('pointerdown', 52)
    await pointer('pointerup', 54)
    await pointer('pointerdown', 50)
    await pointer('pointermove', 280)
    await pointer('pointercancel', 280)
    expect(wrapper.get('.selected').text()).toBe('/')
    expect(wrapper.emitted('select')).toBeUndefined()
  })
})
