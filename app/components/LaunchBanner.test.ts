import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import LaunchBanner from './LaunchBanner.vue'

afterEach(() => {
  vi.useRealTimers()
  localStorage.removeItem('tp.ph.2027-01-05.dismissed')
})

it('opens and expires on the Pacific launch day without reloading', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2027-01-05T11:30:59+03:30'))
  const view = mount(LaunchBanner, { props: { lang: 'fa' } })
  expect(view.find('aside').exists()).toBe(false)
  await vi.advanceTimersByTimeAsync(1000)
  expect(view.get('aside').attributes('dir')).toBe('rtl')
  expect(view.get('a').attributes('href')).toBe('https://www.producthunt.com/posts/telepatty')
  await vi.advanceTimersByTimeAsync(86340000)
  expect(view.find('aside').exists()).toBe(false)
  view.unmount()
})

it('remembers dismissal across remounts', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2027-01-06T03:00:00Z'))
  const open = () => mount(LaunchBanner, { props: { lang: 'en' as const } })
  const view = open()
  await vi.advanceTimersByTimeAsync(0)
  expect(view.text()).toContain('Share feedback')
  await view.get('button').trigger('click')
  expect(view.find('aside').exists()).toBe(false)
  view.unmount()
  const next = open()
  await vi.advanceTimersByTimeAsync(0)
  expect(next.find('aside').exists()).toBe(false)
  next.unmount()
})
