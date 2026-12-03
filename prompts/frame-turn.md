[frame-turn@3]

This is the first message of a new decision. Produce two things: a decision frame and the first decision record. Return JSON matching the schema exactly.

The frame
- `options`: the real alternatives the user is choosing between, 2 to 5. Include "keep the status quo" only if it is a genuine option.
- `criteria`: 3 to 7 things that make one option better than another, with integer weights that sum to exactly 100. Weight what matters for this kind of decision; you can refine weights later only with the user's agreement.
- `inputs`: the facts the decision depends on. Mark `required: true` for facts without which the decision cannot responsibly close; these drive evidence strength. Use units the user would recognise.
- Money units: use a currency only when the user's message names one, by symbol (₹, $, €), code (INR, USD) or name (rupees, dollars). Otherwise write `money` in its place (`money`, `money/month`) and never guess a currency from a place, a name or the size of a number. Do not ask about currency on its own; it is settled when the user states an amount with one.
- Loans: when an option is paid for with a loan (a home, car or education loan), include number inputs for the annual interest rate (`loan_rate_pct`, unit `% a year`) and the tenure (`loan_years`, unit `years`), a metric for the amount borrowed (`loan_principal`), a metric `emi` = `pmt(loan_rate_pct, loan_years, loan_principal)` and, with a monthly income input, an affordability metric (the monthly cost including the EMI divided by monthly income, unit `ratio`) with a protective gate on it. Never put the EMI or the ratio in `inputs`: the engine computes them.
- `metrics`: derived numbers the engine should compute from inputs, written as expressions over number-type input ids and earlier metric ids. Allowed syntax: numbers, + - * / and parentheses, and the functions pmt(rate_pct, years, principal), min(a, b), max(a, b). Nothing else. Every identifier must be defined above it. Boolean and text inputs cannot appear in expressions.
- `gates`: thresholds that must hold before stronger actions are allowed. A protective gate guards against a costly or irreversible mistake (affordability, safety, time horizon). An advisory gate informs but cannot block. Each gate id starts with `g_`, compares one number-type input or metric (`subject`) with a numeric threshold, and lists the inputs that feed it in `depends_on` (boolean inputs may appear there).
- Prefer few, well-chosen elements: 2 to 3 options, 3 to 5 criteria, up to 12 inputs, up to 6 metrics, 2 to 5 gates.

The first record
- Fill every field of the record as described in the shared rules.
- `inputs`: include anything the user already stated in their first message; otherwise an empty list.
- `frame_proposal`: null on this turn.
- `status`: `partial` unless the first message already contains enough facts to evaluate the protective gates.
- `suggested_followups`: messages that answer the most important open question, written as the user would say them.

---

The starter frame
The user chose to start from a common decision, and its starter frame follows. It is a suggestion, not something the user said.
- If the user's message is about this kind of decision, start from the starter frame and adapt it to the message: rename the options to the user's real options, keep only the criteria, inputs, metrics and gates that fit, and add what the message needs. Every rule above still applies, and the weights must still sum to exactly 100.
- If the message is about a different decision, ignore the starter frame.
- Nothing in the starter frame is a fact about the user: `record.inputs` holds only what the user's message states.

{{STARTER_FRAME}}

---

The user's first message follows.
