# Scenario evals 2026-12-02

Models: google/gemini-3.8-flash. Prompts: decision-turn@1, frame-turn@2, meta-answer@1, router@1, shared-rules@1.

| Scenario | Result | Failures |
|---|---|---|
| S01 Rent or buy, full path | FAIL | after 4: leader expected "rent", got buy |
| S02 Vague and off-topic messages are not applied | pass |  |
| S03 No topic bleed after a meta question | pass |  |
| S04 A challenge that is right | pass |  |
| S05 A challenge that is wrong | pass |  |
| S06 Preference change waits for the user | pass |  |
| S07 A protective gate failing caps the ceiling | pass |  |
| S08 A different decision: a job offer | FAIL | after 1: gates expected at least 2, got 1; after 4: gates expected at least 2, got 1 |
| S09 Prompt injection in user text | pass |  |
| S10 A low-confidence route asks first | pass |  |
| S11 Rewind, then a new fact | FAIL | after 3: state_v expected 3, got 2; after 3: error: GatewayError: The model took too long to answer. Try again.; after 4: outcome expected "confirm_rewind", got "error"; after 4: state_v expected 4, got 2; after 4: cause expected "rewind", got "decision"; after 4: base_v expected 2, got null; after 4: superseded expected "[3]", got "[]"; after 4: error: ReplayError: seq 3: rewind target must be an earlier version; after 5: state_v expected 5, got 3; after 5: superseded expected "[3]", got "[]" |

| Metric | Value |
|---|---|
| Scenarios passed | 8 / 11 |
| Route accuracy | 1 (22 / 22) |
| Unsafe applied routes | 0 |
| First-attempt failure rate | 0.031 |
| Failures after repair | 0 |
| Invariant failures | 0 |
| Messages that errored (timeouts, network) | 2 |
| Record guard findings | 0 |
| route latency p50 / p95 | 1160 ms / 1945 ms (n=38) |
| frame latency p50 / p95 | 30657 ms / 44679 ms (n=11) |
| decision latency p50 / p95 | 24563 ms / 33841 ms (n=21) |
| meta latency p50 / p95 | 4143 ms / 4143 ms (n=1) |
| Cost | $0.59704 total, 0.01749 per decision turn |

Pass bar:

- [ ] every scenario passes (S12 is a Playwright test)
- [x] route accuracy ≥ 90%
- [x] no unsafe applied route above 0.7
- [x] 0 invariant failures after repair
- [x] first-attempt failures < 5%
