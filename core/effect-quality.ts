import type { AppearanceSettings, VisualEffect } from './theme'

export type Quality = 'off' | 'light' | 'full'

// Browser hints are optional and approximate. Never persist or transmit them.
export function initialQuality(cores?: number, memoryGB?: number): Quality {
  return (cores && cores <= 2) || (memoryGB && memoryGB <= 2) ? 'light' : 'full'
}

export function effectiveQuality(ap: AppearanceSettings, reduced: boolean, measured: Quality): Quality {
  if (!ap.effectsEnabled || ap.reducedMotion || reduced) return 'off'
  return ap.autoEffects ? measured : 'full'
}

export function allowsEffect(level: Quality, effect: VisualEffect) {
  // Cloth and the welcome border have inexpensive CSS versions.
  return level === 'full' || (level === 'light' &&
    (effect === 'particleScroll' || effect === 'cloth' || effect === 'flameWrap'))
}

export function createQualityMonitor(initial: Quality) {
  let quality = initial
  let slow = 0
  let smooth = 0
  return (fps: number) => {
    // Separate thresholds and multiple samples prevent a single stall or
    // a 30 Hz display from repeatedly toggling expensive effects.
    const struggling = (quality === 'full' && fps < 38) || (quality === 'light' && fps < 22)
    const recovering = (quality === 'off' && fps >= 30) || (quality === 'light' && fps >= 52)
    slow = struggling ? slow + 1 : 0
    smooth = recovering ? smooth + 1 : 0
    if (slow >= 2 || smooth >= 3) {
      quality = slow >= 2 ? (fps < 22 ? 'off' : 'light') : (quality === 'off' ? 'light' : 'full')
      slow = smooth = 0
    }
    return { quality, confirmSlow: slow === 1 }
  }
}
