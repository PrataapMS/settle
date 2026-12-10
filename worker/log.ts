// One metadata line per request (docs/10, Logging). Never pass message text, bodies,
// headers, cookies or IPs here: those must not reach Workers Logs.
export interface RequestLogLine {
  request_id: string
  method: string
  endpoint: string
  status: number
  latency_ms: number
  session_prefix?: string
  error_code?: string
  error_name?: string
  error_detail?: string
  model?: string
  upstream_status?: number
  prompt_tokens?: number
  completion_tokens?: number
  cost_usd?: number
  turn_outcome?: 'ok' | 'repaired' | 'failed'
  router_source?: 'jev' | 'model'
  // A blocked directive and the origin of the blocked URL only: never a path, query or fragment.
  report_directive?: string
  report_blocked?: string
  alert?:
    | 'misconfigured'
    | 'internal_error'
    | 'settle_failed'
    | 'upstream_auth'
    | 'upstream_rejected'
    | 'upstream_malformed'
    | 'csp_violation'
}

export function logRequest(line: RequestLogLine): void {
  const text = JSON.stringify({ event: 'api_request', ...line })
  if (line.status >= 500) {
    console.error(text)
  } else {
    console.log(text)
  }
}
