import type { RequestContext } from '../context'
import { jsonResponse } from '../http'
import { requireSession, sessionLogPrefix } from '../security/session'
import { usageSummary } from './usage-summary'

/** GET /api/usage: turns and budget left today for this session. */
export async function getUsage(context: RequestContext): Promise<Response> {
  const { request, env, config, nowMs, logLine } = context
  const session = await requireSession(request, config.secrets, nowMs)
  logLine.session_prefix = await sessionLogPrefix(session.id)
  return jsonResponse(await usageSummary(env, config, session.id, nowMs))
}
