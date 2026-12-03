import { RouteRequest } from '@/core/schema'
import { withGuards } from '../guards'
import { ApiError, jsonResponse } from '../http'
import { mockScript } from '../llm/mock'
import { classify } from '../llm/router'

/** POST /api/route: the turn check for every message that doesn't start with "/". */
export const postRoute = withGuards('route', async ({ body, config, logLine }) => {
  const parsed = RouteRequest.safeParse(body)
  if (!parsed.success) {
    throw new ApiError(400, 'invalid_request', 'The request does not match the API.')
  }
  const { text, ctx, jev } = parsed.data
  if (config.llmMode === 'mock') {
    return { response: jsonResponse((await mockScript()).route(text, ctx)), costUsd: 0 }
  }
  const result = await classify(text, ctx, {
    apiKey: config.secrets.openRouterApiKey,
    logLine,
    jev: jev === true && config.jevAvailable,
  })
  return { response: jsonResponse(result), costUsd: result.meta.usage.cost }
})
