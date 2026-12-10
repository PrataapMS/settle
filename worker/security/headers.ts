// Mirrors public/_headers, which covers static assets; a test keeps the two in step (docs/10).
export const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self' https://challenges.cloudflare.com",
  "style-src 'self'",
  // Sonner and Radix's scroll lock inject <style> elements at runtime; scripts stay locked down.
  "style-src-elem 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  'frame-src https://challenges.cloudflare.com',
  "manifest-src 'self'",
  "worker-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "require-trusted-types-for 'script'",
  'trusted-types settle-sw',
  'upgrade-insecure-requests',
  // Both forms: `report-to` is the current one, `report-uri` still carries Safari and older
  // Chrome. The endpoint is same-origin, so no preflight and no third party sees a report.
  'report-to csp',
  'report-uri /api/csp-report',
].join('; ')

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
  'Reporting-Endpoints': 'csp="/api/csp-report"',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy':
    'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
}
