import { describe, expect, it } from 'vitest'
import { allowsEffect, createQualityMonitor, effectiveQuality, initialQuality } from './effect-quality'
import { DEFAULT_APPEARANCE as base } from './theme'
import { sanitizePartialSettings } from './prefs'

describe('adaptive effects', () => {
  it('uses only available device hints and handles missing information', () => {
    expect(initialQuality()).toBe('full')
    expect(initialQuality(8, 2)).toBe('light')
    expect(initialQuality(2)).toBe('light')
    expect(initialQuality(8, 8)).toBe('full')
  })
  it('respects manual control, individual exclusions and reduced motion', () => {
    const manual = { ...base, autoEffects: false, droplets: false }
    expect(effectiveQuality(manual, false, 'off')).toBe('full')
    expect(effectiveQuality(manual, true, 'full')).toBe('off')
    expect(effectiveQuality({ ...base, effectsEnabled: false }, false, 'full')).toBe('off')
    expect(effectiveQuality({ ...base, reducedMotion: true }, false, 'full')).toBe('off')
    expect(effectiveQuality(base, false, 'light')).toBe('light')
    expect(allowsEffect('light', 'droplets')).toBe(false)
    expect(allowsEffect('off', 'cloth')).toBe(false)
    expect(allowsEffect('light', 'particleScroll')).toBe(true)
    expect(manual.droplets).toBe(false)
  })
  it('ignores a single stall and requires sustained recovery', () => {
    const sample = createQualityMonitor('full')
    expect(sample(12)).toEqual({ quality: 'full', confirmSlow: true })
    expect(sample(60).quality).toBe('full')
    expect(sample(30).quality).toBe('full')
    expect(sample(30).quality).toBe('light')
    expect(sample(16).quality).toBe('light')
    expect(sample(16).quality).toBe('off')
    expect([60,60,60,60,60,60].map(fps => sample(fps).quality))
      .toEqual(['off','off','light','light','light','full'])
  })
  it('does not oscillate on 30 fps displays', () => {
    const sample = createQualityMonitor('light')
    for (let i = 0; i < 10; i++) expect(sample(30).quality).toBe('light')
  })
  it('migrates existing choices without re-enabling disabled effects', () => {
    const saved = sanitizePartialSettings({ appearance: { effectsEnabled: false, blaze: false } })
    expect(saved.appearance).toMatchObject({ autoEffects: true, effectsEnabled: false, blaze: false })
  })
})
