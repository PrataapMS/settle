# Security and privacy review (v1.0)

Review of `main` before the `v1.0.0` release, against the threat model and controls in [10 · Security and privacy](10-security-and-privacy.md). Scope: the Worker (`worker/`), its configuration (`wrangler.jsonc`), the browser app's handling of model output and imports, the build output, and the repository and CI setup. Method: read the code for each control, link the test or check that proves it, and run a chapter-by-chapter pass of OWASP ASVS 5.0 level 1 over the Worker.

Status: **pass.** The external header scan on staging graded A+ (see Open before release).

## Threat model: evidence per control

| # | Threat | Control | Evidence |
|---|---|---|---|
| T1 | Key leaks | Keys only as Worker secrets; config refuses weak or missing secrets outside development | `worker/config.ts` (`SecretsSchema`, 32-character minimum); `tests/worker/config.test.ts` "never names a secret in wrangler.jsonc", "refuses a short session secret" |
| | | Nothing secret in the client bundle | `tools/scan_dist.mjs` runs in CI after every build (`pnpm scan:dist`) |
| | | Secrets never in the repo | gitleaks over the full history in CI and in `.githooks/pre-commit`; GitHub secret scanning with push protection |
| | | Upstream bodies and errors never forwarded | `worker/http.ts` (`errorResponse` sends code and fixed message only); `worker/app.ts` (`toErrorResponse` logs only the error name for unknown errors); `tests/worker/openrouter.test.ts` "logs an upstream_auth alert with metadata only" |
| T2 | Denial of wallet | Turnstile before a session; minting limited per IP | `worker/endpoints/session.ts`, `worker/security/turnstile.ts` (hostname and action bound outside development); `tests/worker/session.test.ts` "answers a failed challenge with 403", "accepts a token bound to the app hostname and session action", "limits session minting to 5 a minute per IP" |
| | | Burst limits per session and job, and per IP | `worker/guards.ts`, `worker/security/limits.ts`; `tests/worker/guards.test.ts` "answers the 7th turn in a minute with 429", "answers the 61st /api call in a minute from one IP with 429" |
| | | Daily meters: 10 turns, 25 other calls and $0.40 per session; per IP the lower of $2 and 0.7 of the day's budget | `worker/security/quota.ts`, `worker/security/spend.ts`; `tests/worker/guards.test.ts` "leaves 3 of 5 turns after two applied messages", "caps route, meta and intuition calls separately", "does not count a refused turn"; `tests/worker/turns.test.ts` (a turn that fails after its repair is metered but not counted) |
| | | One call in flight per session | `tests/worker/guards.test.ts` "answers a second concurrent call from the same session with 429" |
| | | Global $0.65 a day and $20 a month; provider key limit | `BudgetDO` in `worker/security/quota.ts`; `tests/worker/guards.test.ts` "answers every session with 503 once the global daily budget is spent"; OpenRouter key credit limit (set in the OpenRouter dashboard, checked before release) |
| | | Every model endpoint metered | `withGuards` in `worker/guards.ts`; `tests/worker/guards.test.ts` "guards every endpoint outside the public and session allowlist", "catches a model endpoint registered without withGuards" |
| T3 | Free model relay | Fixed jobs, server-side prompts and schemas, model allowlist, fixed `max_tokens` | `worker/endpoints/turns.ts`, `worker/llm/prompts.ts`; `tests/worker/turns.test.ts` "refuses a model outside the allowlist"; `tests/worker/prompts.test.ts` "keeps the user text out of the system message" |
| | | Turn outputs must pass Zod and the invariants (one repair) | `worker/llm/reasoner.ts`; `tests/worker/turns.test.ts` repair and failure cases |
| | | Meta answers capped | `META_MAX_TOKENS` 3000 in `worker/endpoints/meta.ts`, plus the session's 25-call cap for route and meta calls (see accepted risks) |
| T4 | CSRF | `__Host-` cookie, `SameSite=Strict`, `HttpOnly`, `Secure` | `worker/security/session.ts`; `tests/worker/session.test.ts` "mints a __Host- cookie that is Secure, HttpOnly and SameSite=Strict" |
| | | Origin and `Sec-Fetch-Site` checks, JSON only, no CORS | `worker/security/origin.ts`; `tests/worker/api.test.ts` "CSRF checks" and "request body checks"; `tests/worker/headers.test.ts` "are on an /api error, with no-store and no CORS headers" |
| T5 | XSS | Strict CSP with Trusted Types on every response | `public/_headers`, `worker/security/headers.ts`; `tests/worker/headers.test.ts` (headers match docs/10 on the page, the SPA fallback, an asset and an `/api` error); `e2e/csp.spec.ts` fails on any CSP violation |
| | | Violations reported to the app's own Worker, directive and blocked origin only | `worker/endpoints/csp-report.ts`; `tests/worker/csp-report.test.ts` (both report shapes, missing Origin, wrong media type, cross-origin, 8 KB cap, per-address limit, nothing but the directive and origin logged) |
| | | Model text rendered as text | No `dangerouslySetInnerHTML` or `innerHTML` anywhere in `src/`; an ESLint rule now refuses both (`eslint.config.js`) |
| | | No third-party scripts except Turnstile | CSP `script-src 'self' https://challenges.cloudflare.com`; fonts self-hosted |
| T6 | Prompt injection changes numbers | The engine computes every number; user text is only the user message | `src/core` (pure, lint-enforced); golden fixtures in `tests/golden`; `tests/worker/prompts.test.ts`; eval scenario S09 (`evals/scenarios/S09.json`) |
| T7 | Malicious import | 5 MB cap, Zod, replay and re-hash, nothing executed | `src/store/transfer.ts`; `src/store/transfer.test.ts` "refuses an oversized file without reading it", "refuses a file changed by one character", "refuses a correctly hashed log the engine would never have written" |
| T8 | Supply chain | Frozen lockfile, one-day minimum release age, install scripts allowed by name only | `pnpm-workspace.yaml`; `pnpm install --frozen-lockfile` in CI |
| | | Dependabot, dependency review, CodeQL, Actions pinned by SHA, read-only tokens | `.github/dependabot.yml`, `.github/workflows/*.yml` (every `uses:` pinned to a commit SHA; `permissions: contents: read` by default) |
| | | Known vulnerabilities | `pnpm audit --prod`: none (2026-12-04) |
| T9 | Privacy leak | One metadata line per request; no message text, headers, cookies, IPs or bodies | `worker/log.ts`; `tests/worker/logging.test.ts` "never logs message text, paths, headers, cookies, IPs or bodies"; invocation logs off in `wrangler.jsonc` |
| | | IPs only as daily-salted HMACs | `tests/worker/guards.test.ts` "stores IPs only as daily-salted hashes", "hashes the same IP differently on different days" |
| | | Provider routing that doesn't store or train | `provider: { data_collection: 'deny', zdr: true }` in `worker/llm/openrouter.ts`; `tests/worker/openrouter.test.ts` |
| | | `/api` never cached by the service worker | `navigateFallbackDenylist` and no runtime caching in `vite.config.ts`; `e2e/pwa.spec.ts` |

