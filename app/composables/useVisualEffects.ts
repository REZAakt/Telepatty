import { allowsEffect, createQualityMonitor, effectiveQuality, initialQuality, type Quality } from '~~/core/effect-quality'
import type { VisualEffect } from '~~/core/theme'

function useMeasuredQuality() {
  return useState<Quality>('effect-quality', () => {
    if (!import.meta.client) return 'full'
    const device = navigator as Navigator & { deviceMemory?: number }
    return initialQuality(device.hardwareConcurrency, device.deviceMemory)
  })
}

export function useEffectQuality() {
  const settings = useSettingsStore()
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const measured = useMeasuredQuality()
  return computed(() => effectiveQuality(settings.appearance, reduced.value, measured.value))
}

// A single sampler for the entire app. No continuous frame counter or synthetic load.
export function useAdaptiveEffects() {
  const settings = useSettingsStore()
  const measured = useMeasuredQuality()
  const quality = useEffectQuality()
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const visibility = useDocumentVisibility()
  const mounted = useMounted()
  const route = useRoute()
  const active = computed(() => {
    const ap = settings.appearance
    return mounted.value && ap.autoEffects && ap.effectsEnabled && !ap.reducedMotion &&
      !reduced.value && visibility.value === 'visible'
  })

  watchEffect(() => {
    if (import.meta.client) document.documentElement.classList.toggle('tp-effects-off', quality.value === 'off')
  })
  watch(active, (enabled, _, cleanup) => {
    if (!enabled) return
    const assess = createQualityMonitor(measured.value)
    let timer: ReturnType<typeof setTimeout>
    let frame = 0
    let last = -Infinity

    function schedule(delay: number) {
      clearTimeout(timer)
      timer = setTimeout(() => {
        let start = 0
        let frames = 0
        function sample(now: number) {
          if (!start) start = now
          else frames++
          if (now - start < 1200) {
            frame = requestAnimationFrame(sample)
            return
          }
          frame = 0
          last = now
          const result = assess(frames * 1000 / (now - start))
          measured.value = result.quality
          schedule(result.confirmSlow ? 2500 : 30000)
        }
        frame = requestAnimationFrame(sample)
      }, delay)
    }

    schedule(1800)
    const stop = watch(() => route.path, () => {
      if (!frame && performance.now() - last > 10000) schedule(1500)
    })
    cleanup(() => {
      stop()
      clearTimeout(timer)
      cancelAnimationFrame(frame)
    })
  })
}

export function useVisualEffects() {
  const settings = useSettingsStore()
  const quality = useEffectQuality()
  const mounted = useMounted()
  return (name: VisualEffect) => mounted.value && settings.appearance[name] && allowsEffect(quality.value, name)
}
