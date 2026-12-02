# 07 · LLM integration (OpenRouter and Jev)

## Roles

| Job | Who | Called when |
|---|---|---|
| Turn check | Jev; fallback: small model via OpenRouter; `/commands` by rule | Every message |
| Frame and decision turns | Reasoning model via OpenRouter | Applied routes only |
| Meta answers | Templates; reasoning model only for free-form meta questions | Meta route |
| Record guard (optional) | Jev | After each validated decision turn |
| Intuition check (optional) | Jev | After each decision turn, if enabled |

All of these calls are made by the Worker behind `/api` (`02-architecture.md`, API); `/commands` are handled in the browser with no network call.

## OpenRouter

### Request (sent by the Worker)

```http
POST https://openrouter.ai/api/v1/chat/completions
Authorization: Bearer <OPENROUTER_API_KEY>
Content-Type: application/json
HTTP-Referer: https://<your-app-host>        (optional, app attribution)
X-OpenRouter-Title: Settle                   (optional; X-Title also accepted)
```

```json
{
  "model": "google/gemini-3.8-flash",
  "messages": [
    {"role": "system", "content": "<shared-rules + turn prompt, placeholders filled>"},
    {"role": "user", "content": "<user's message, unchanged>"}
  ],
  "response_format": {
    "type": "json_schema",
    "json_schema": {"name": "settle_decision_turn", "strict": true, "schema": { "...": "schemas/decision-turn-output.schema.json without $schema/title" }}
  },
  "provider": {"require_parameters": true, "data_collection": "deny", "zdr": true},
  "max_tokens": 8000
}
```

- `provider.require_parameters: true` sends the request only to providers that support every parameter you sent, including `response_format`. Without it, a provider that ignores the schema can be chosen silently.
- Strict schema enforcement is native only on some providers; others treat the schema as a strong hint. Always validate with Zod.
- No `temperature`: some models list no endpoint that accepts it, and with `require_parameters` the request then finds no provider (404).
- Models that reason spend part of `max_tokens` on reasoning, so frame and decision turns get 8000.
- The `response-healing` plugin is not used: it repairs JSON syntax only, and the failures seen were valid JSON with the wrong shape.
- Read `choices[0].message.content`, then `JSON.parse`, then Zod. Accept only `finish_reason: "stop"`: truncated output can still parse with trailing fields missing. Any other reason is a failed attempt that goes to the repair step; `content_filter` gets no repair.
- Record `usage.prompt_tokens`, `usage.completion_tokens` and `usage.cost` in telemetry.
- Parameters a model doesn't support are ignored, not rejected. That's another reason to keep `require_parameters` on.

### Streaming (later)

v1 is non-streaming: one call returns the whole record, and the UI shows a progress state ("Checking… Reasoning… Validating…"). Streaming the reply prose as it is generated needs either partial-JSON parsing or a two-call design (prose stream, then a record call). Add it only if p95 latency is a problem.

### Retries and timeouts

| Condition | Action |
|---|---|
| Network error, 408, 429, 5xx | Retry up to 2 times (1 s, then 3 s, with jitter); then 502 `upstream_unavailable`. OpenRouter already falls back across providers on 5xx and rate limits. |
| No response after 90 s for a frame or decision turn call, 45 s for the router and meta (all attempts of one call together; a repair call gets its own deadline) | The Worker aborts the call and answers 504 `upstream_timeout`; the browser offers Retry |
| 401 (bad key) or 402 (out of credits) | No retry; answer 503 `service_unavailable` and log `alert=upstream_auth`. The browser never sees the upstream message |
| 400, 403, 404 (request refused: schema, parameters, moderation, no provider) | No retry; answer 502 `upstream_unavailable` and log `alert=upstream_rejected` |
| A 200 whose body is not a chat completion | 502 `upstream_unavailable`, `alert=upstream_malformed` |
| Invalid JSON, Zod failure or invariant failure | One repair call (`prompts/repair.md`), then give up as `failed` |

`worker/llm/openrouter.ts` holds this mapping. Retries run in the Worker; each attempt is metered.

### Where calls run and where keys live

Every OpenRouter and Jev call is made by the Cloudflare Worker (`worker/llm/`). The browser calls same-origin `/api/*` endpoints (`02-architecture.md`, API) and never sees a key, a system prompt or an upstream response body. There is no OAuth, no pasted key and no key in IndexedDB.

