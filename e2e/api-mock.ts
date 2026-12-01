import { readFileSync } from 'node:fs'
import type { Page, Route } from '@playwright/test'

// Answers the four model-backed endpoints from the main fixture, so flows run without a model.
// Everything else (the Worker, its headers and CSP, IndexedDB) is real.

interface Event {
  kind: string
  user_text?: string
  route?: { route: string; confidence: number; source: string }
  model?: string
  prompt_version?: string
  output?: unknown
}

export const FIXTURE = JSON.parse(
  readFileSync(new URL('../fixtures/rent-or-buy/conversation.json', import.meta.url), 'utf8'),
) as { events: Event[] }

export const said = (i: number): string => FIXTURE.events[i].user_text!

const meta = (event?: Event) => ({
  model: event?.model ?? 'mock/settle-demo',
  prompt_version: event?.prompt_version ?? 'mock@1',
  usage: { prompt_tokens: 0, completion_tokens: 0, cost: 0 },
})

const byText = (text: string) => FIXTURE.events.find((e) => e.user_text === text)

async function reply(route: Route, body: unknown) {
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
}

export async function mockApi(page: Page): Promise<void> {
  await page.route('**/api/route', async (route) => {
    const { text } = route.request().postDataJSON() as { text: string }
    const scripted = byText(text)?.route
    await reply(route, {
      ...(scripted ?? { route: 'adds_evidence', confidence: 0.9 }),
      source: 'model',
      reason: 'Scripted.',
      meta: meta(),
    })
  })
  await page.route('**/api/frame-turn', (route) =>
    reply(route, { ok: true, output: FIXTURE.events[0].output, meta: meta(FIXTURE.events[0]) }),
  )
  await page.route('**/api/decision-turn', async (route) => {
    const { text, state } = route.request().postDataJSON() as { text: string; state: { v: number } }
    // A scripted message gets its own output; any other takes the next one by version.
    const decisions = FIXTURE.events.filter((e) => e.kind === 'decision')
    const event = byText(text)?.kind === 'decision' ? byText(text) : decisions[state.v]
    await reply(
      route,
      event?.kind === 'decision'
        ? { ok: true, output: event.output, meta: meta(event) }
        : { ok: false, reason: 'mock_exhausted', prose: 'No scripted turn.', meta: meta() },
    )
  })
  await page.route('**/api/meta', (route) =>
    reply(route, { answer: 'Answered from the decision panel.', meta: meta() }),
  )
}
