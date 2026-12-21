import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import MobileNav from './MobileNav.vue'
import Ripple from './canvasui/Ripple.vue'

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
  it('moves labels and icons from the touch outward and stops them on unmount', async () => {
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    try {
      const wrapper = mount({
        components: { Ripple },
        template: '<nav><Ripple /><span data-wave="label">Far</span><span data-wave="icon">Near</span></nav>',
      })
      const cancel = vi.fn()
      const animate = vi.fn((_frames: Keyframe[], _options: KeyframeAnimationOptions) => ({ cancel }))
      Object.defineProperty(wrapper.get('canvas').element, 'animate', { value: vi.fn() })
      for (const part of wrapper.findAll<HTMLElement>('[data-wave]')) {
        const left = part.text() === 'Far' ? 10 : 260
        vi.spyOn(part.element, 'getBoundingClientRect').mockReturnValue(new DOMRect(left, 0, 20, 20))
        Object.defineProperty(part.element, 'animate', { value: animate })
      }
      await wrapper.trigger('pointerdown', { clientX: 270, clientY: 10 })
      expect(animate).toHaveBeenCalledTimes(2)
      expect(animate.mock.calls[0]![1].delay).toBeGreaterThan(0)
      expect(animate.mock.calls[1]![1].delay).toBe(0)
      wrapper.unmount()
      expect(cancel).toHaveBeenCalledTimes(2)
    } finally {
      context.mockRestore()
    }
  })

  it('keeps the navigation interactive and removes the fallback listener without WebGL', async () => {
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const animate = vi.fn()
    try {
      const wrapper = mount({ components: { Ripple }, template: '<nav><Ripple /><button>Chats</button></nav>' })
      const button = wrapper.get('button')
      const canvas = wrapper.get('canvas')
      Object.defineProperty(canvas.element, 'animate', { value: animate })
      await button.trigger('pointerdown', { clientX: 20, clientY: 10 })
      expect(animate).toHaveBeenCalledOnce()
      const track = wrapper.element
      wrapper.unmount()
      track.dispatchEvent(new PointerEvent('pointerdown'))
      expect(animate).toHaveBeenCalledOnce()
    } finally {
      context.mockRestore()
    }
  })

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
