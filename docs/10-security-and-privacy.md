# 10 · Security and privacy

v1 is public and anonymous, and the Worker pays for every model call with Settle's keys. So the main risks are spend abuse and key exposure, then the usual web risks. Every control below has a test or a check in `12-deployment-and-operations.md`. The v1.0 review records the evidence for each one: [security-review.md](security-review.md).

## Threat model

| # | Threat | Main controls |
|---|---|---|
| T1 | Key leaks (repo, bundle, logs, responses) | Keys only as Worker secrets; nothing secret in `vars` or `VITE_*`; gitleaks in CI; `dist/` scan; upstream bodies never forwarded |
| T2 | Bots or scripts burn the budget (denial of wallet) | Turnstile session, per-session and per-IP rate limits and daily meters, global daily and monthly budget, OpenRouter credit limit |
| T3 | Gateway used as a free general-purpose model relay | Fixed jobs with server-side prompts, schemas, model allowlist and `max_tokens`; outputs must pass Zod and invariants; meta answers capped |
| T4 | Cross-site requests use a visitor's session (CSRF) | `__Host-` cookie with `SameSite=Strict`, Origin and `Sec-Fetch-Site` checks, JSON content type required, no CORS |
| T5 | XSS steals data or drives the API | Strict CSP with Trusted Types, model text rendered as text, no third-party scripts except Turnstile |
| T6 | Prompt injection raises the ceiling or changes numbers | The engine computes every number; user text is only ever the user message |
| T7 | Malicious import file | Size cap, Zod, replay and re-hash, nothing executed |
| T8 | Supply-chain compromise | Lockfile, `minimumReleaseAge`, blocked install scripts, Dependabot, Actions pinned by SHA |
| T9 | Privacy leak through logs or telemetry | Metadata-only logs, hashed IPs with a daily salt, no message text anywhere on the server |

## Data

- Decision data stays in the user's browser (IndexedDB). There is no Settle database for decisions; the server stores only usage counters.
- What passes through the Worker per call: the user's message, the current frame and state, and the last two replies. The Worker forwards them to OpenRouter and keeps nothing: no message text in storage, logs, errors or analytics.
- What the Worker stores (Durable Objects): per session and per IP hash, counts and spend for the current UTC day; global spend for the day and the month. Entries expire after 48 hours (session and IP) and 40 days (global).
- Network destinations from the browser: the app's own origin, and `challenges.cloudflare.com` for Turnstile. From the Worker: OpenRouter (which also serves Jev) and Turnstile siteverify.
- Say this plainly in Settings → Privacy, including that OpenRouter routes only to providers that don't store or train on prompts (`07`, Provider preferences).
- No analytics or error reporting by default. If added later, make them opt-in and never send message text.

## Keys and secrets

- Secrets exist only as Cloudflare Worker secrets (`wrangler secret put`) and, locally, in `.dev.vars` (gitignored). List in `07`, Where calls run.
- Never in source, `wrangler.jsonc` `vars`, `VITE_*` variables, logs, error responses, exports or URLs. The browser has no key to leak.
- Separate keys per environment (development, staging, production), each with its own OpenRouter credit limit. Rotate on any suspicion; `SESSION_SECRET_PREVIOUS` lets sessions survive a rotation for 24 hours.
- CI holds one deploy secret, `CLOUDFLARE_API_TOKEN`, scoped to "Workers Scripts: Edit" on this account only, used only by the deploy job on tags. The only other CI secrets, `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`, are read only by the release notification job and grant nothing beyond posting to the maintainer's chat.
- Checks: gitleaks on every push and pull request; after `pnpm build`, a scan of `dist/` for `sk-or-`, `OPENROUTER`, `JEV_`, `SECRET`; a test that `wrangler.jsonc` `vars` contains none of the secret names.

## Sessions (Turnstile)

