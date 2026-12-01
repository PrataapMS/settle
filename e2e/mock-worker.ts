import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'

// The flows run against `pnpm dev:mock`: the real Worker, sessions and limits, with the model
// answered from the rent-or-buy fixture (worker/llm/mock.ts). Turnstile uses Cloudflare's
// always-pass test keys.

const FIXTURE = JSON.parse(
  readFileSync(new URL('../fixtures/rent-or-buy/conversation.json', import.meta.url), 'utf8'),
) as { events: { user_text?: string }[] }

export const said = (i: number): string => FIXTURE.events[i].user_text!

/**
 * Gives the page its own client IP, so parallel tests don't share the per-IP session and API
 * burst limits. Local workerd takes `CF-Connecting-IP` from the request; Cloudflare overwrites it.
 */
export async function useOwnClientIp(page: Page): Promise<void> {
  const ip = `10.${[...randomBytes(3)].join('.')}`
  await page.route('**/api/**', (route) =>
    route.continue({ headers: { ...route.request().headers(), 'cf-connecting-ip': ip } }),
  )
}
