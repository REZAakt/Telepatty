import { describe, expect, it, vi } from 'vitest'
import { dailyProfileLine, profileLines } from './profile-lines'

describe('settings profile lines', () => {
  it('keeps the same line across visits, translations and reloads until local midnight', async () => {
    const morning = new Date(2026, 0, 1, 0, 1)
    const first = dailyProfileLine('fa', morning)
    expect(dailyProfileLine('en', morning)).toBe(profileLines.find(row => row[0] === first)?.[1])
    vi.resetModules()
    const fresh = await import('./profile-lines')
    expect(fresh.dailyProfileLine('fa', new Date(2026, 0, 1, 23, 59))).toBe(first)
    expect(fresh.dailyProfileLine('fa', new Date(2026, 0, 2))).not.toBe(first)
  })

  it.each(['fa', 'en'])('shows every %s line once per cycle', async (locale) => {
    expect(profileLines.length).toBeGreaterThanOrEqual(200)
    localStorage.removeItem('tp.profile-lines.v1')
    vi.resetModules()
    const { dailyProfileLine } = await import('./profile-lines')
    let day = 1
    const cycle = () => Array.from(profileLines, () => dailyProfileLine(locale, new Date(2027, 0, day++)))
    const first = cycle()
    const second = cycle()
    expect(new Set(first).size).toBe(profileLines.length)
    expect(new Set(second)).toEqual(new Set(first))
    expect(first.at(-1)).not.toBe(second[0])
  })
})