| Secret | Where it lives | Who reads it |
|---|---|---|
| `OPENROUTER_API_KEY` | `wrangler secret put` per environment; `.dev.vars` locally | `worker/llm/openrouter.ts` only |
| `JEV_API_KEY` | same | `worker/llm/router/jev.ts`, `guard.ts` |
| `TURNSTILE_SECRET_KEY` | same | `worker/security/turnstile.ts` |
| `SESSION_SECRET`, `SESSION_SECRET_PREVIOUS` | same (32 random bytes, base64) | `worker/security/session.ts` |
| `IP_HASH_SECRET` | same | `worker/security/limits.ts`, `quota.ts` |

- `.dev.vars` is gitignored; `.dev.vars.example` lists the names with empty values. `wrangler.jsonc` `vars` hold only non-secret settings (limits, model allowlist, Turnstile site key).
- Use separate OpenRouter keys for development, staging and production, each with its own credit limit set in the OpenRouter dashboard. The production key's monthly limit is the last line of defence on spend (`10-security-and-privacy.md`, Spend).
- In development, `pnpm dev` runs the Worker inside Vite (`@cloudflare/vite-plugin`), reading `.dev.vars`. Check the wiring with an authenticated call (a 1-token frame turn); `/models` works without a key, so it proves nothing.
- The Worker reads `usage.cost` from each response and commits it to the quota meters before answering.

### Provider preferences

The Worker adds to every request:

```json
"provider": {"require_parameters": true, "data_collection": "deny", "zdr": true}
```

`data_collection: "deny"` restricts routing to providers that don't store or train on prompts, and `zdr: true` to endpoints with zero data retention. The allowlisted models still have a provider under both.

### Models (server-side allowlist)

The Worker holds the allowlist in `wrangler.jsonc` `vars` (`MODEL_ALLOWLIST`). Settings shows its labels; the browser sends only an allowlisted id, and anything else is rejected with 400.

| Setting | Default | Notes |
|---|---|---|
| Reasoning model | `google/gemini-3.8-flash` | Must accept the full frame-turn and decision-turn schemas as strict `json_schema`. Claude models refuse them ("compiled grammar is too large"), so they stay off the allowlist until the schemas are split |
| Router fallback model | `google/gemini-3.1-flash-lite` | Fixed in the Worker (`worker/llm/router.ts`). Chosen by the router eval: 100% on `fixtures/router-cases.json`, p95 about 1.5 s, about $0.0002 per check (`evals/reports/router-eval.md`) |
| Temperature | not sent | See Request |
| `max_tokens` | 8000 (frame and decision turns), 300 (router), 3000 (meta: the default model reasons first, about 1,100 tokens before a 3-paragraph answer) | Fixed in the Worker; also bounds cost per call |

Model and prompt versions are written into every log entry, so evals can compare them.

## Jev (TypeSafe)

Jev returns typed choices with calibrated probabilities instead of text, which fits the turn check, the record guard and the intuition check (`prompts/jev-questions.md`). It is in early access: the published latency was measured from the US West Coast, and pricing may be subsidised.

- Put it behind the `Router` interface (`worker/llm/router/jev.ts`). Its config: endpoint (a var), key (a secret), timeout 1.5 s.
- If it is disabled, times out or errors, call `ModelRouter` (OpenRouter with `prompts/router.md` and `schemas/route.schema.json`). The user never sees the difference, but `route.source` records it.
- The Jev key is a Worker secret, like the OpenRouter key. Jev calls are metered and rate limited like model calls.
- Spike S3 confirms the request and response shape against TypeSafe's docs before any code depends on it, and decides whether Jev ships in v1. Jev becomes the default turn check only if, measured from the Worker: accuracy on `fixtures/router-cases.json` is at least 90%, p95 latency is at most 600 ms, cost per check is below the fallback model's, and TypeSafe's terms allow server-side use for anonymous public users. Otherwise `ModelRouter` stays the default and Jev stays behind a flag.

## Context sent per turn

- Frame JSON plus state JSON (about 2 to 4 KB) plus the last 2 decision turns' prose. Never the whole thread: cost per turn stays flat as the thread grows.
- The user's message as the user turn, unchanged.
- Never include: keys, other decisions, telemetry, or the full record history.
- The Worker caps what it accepts (`10-security-and-privacy.md`, Input limits) and rebuilds the context from the validated request, so the browser cannot add extra messages.