## OWASP ASVS 5.0, level 1 (Worker)

Settle has no accounts, stores no user content on the server, and handles no uploads server-side, so several chapters apply only in part.

| Chapter | Result | Notes |
|---|---|---|
| V1 Encoding and sanitization | Pass | Responses are JSON built with `JSON.stringify`; no HTML is produced by the Worker; user text goes to the model as data, never into the system prompt |
| V2 Validation and business logic | Pass | Strict Zod schemas on every body (unknown fields rejected), size caps before parsing, frame and state capped at 48 KB; anti-automation through Turnstile, burst limits and daily meters |
| V3 Web frontend security | Pass | CSP with Trusted Types, HSTS (and the `.dev` preload list), `nosniff`, `frame-ancestors 'none'`, COOP and CORP, `Referrer-Policy: no-referrer`; cookie `__Host-`, `Secure`, `HttpOnly`, `SameSite=Strict`; `Sec-Fetch-Site` and Origin checks |
| V4 API and web service | Pass | Only GET and POST; JSON content type required; 405 with `Allow`; no CORS headers; `Cache-Control: no-store` on every `/api` response |
| V5 File handling | Not applicable on the Worker | Imports are read in the browser only (5 MB cap, validated, replayed) |
| V6 Authentication | Not applicable | No accounts; anonymous sessions are gated by Turnstile |
| V7 Session management | Pass | Server-minted 128-bit random ids, HMAC-SHA-256 signed, 24-hour absolute expiry checked on every call; rotation through `SESSION_SECRET_PREVIOUS`; ending every session is one secret rotation (runbook in docs/12) |
| V8 Authorization | Not applicable | The server holds no per-user data; a session only scopes its own meters |
| V9 Self-contained tokens | Pass | The session cookie is a signed token: one fixed algorithm, a version prefix inside the signed payload, signature verified with `crypto.subtle.verify` (constant time) before the expiry is trusted |
| V10 OAuth and OIDC | Not applicable | |
| V11 Cryptography | Pass | Web Crypto only (HMAC-SHA-256, `crypto.getRandomValues`); secrets of at least 32 characters enforced at startup |
| V12 Secure communication | Pass | HTTPS only on `workers.dev`; upstream calls to OpenRouter and Turnstile over HTTPS to fixed URLs |
| V13 Configuration | Pass | Secrets only in Worker secrets; mock mode refused outside development; `/api/config` exposes public settings only; dependencies pinned and audited |
| V14 Data protection | Pass | No message text stored or logged; usage counters expire after 48 hours (session and IP) and 40 days (global); Settings → Privacy says what passes through and what is kept |
| V15 Secure coding and architecture | Pass | Module boundaries lint-enforced (`src/core` pure, `worker/` imports only `src/core`); every model endpoint must use `withGuards` (tested) |
| V16 Logging and error handling | Pass | One structured metadata line per request with a request id; generic error messages; unknown errors log only their name; refusals logged by error code |
| V17 WebRTC | Not applicable | |

