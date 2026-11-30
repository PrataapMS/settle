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
  alert?: 'misconfigured' | 'internal_error' | 'settle_failed'
}

export function logRequest(line: RequestLogLine): void {
  const text = JSON.stringify({ event: 'api_request', ...line })
  if (line.status >= 500) {
    console.error(text)
  } else {
    console.log(text)
  }
}
