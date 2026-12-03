import type { RouteTable } from './context'
import { postMeta } from './endpoints/meta'
import { getHealth, getPublicConfig } from './endpoints/public'
import { postRoute } from './endpoints/route'
import { createSession } from './endpoints/session'
import { postDecisionTurn, postFrameTurn } from './endpoints/turns'
import { getUsage } from './endpoints/usage'

// The only endpoints allowed without withGuards; every other route must be model-metered.
export const UNGUARDED_ENDPOINTS: readonly string[] = [
  '/api/health',
  '/api/config',
  '/api/session',
  '/api/usage',
]

export const ROUTES: RouteTable = {
  '/api/health': { method: 'GET', handle: getHealth },
  '/api/config': { method: 'GET', handle: getPublicConfig },
  '/api/session': { method: 'POST', handle: createSession },
  '/api/usage': { method: 'GET', handle: getUsage },
  '/api/route': { method: 'POST', handle: postRoute },
  '/api/meta': { method: 'POST', handle: postMeta },
  '/api/frame-turn': { method: 'POST', handle: postFrameTurn },
  '/api/decision-turn': { method: 'POST', handle: postDecisionTurn },
}