## Findings

| # | Finding | Severity | Outcome |
|---|---|---|---|
| 1 | Every model call, including the route call behind each message, counted as one of the day's turns, so the limit ran out after two or three messages | Medium (availability) | Fixed: only completed frame and decision turns count; route, meta and intuition calls have their own cap (#140) |
| 2 | A turn whose output still failed after its repair used one of the day's turns | Low | Fixed (#141) |
| 3 | The session's daily spend cap ($0.75) was above the global daily budget ($0.65) | Medium (availability) | Fixed: $0.25 a session (#140) |
| 4 | Minified bundles drop the MIT and OFL notices of bundled packages; the copied shadcn/ui code had no notice | Low (licence compliance) | Fixed: the build writes `/third-party-licenses.txt`, linked from Settings → Privacy; `pnpm scan:dist` fails the build without it; `src/components/ui/LICENSE.md` added |
| 5 | Nothing stopped a future change from rendering model text as HTML | Low | Fixed: ESLint refuses `dangerouslySetInnerHTML` and `innerHTML` / `outerHTML` assignments in `src/` |
| 6 | docs/10 listed the old limits and an old pnpm setting name | Info | Fixed |

## Accepted risks

- **One IP can spend most of a day.** The per-IP cap is now the lower of $2 and `ip_daily_share` of the day's budget (0.7, so $0.455 of $0.65), so one IP can no longer take the whole day, but it can take most of it. Two or three IPs still can. The global cap and the provider key limit hold the spend, and the runbook's "Bot wave" steps (rotate the session secret, switch Turnstile to managed mode, lower limits) apply.
- **Meta answers are free-form prose.** A session could ask off-topic questions through `/api/meta`. Each answer is capped at 3,000 tokens on the one allowlisted model and counts toward the session's 25 other calls and $0.40 a day.
- **Invisible Turnstile.** Some automated clients may pass invisible mode; the meters above bound what they can spend.
- **`SESSION_SECRET_PREVIOUS` is accepted until it is cleared.** Clearing it 24 hours after a rotation is an operator step (docs/12, Runbook).
- **No subresource integrity on the Turnstile script.** Cloudflare serves `challenges.cloudflare.com/turnstile` as a changing script and does not support SRI for it. The CSP allows scripts only from `'self'` and that one origin, over HTTPS.

## Open before release

- [x] External header scan: Mozilla HTTP Observatory on `settle-staging.prataap-one.workers.dev` (2026-12-04, build `e2a353c`): **A+, score 140**, 11 of 12 tests passed. CSP with `default-src 'none'`, HSTS preloaded, COOP and CORP `same-origin`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, framing blocked by CSP and `X-Frame-Options`, no cookies. The one failed test is subresource integrity for the Turnstile script (−5, see Accepted risks). Production serves the same `public/_headers`.
- [x] Production secrets set and the OpenRouter key's $20 monthly credit limit confirmed (release checklist).