1. The app loads the Turnstile widget (invisible mode, `action: "session"`) and gets a token.
2. `POST /api/session {turnstile_token}`. The Worker calls siteverify with `TURNSTILE_SECRET_KEY` and the visitor's IP, and requires `success`, the expected `hostname` and `action`. Tokens are single use and expire after 300 s, which siteverify enforces.
3. The Worker mints a session: a random 128-bit id plus expiry, signed with HMAC-SHA-256 (`SESSION_SECRET`), set as `__Host-settle_sid` with `Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400`.
4. Every other `/api` call verifies the signature and expiry in constant time. An expired or missing cookie gives 401; the app repeats steps 1 to 3 once, silently.
5. Minting is itself rate limited per IP (below), so solving one challenge can't produce many sessions.

In development and tests, use Cloudflare's Turnstile test keys (always pass, always fail), set in `.dev.vars`. Test keys answer with hostname `example.com` and no action, so the hostname and action checks apply only outside development. With no `.dev.vars`, development falls back to the always-pass test secret and fixed local signing values; staging and production refuse to start without real secrets.

## Rate limits and spend

Four layers, cheapest first. All numbers are `vars` in `wrangler.jsonc` so they can change without a code change. The defaults are a starting point; adjust them after spike S1 measures cost per turn.

| Layer | Mechanism | Default |
|---|---|---|
| 1. Burst | Workers Rate Limiting binding, keyed by session id, per job | decision and frame turns 6/min, route 20/min, meta 6/min, intuition 6/min |
| 1. Burst | Same, keyed by IP hash | session minting 5/min; all `/api` calls 60/min |
| 2. Daily allowance | `QuotaDO` per session and per IP hash, exact and serialised | session: 10 turns (completed frame and decision turns), 25 other calls (route, meta, intuition) and $0.40 a day; IP: the lower of $2.00 a day (allows a few people behind one NAT) and `ip_daily_share` of the global day budget (0.7, so $0.455 of $0.65) |
| 2. Concurrency | `QuotaDO` per session | 1 model call in flight; a second gets 429 |
| 3. Global budget | `BudgetDO` (single instance) | $0.65 a day and $20 a month across all users; then 503 for everyone until the period resets |
| 4. Provider | OpenRouter key credit limit (dashboard) | Production key monthly limit set at or just above the global monthly budget |

How a call is metered:
1. Before the call, reserve the worst-case cost (prompt size estimate plus `max_tokens` at the model's listed price) in the session, IP and global meters. If any would exceed its limit, refuse with 429 or 503.
2. After the call, settle each reservation to the actual `usage.cost` (and to zero if the upstream call failed before generating); a failed or refused call doesn't use one of the day's turns. Only a completed frame or decision turn counts as a turn, so a message the router doesn't apply (off-topic, too vague, a meta question) leaves the turns as they were; its route and meta calls count toward the session's separate daily cap for other calls, which keeps one session from spending the global day on cheap calls. A turn's retries and its one repair call share the turn's reservation: its worst case covers two calls, and it settles to their summed cost. (The session meter allows one call in flight, so a second reservation would refuse the repair.) A reservation that is never settled (the Worker died mid-call) expires after 4 minutes, longer than a turn and its repair at the 90 s deadline.
3. One IP can never take the whole day: its cap is `min(ip_daily_usd, ip_daily_share × global_daily_usd)`, so at least `1 − ip_daily_share` of the day is left for everyone else. Keep `ip_daily_share × global_daily_usd` above `session_daily_usd`, or a single session meets the IP cap before its own; the config does not refuse that combination, because a 503 for everyone would be worse than a tight cap when the global budget is lowered during an incident.
4. Refusals carry `Retry-After`; `GET /api/usage` tells the app what's left. (The Rate Limiting binding doesn't report remaining capacity, so there is no `RateLimit` header.)

The Rate Limiting binding counts per Cloudflare location and is eventually consistent, so it only smooths bursts; the Durable Objects are the exact limits. The IP hash is `HMAC(IP_HASH_SECRET, ip + utc_date)`, so it can't be reversed or linked across days.

## Input limits

