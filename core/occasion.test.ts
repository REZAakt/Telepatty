import { describe, expect, it } from 'vitest'
import { occasionAt } from './occasion'

describe('header occasions in Tehran', () => {
  const at = (date: string) => occasionAt(Date.parse(date + 'T12:00:00+03:30'))
  it.each([
    ['2027-01-30', 'sadeh'],
    ['2027-07-04', 'tirgan'],
    ['2027-10-08', 'mehrgan'],
  ])('shows a seven-day celebration around %s', (date, name) => {
    const noon = Date.parse(date + 'T12:00:00+03:30')
    for (let offset = -4; offset <= 4; offset++) {
      expect(occasionAt(noon + offset * 86_400_000)).toBe(Math.abs(offset) <= 3 ? name : undefined)
    }
  })
  it('uses the entire first fortnight, including the leap Esfand boundary', () => {
    expect(at('2025-03-20')).not.toBe('nowruz')
    expect(at('2025-03-21')).toBe('nowruz')
    expect(at('2025-04-03')).toBe('nowruz')
    expect(at('2025-04-04')).toBeUndefined()
    expect(occasionAt(Date.parse('2027-03-20T20:29:59Z'))).not.toBe('nowruz')
    expect(occasionAt(Date.parse('2027-03-20T20:30:00Z'))).toBe('nowruz')
  })
  it('finds the eve of the last Wednesday even when Nowruz falls on Wednesday', () => {
    expect(at('2024-03-12')).toBe('fire')
    expect(at('2024-03-19')).toBeUndefined()
    expect(at('2027-03-10')).toBeUndefined()
    expect(at('2027-03-11')).toBe('fire')
    expect(at('2027-03-16')).toBe('fire')
    expect(at('2027-03-17')).toBe('fire')
    expect(at('2027-03-18')).toBeUndefined()
  })
  it('spans the month boundary for Yalda and keeps the memorial separate', () => {
    expect(at('2026-12-17')).toBeUndefined()
    for (let d = 18; d <= 24; d++) expect(at('2026-12-' + d)).toBe('yalda')
    expect(at('2026-12-25')).toBeUndefined()
    expect(at('2026-12-26')).toBe('bam')
    expect(at('2027-01-01')).toBe('bam')
    expect(at('2027-01-02')).toBeUndefined()
  })
})
