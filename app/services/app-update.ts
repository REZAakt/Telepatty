const UPDATE_KEY = 'tp.pending-update'

type UpdateCheck =
  | { worker: ServiceWorker }
  | { issue: 'unreachable' | 'pending' | 'install' }

export function requestWaitingUpdate(registration: ServiceWorkerRegistration): Promise<UpdateCheck> {
  if (registration.waiting) return Promise.resolve({ worker: registration.waiting })
  return new Promise((resolve) => {
    let installing: ServiceWorker | null = null
    let done = false
    let timer = setTimeout(() => finish({ issue: 'unreachable' }), 10_000)
    function finish(result: UpdateCheck) {
      if (done) return
      done = true
      clearTimeout(timer)
      registration.removeEventListener('updatefound', track)
      installing?.removeEventListener('statechange', sync)
      resolve(result)
    }
    function sync() {
      if (registration.waiting) finish({ worker: registration.waiting })
      else if (installing?.state === 'redundant') finish({ issue: 'install' })
    }
    function track() {
      if (done) return
      installing?.removeEventListener('statechange', sync)
      installing = registration.installing
      if (installing) {
        installing.addEventListener('statechange', sync)
        clearTimeout(timer)
        timer = setTimeout(() => finish({ issue: 'pending' }), 45_000)
      }
      sync()
    }
    registration.addEventListener('updatefound', track)
    if (registration.installing) return track()
    registration.update().then(() => {
      track()
      if (!installing && !registration.waiting) finish({ issue: 'pending' })
    }).catch(() => {
      sync()
      if (!installing) finish({ issue: 'unreachable' })
    })
  })
}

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