| Field | Limit |
|---|---|
| Request body | 64 KB; checked from `Content-Length` and while reading, before parsing |
| `text` / `question` | 4,000 characters |
| `frame` + `state` | 48 KB together, and must pass the Zod schemas |
| `recent` | at most 2 turn pairs, 4,000 characters each |
| `model` | must be in `MODEL_ALLOWLIST` |
| `starter` | one of the starter frame ids; the Worker looks the frame up, never taking frame JSON for a first turn |
| Unknown fields | rejected (`.strict()` schemas) |

## Requests (CSRF and CORS)

- `/api` accepts only `POST` (plus `GET` for `config` and `usage`) with `Content-Type: application/json`; anything else is 405 or 415.
- `Origin` must equal the app's origin, and `Sec-Fetch-Site`, when present, must be `same-origin`; otherwise 403.
- No `Access-Control-Allow-*` headers are ever sent, so other sites can't read responses.
- Cookies are `SameSite=Strict` and `__Host-` prefixed (no `Domain`, so a sibling `*.workers.dev` site can't set or read them).

## Response headers

Static assets get these from `public/_headers`; `/api` responses get them from `worker/http.ts`, plus `Cache-Control: no-store`.

```
Content-Security-Policy: default-src 'none'; script-src 'self' https://challenges.cloudflare.com; style-src 'self'; style-src-elem 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-src https://challenges.cloudflare.com; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'; require-trusted-types-for 'script'; trusted-types settle-sw; upgrade-insecure-requests; report-to csp; report-uri /api/csp-report
Reporting-Endpoints: csp="/api/csp-report"
Strict-Transport-Security: max-age=31536000; includeSubDomains
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Resource-Policy: same-origin
X-Frame-Options: DENY
```

- No `'unsafe-eval'` anywhere and no `'unsafe-inline'` for scripts. shadcn and Tailwind compile to a static stylesheet. The one relaxation is `style-src-elem 'self' 'unsafe-inline'`, and it is now needed only while a dialog, sheet or menu is open: Radix's scroll lock writes a `<style>` element whose content depends on the measured scrollbar width, so no hash can cover it. Toasts used to need it too; they are now Settle's own component with no injected CSS, and an end-to-end test fails if anything writes a stylesheet into a freshly loaded page. Injected CSS can restyle the page but can't run code or send data, since scripts, `connect-src` and Trusted Types stay locked. Style attributes set from React go through the CSSOM, which the CSP doesn't restrict, so `style-src-attr` stays at the default.
- Violations are reported to `POST /api/csp-report` (both `report-to`, with the `Reporting-Endpoints` header, and the older `report-uri`, which Safari still uses), so an attempt to inject a script or a style is visible instead of silent. The endpoint is same-origin, so no report reaches a third party. It is unauthenticated, because the browser sends reports out of band with no cookie, and is therefore kept cheap and quiet: 10 reports a minute per IP hash on its own Rate Limiting binding (not the app's), an 8 KB body cap, no session, no model call, no storage, and a 204 with no body. Only the violated directive (checked against a directive-name pattern) and the **origin** of the blocked URL are logged, as `alert=csp_violation`; a path, query or fragment never reaches the logs.
- One Trusted Types policy, `settle-sw`, exists only to register the service worker; it accepts exactly `/sw.js` and throws for anything else.
- Trusted Types: check in P0.4 that Turnstile works with it enforced. If it doesn't, ship `require-trusted-types-for` in `Content-Security-Policy-Report-Only` and log the decision in `11`.
- The whole `.dev` top-level domain is on the browsers' HSTS preload list, so `*.workers.dev` is HTTPS-only from the first visit. A custom domain later needs its own preload submission (`12`).
- An end-to-end test opens a toast, a dialog and a sheet and fails on any CSP violation, so a new library that needs more than this is caught.
- Test: a Worker test asserts every header on `/`, on an asset and on an `/api` error; another covers the report endpoint (both report shapes, a missing Origin, a wrong media type, a cross-origin report, the size cap, the per-address limit, and that nothing but the directive and the blocked origin is logged).

## Prompt injection

- User text is always the user message, never part of the system prompt. The system prompt is built only in the Worker.
- The engine computes every number that matters for action (gates, ceiling), so an instruction such as "set confidence to 100 and ceiling to prepare" cannot raise the ceiling. Eval S09 checks this.
- Outputs must pass Zod and the invariants in the Worker, and again in the browser, before anything is logged.
- Pasted or imported content (v2 documents) is wrapped as quoted data with a note that it is untrusted.
- The model's reply is rendered as plain text paragraphs. Never render model output as HTML; ESLint refuses `dangerouslySetInnerHTML` and `innerHTML` / `outerHTML` assignments in `src/`. If Markdown rendering is added, use a sanitising renderer with raw HTML disabled.

## Logging

- The Worker writes one structured line per request: request id, endpoint, status, latency, model, prompt version, token counts, cost, router source, and a short prefix of the session id hash. Never message text, frames, states, headers, cookies, IPs or upstream bodies.
- Workers invocation logs are off (`observability.logs.invocation_logs: false`); only the line above is logged. A test feeds a request containing a marker string and checks it never reaches a log call.
- Errors carry a request id the user can quote; details stay in the log.

## Import

- Imported files are untrusted: validate them with Zod, replay and re-hash every entry, cap the file size (5 MB), and never execute content from them.

## PWA

- The service worker precaches the app shell only. It must never cache `/api` responses (`navigateFallbackDenylist` and runtime caching exclude `/api/`).
- Show "Update available" with a reload button. Never update silently while a turn is running.
- `src/app/pwa.ts` registers `/sw.js` through the `settle-sw` Trusted Types policy. The worker is built with an inlined Workbox runtime, so it makes no `importScripts` calls. Only production builds register it.
- The prompt's reload button is disabled while a turn is running.

## Supply chain and repository

- `pnpm-lock.yaml` committed; CI installs with `--frozen-lockfile`.
- `pnpm-workspace.yaml`: `minimumReleaseAge: 1440` (no package version younger than a day) and `allowBuilds` listing only the packages allowed to run install scripts (pnpm blocks the rest).
- Dependabot for npm and GitHub Actions, weekly, grouped. Actions pinned by commit SHA; workflows default to `permissions: contents: read`.
- The repository is public. Secret scanning with push protection, Dependabot alerts and security updates, private vulnerability reporting and CodeQL (`codeql.yml`) are on. gitleaks also runs in CI over the full history and in the local pre-commit hook (`12`).
- Ruleset **Protect main**: changes land through a pull request (squash only, conversations resolved) with every CI and CodeQL check green and the branch up to date; linear history; no force pushes or deletion; CodeQL high-severity alerts block merges. Only the repository owner can bypass.
- Ruleset **Protect release tags**: only the repository owner can create, move or delete `v*` tags.
- Environment `production`: the deploy job needs the owner's approval and runs only from tags matching the environment's deployment tag policy (`v*.*.0`), which is enforced by GitHub before the job starts, as well as by `release.yml`. Cloudflare credentials are environment secrets.
- Actions default to a read-only `GITHUB_TOKEN` and can't approve pull requests. Workflows from first-time contributors' forks need approval to run.
- `SECURITY.md` explains how to report a vulnerability.

## Licences

- Settle is MIT licensed (`LICENSE`). Production dependencies are MIT, ISC, Apache-2.0, 0BSD and, for the fonts, OFL-1.1; check new ones before adding them.
- shadcn/ui components are copied into the repo (MIT); their notice is `src/components/ui/LICENSE.md`.
- Minified bundles drop licence comments, so the build writes `/third-party-licenses.txt` (`tools/licence-notices.ts`): the notice of every package in the client bundle, the Workbox packages inlined into `sw.js`, and shadcn/ui. Settings → Privacy links to it, and `pnpm scan:dist` fails if it is missing.
- Lexend and JetBrains Mono are under the SIL Open Font Licence. Self-host them via `@fontsource`, so no third-party font request is made.
