import type { AppConfig } from './config'
import type { RequestLogLine } from './log'

export type HttpMethod = 'GET' | 'POST'

export interface RequestContext {
  request: Request
  env: Env
  config: AppConfig
  body: unknown
  nowMs: number
  ipHash: string
  // Handlers add metadata (never content) to the request's single log line.
  logLine: RequestLogLine
}

export type RouteHandler = (context: RequestContext) => Response | Promise<Response>

export interface Route {
  method: HttpMethod
  handle: RouteHandler
}

export type RouteTable = Readonly<Record<string, Route>>
