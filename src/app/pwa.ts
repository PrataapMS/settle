// The service worker (docs/10, PWA): registered through the one Trusted Types policy the CSP
// allows, and an update is offered, never forced, so a turn in flight is not cut off.

export const SW_URL = '/sw.js'
export const SW_POLICY = 'settle-sw'

/** The parts of the Trusted Types API used here (TypeScript's DOM lib has no types for it). */
export interface TrustedTypesFactory {
  createPolicy(
    name: string,
    rules: { createScriptURL(input: string): string },
  ): { createScriptURL(input: string): unknown }
}

/** The policy's only rule: the service worker script, and nothing else. */
export function onlyServiceWorker(url: string): string {
  if (url !== SW_URL) throw new TypeError(`${SW_POLICY} only allows ${SW_URL}`)
  return url
}

/** The URL to register: a TrustedScriptURL where Trusted Types exist, else the plain string. */
export function serviceWorkerUrl(trustedTypes: TrustedTypesFactory | undefined): string {
  if (!trustedTypes) return SW_URL
  const policy = trustedTypes.createPolicy(SW_POLICY, { createScriptURL: onlyServiceWorker })
  // register() accepts a TrustedScriptURL; the DOM lib only types strings.
  return policy.createScriptURL(SW_URL) as string
}

export interface Pwa {
  /** Registers the worker once; a failure leaves the app working online. */
  register: () => Promise<void>
  /** An installed update is waiting for the user. */
  updateReady: () => boolean
  subscribe: (listener: () => void) => () => void
  /** Activates the waiting worker; the page reloads once it takes control. */
  applyUpdate: () => void
}

export interface PwaDeps {
  container: ServiceWorkerContainer | undefined
  trustedTypes: TrustedTypesFactory | undefined
  reload: () => void
}

export function createPwa({ container, trustedTypes, reload }: PwaDeps): Pwa {
  const listeners = new Set<() => void>()
  let waiting: ServiceWorker | null = null
  let registered = false
  let applying = false

  const offer = (worker: ServiceWorker | null) => {
    // Without a controller this is the first install, not an update.
    if (!worker || !container?.controller) return
    waiting = worker
    for (const listener of listeners) listener()
  }

  return {
    async register() {
      if (!container || registered) return
      registered = true
      try {
        const registration = await container.register(serviceWorkerUrl(trustedTypes), {
          scope: '/',
        })
        offer(registration.waiting)
        registration.addEventListener('updatefound', () => {
          const installing = registration.installing
          installing?.addEventListener('statechange', () => {
            if (installing.state === 'installed') offer(installing)
          })
        })
        container.addEventListener('controllerchange', () => {
          if (applying) reload()
        })
      } catch {
        // Offline support is an extra: without it the app still works online.
      }
    },
    updateReady: () => waiting !== null,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    applyUpdate() {
      if (!waiting) return
      applying = true
      // Workbox's generated worker calls skipWaiting() on this message.
      waiting.postMessage({ type: 'SKIP_WAITING' })
    },
  }
}

export const pwa = createPwa({
  container: typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined,
  trustedTypes: (globalThis as { trustedTypes?: TrustedTypesFactory }).trustedTypes,
  reload: () => window.location.reload(),
})
