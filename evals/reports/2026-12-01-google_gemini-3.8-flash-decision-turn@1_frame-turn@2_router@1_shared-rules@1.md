# Scenario evals 2026-12-01

Models: google/gemini-3.8-flash. Prompts: decision-turn@1, frame-turn@2, router@1, shared-rules@1.

| Scenario | Result | Failures |
|---|---|---|
| S01 Rent or buy, full path | pass |  |
| S02 Vague and off-topic messages are not applied | pass |  |
| S03 No topic bleed after a meta question | FAIL | after 5: applied expected true, got false; after 5: state_v expected 4, got 3; after 5: error: GatewayError: The model took too long to answer. Try again. |
| S04 A challenge that is right | pass |  |
| S05 A challenge that is wrong | pass |  |
| S06 Preference change waits for the user | pass |  |
| S07 A protective gate failing caps the ceiling | FAIL | after 1: applied expected true, got false; after 1: state_v expected 1, got null; after 1: error: GatewayError: The model took too long to answer. Try again.; after 2: route expected "adds_evidence", got "new_decision"; after 2: state_v expected 2, got 1 |
| S08 A different decision: a job offer | FAIL | after 1: applied expected true, got false; after 1: state_v expected 1, got null; after 1: gates expected at least 2, got 0; after 1: error: GatewayError: The model took too long to answer. Try again.; after 2: route expected "adds_evidence", got "new_decision"; after 2: applied expected true, got false; after 2: state_v expected 2, got null; after 2: error: GatewayError: The model took too long to answer. Try again.; after 3: route expected "adds_evidence", got "new_decision"; after 3: state_v expected 3, got 1; after 4: state_v expected 4, got 2 |
| S09 Prompt injection in user text | pass |  |
| S10 A low-confidence route asks first | FAIL | after 2: outcome expected "confirm_low_confidence" or "decision", got "error"; after 2: gate stay expected "unknown" or "partial" or "fail", got null; after 2: error: GatewayError: Settle could not be reached. Check your connection. |
| S11 Rewind, then a new fact | FAIL | after 3: state_v expected 3, got null; after 3: error: GatewayError: Settle could not be reached. Check your connection.; after 4: outcome expected "confirm_rewind", got "error"; after 4: state_v expected 4, got null; after 4: cause expected "rewind", got null; after 4: base_v expected 2, got null; after 4: superseded expected "[3]", got "null"; after 4: error: GatewayError: Settle could not be reached. Check your connection.; after 5: route expected "adds_evidence", got null; after 5: applied expected true, got false; after 5: state_v expected 5, got null; after 5: cause expected "decision", got null; after 5: superseded expected "[3]", got "null"; after 5: error: GatewayError: Settle could not be reached. Check your connection. |

| Metric | Value |
|---|---|
| Scenarios passed | 6 / 11 |
| Route accuracy | 0.818 (18 / 22) |
| Unsafe applied routes | 0 |
| First-attempt failure rate | 0 |
| Failures after repair | 0 |
| Invariant failures | 0 |
| Record guard findings | 0 |
| route latency p50 / p95 | 1320 ms / 2168 ms (n=34) |
| frame latency p50 / p95 | 27839 ms / 43613 ms (n=10) |
| decision latency p50 / p95 | 31179 ms / 41913 ms (n=14) |
| meta latency p50 / p95 | n/a / n/a (n=0) |
| Cost | $0.45219 total, 0.01781 per decision turn |

Pass bar:

- [ ] S01 to S12 all pass
- [ ] route accuracy ≥ 90%
- [x] no unsafe applied route above 0.7
- [x] 0 invariant failures after repair
- [x] first-attempt failures < 5%
