import type { ObjectDirective, Ref } from 'vue'

export function useMessageMotion(list: Ref<HTMLElement | null>): ObjectDirective<HTMLElement> {
  const enabled = useVisualEffects()
  const rows = new Set<HTMLElement>()
  let observer: IntersectionObserver | undefined

  watch([list, () => enabled('particleScroll')], ([root, active], _, onCleanup) => {
    if (!root || !active || typeof IntersectionObserver === 'undefined') return
    const tracker = new IntersectionObserver(entries => {
      if (tracker !== observer) return
      let delay = 0
      for (const entry of entries) {
        const row = entry.target as HTMLElement
        if (!entry.isIntersecting) {
          row.classList.remove('tp-arriving')
          continue
        }
        const fromTop = entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0)
        row.style.setProperty('--arrival-offset', fromTop ? '-14px' : '14px')
        row.style.setProperty('--arrival-delay', delay + 'ms')
        row.classList.add('tp-arriving')
        delay = Math.min(105, delay + 21)
      }
    }, { root })
    observer = tracker
    rows.forEach(row => tracker.observe(row))
    onCleanup(() => {
      tracker.disconnect()
      observer = undefined
      rows.forEach(row => row.classList.remove('tp-arriving'))
    })
  }, { flush: 'post' })

  return {
    mounted(row) {
      rows.add(row)
      observer?.observe(row)
    },
    beforeUnmount(row) {
      observer?.unobserve(row)
      rows.delete(row)
    },
  }
}
