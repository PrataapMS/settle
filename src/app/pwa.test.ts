import { describe, expect, it, vi } from 'vitest'
import { createPwa, onlyServiceWorker, serviceWorkerUrl, SW_POLICY } from './pwa'

class FakeWorker extends EventTarget {
  state: ServiceWorkerState = 'installing'
  postMessage = vi.fn()
  install() {
    this.state = 'installed'
    this.dispatchEvent(new Event('statechange'))
  }
}

class FakeRegistration extends EventTarget {
  waiting: FakeWorker | null = null
  installing: FakeWorker | null = null
  find(worker: FakeWorker) {
    this.installing = worker
    this.dispatchEvent(new Event('updatefound'))
  }
}

function setup({ controlled = true, waiting = null as FakeWorker | null } = {}) {
  const registration = new FakeRegistration()
  registration.waiting = waiting
  const container = Object.assign(new EventTarget(), {
    controller: controlled ? {} : null,
    register: vi.fn(() => Promise.resolve(registration)),
  })
  const reload = vi.fn()
  const pwa = createPwa({
    container: container as unknown as ServiceWorkerContainer,
    trustedTypes: undefined,
    reload,
  })
  return { pwa, container, registration, reload }
}

describe('service worker URL', () => {
  it('goes through the settle-sw policy, which only allows /sw.js', () => {
    const createPolicy = vi.fn((_name: string, rules: { createScriptURL(u: string): string }) => ({
      createScriptURL: (u: string) => ({ trusted: rules.createScriptURL(u) }),
    }))
    const url = serviceWorkerUrl({ createPolicy })

    expect(createPolicy).toHaveBeenCalledWith(SW_POLICY, expect.anything())
    expect(url).toEqual({ trusted: '/sw.js' })
    expect(onlyServiceWorker('/sw.js')).toBe('/sw.js')
    expect(() => onlyServiceWorker('/evil.js')).toThrow(TypeError)
    expect(() => onlyServiceWorker('https://example.com/sw.js')).toThrow(TypeError)
  })

  it('is the plain path without Trusted Types', () => {
    expect(serviceWorkerUrl(undefined)).toBe('/sw.js')
  })
})

describe('createPwa', () => {
  it('registers once, at the root scope', async () => {
    const { pwa, container } = setup()
    await pwa.register()
    await pwa.register()

    expect(container.register).toHaveBeenCalledTimes(1)
    expect(container.register).toHaveBeenCalledWith('/sw.js', { scope: '/' })
  })

  it('offers an update found after registering, and reloads once it takes control', async () => {
    const { pwa, container, registration, reload } = setup()
    const listener = vi.fn()
    pwa.subscribe(listener)
    await pwa.register()
    expect(pwa.updateReady()).toBe(false)

    const next = new FakeWorker()
    registration.find(next)
    next.install()
    expect(pwa.updateReady()).toBe(true)
    expect(listener).toHaveBeenCalledTimes(1)

    pwa.applyUpdate()
    expect(next.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    container.dispatchEvent(new Event('controllerchange'))
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('offers a worker already waiting when the page loads', async () => {
    const { pwa } = setup({ waiting: new FakeWorker() })
    await pwa.register()

    expect(pwa.updateReady()).toBe(true)
  })

  it('offers nothing on the first install, and never reloads unasked', async () => {
    const { pwa, container, registration, reload } = setup({ controlled: false })
    await pwa.register()
    const first = new FakeWorker()
    registration.find(first)
    first.install()
    container.dispatchEvent(new Event('controllerchange'))

    expect(pwa.updateReady()).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })

  it('keeps the app working when registration fails or is unsupported', async () => {
    const { pwa, container } = setup()
    container.register.mockRejectedValueOnce(new Error('blocked'))
    await expect(pwa.register()).resolves.toBeUndefined()

    const none = createPwa({ container: undefined, trustedTypes: undefined, reload: vi.fn() })
    await expect(none.register()).resolves.toBeUndefined()
    expect(none.updateReady()).toBe(false)
  })
})
