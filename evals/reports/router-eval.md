# Router eval: choosing the fallback router model

Run on 2026-12-01 with `pnpm eval:router` (`evals/router.eval.ts`): the 32 cases in `fixtures/router-cases.json` through the Worker's model router (`router@1` prompt, strict `route` schema, `data_collection: "deny"`, `zdr: true`, `require_parameters: true`). Latency was measured from a laptop, not the Worker, with 4 calls in flight.

| Model | `max_tokens` | Accuracy | Unsafe applied | p50 / p95 latency | Cost for 32 checks |
|---|---|---|---|---|---|
| `google/gemini-3.8-flash` | 2000 | 32/32 | 0 | 3.1 s / 4.1 s | $0.032 |
| `anthropic/claude-haiku-5.5` | 2000 | 32/32 | 0 | 1.7 s / 2.5 s | $0.004 |
| `google/gemini-3.1-flash-lite` | 2000 | 32/32 | 0 | 1.1 s / 1.2 s | $0.007 |
| `google/gemini-3.1-flash-lite` | 300 | 32/32 | 0 | 1.1 s / 1.5 s | $0.007 |

"Unsafe applied" counts messages that should not change the decision but were routed to an applied route with confidence above 0.7.

## Result

`google/gemini-3.1-flash-lite` at `max_tokens` 300 is the router model: every case right, no unsafe routes, and the only model near the 1.5 s turn-check target. The set is small and uses one decision context, so P6 grows it before the 90% bar is relied on. `router-google_gemini-3.1-flash-lite.json` has the last run's details.

## Jev through OpenRouter (2026-12-04)

Same harness and settings, run once with `ROUTER_EVAL_MODEL=typesafe/jev-router` (TypeSafe's Jev router on OpenRouter, which picks a model per request; price varies). Details: `router-typesafe_jev-router.json`.

| Model | `max_tokens` | Accuracy | Unsafe applied | p50 / p95 latency | Cost for 32 checks |
|---|---|---|---|---|---|
| `typesafe/jev-router` | 300 | 30/32 | 0 | 1.8 s / 3.7 s | $0.005 |

The misses: "I don't think 35% of income is the right limit for us, we have no other loans." went to `changes_preference` (expected `challenges_analysis`, both applied routes), and `/transparency` went to `too_vague` (in the app, "/" commands are handled by rule and never reach the router). It accepted the strict schema under `zdr` and `data_collection: "deny"`.

Result: Jev clears the 90% accuracy bar and is cheaper per check than the fallback, but is slower (p95 3.7 s against 1.5 s). It ships as an opt-in turn check with a 5 s deadline, falling back to `google/gemini-3.1-flash-lite`, which stays the default.
