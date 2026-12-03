# Spike S2: the Worker on staging

Run on 2026-12-04 against `settle-staging` (build `e2a353c`, version 1.0.0), deployed with `pnpm build:staging && pnpm wrangler deploy --env staging`. Two messages in one decision through the real UI: one opened from a starter frame, then one with the Jev turn check switched on in Settings. No scripted run, to keep model spend inside the monthly cap. Numbers are from the Worker's Metrics page in the Cloudflare dashboard, for every request in the window (session, route, frame and decision calls, usage).

## Results

| Measure | P50 | P99 | Peak 5-minute P99 |
|---|---|---|---|
| CPU time | about 3 ms | 11 ms | 20.6 ms |
| Wall time | 156 ms | 18 s | 28 s |

- Both messages got normal replies; no errors.
- Durable Objects (quota and budget) and the Rate Limiting bindings work on the Workers Free plan.
- Wall time is waiting on the model; it doesn't count as CPU.

## Findings

1. **Most requests use a third of the Free plan's CPU.** The median is about 3 ms against 10 ms per request.
2. **The heaviest requests go over 10 ms.** P99 is 11 ms and one 5-minute window peaked at 20.6 ms, most likely the decision turn (Zod and invariants on a large output). Cloudflare allows a Worker to run over the limit infrequently and ends requests with error 1102 if it does so consistently. Two messages are too few to tell which.

## Outcome

v1.0 ships on the **Workers Free plan**. After release, watch the Worker's Metrics for requests that exceeded CPU (error 1102). If any appear, move to Workers Paid ($5 a month, which is outside the model spend cap) or reduce the CPU used to check a decision turn.
