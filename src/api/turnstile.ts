// Gets a Turnstile token for POST /api/session (docs/10, Sessions). The widget stays invisible
// unless Cloudflare needs the user to interact; then it shows in a small fixed box.

interface TurnstileApi {
  render(container: HTMLElement, options: Record<string, unknown>): string
  execute(widgetId: string): void
  remove(widgetId: string): void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

const ACTION = 'session'
const LOAD_TIMEOUT_MS = 15_000

async function api(): Promise<TurnstileApi> {
  const started = Date.now()
  while (!window.turnstile) {
    if (Date.now() - started > LOAD_TIMEOUT_MS) throw new Error('The challenge did not load.')
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return window.turnstile
}

/** Returns a function that runs one challenge per call and resolves to its token. */
export function createTurnstile(siteKey: () => Promise<string>): () => Promise<string> {
  return async () => {
    const [turnstile, sitekey] = await Promise.all([api(), siteKey()])
    const box = document.createElement('div')
    box.className = 'fixed right-4 bottom-4 z-50'
    document.body.append(box)
    let widgetId: string | undefined
    try {
      return await new Promise<string>((resolve, reject) => {
        widgetId = turnstile.render(box, {
          sitekey,
          action: ACTION,
          appearance: 'interaction-only',
          execution: 'execute',
          callback: resolve,
          'error-callback': () => reject(new Error('The challenge did not pass.')),
          'timeout-callback': () => reject(new Error('The challenge timed out.')),
        })
        turnstile.execute(widgetId)
      })
    } finally {
      if (widgetId !== undefined) turnstile.remove(widgetId)
      box.remove()
    }
  }
}
