import type { VisualEffect } from '~~/core/theme'

export function useVisualEffects() {
  const settings = useSettingsStore()
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const mounted = useMounted()
  return (name: VisualEffect) => {
    const appearance = settings.appearance
    return mounted.value && !reduced.value && !appearance.reducedMotion &&
      appearance.effectsEnabled && appearance[name]
  }
}
