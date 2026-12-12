const UPDATE_KEY = 'tp.pending-update'

export function rememberUpdate(buildId: string): void {
  try {
    sessionStorage.setItem(UPDATE_KEY, JSON.stringify({ buildId, at: Date.now() }))
  } catch {
    // A storage restriction should not prevent activation.
  }
}

export function checkUpdateResult(buildId: string): 'idle' | 'success' | 'failed' {
  try {
    const raw = sessionStorage.getItem(UPDATE_KEY)
    if (!raw) return 'idle'
    sessionStorage.removeItem(UPDATE_KEY)
    const previous = JSON.parse(raw)
    if (!previous?.buildId || !Number.isFinite(previous.at) || Date.now() - previous.at > 120_000) return 'idle'
    return previous.buildId === buildId ? 'failed' : 'success'
  } catch {
    return 'idle'
  }
}

/** Workbox handles SKIP_WAITING. Wait for activation before navigating to the new shell. */
export function activateUpdate(worker: ServiceWorker): Promise<void> {
  return new Promise((resolve, reject) => {
    const finish = (ok: boolean) => {
      clearTimeout(timer)
      worker.removeEventListener('statechange', onState)
      if (ok) resolve()
      else reject(new Error('Service worker activation failed'))
    }
    const onState = () => {
      if (worker.state === 'activated') finish(true)
      if (worker.state === 'redundant') finish(false)
    }
    const timer = setTimeout(() => finish(false), 30_000)
    worker.addEventListener('statechange', onState)
    try {
      if (worker.state === 'installed') worker.postMessage({ type: 'SKIP_WAITING' })
      onState()
    } catch {
      finish(false)
    }
  })
}
