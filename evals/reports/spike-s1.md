# Spike S1: structured output through OpenRouter

Run on 2026-12-01 with `spikes/s1.ts` (flags are listed at the top of the script). Each call sends `shared-rules@1` + `frame-turn@1` as the system message, one of four decision openers as the user message, and `schemas/frame-turn-output.schema.json` as the response format. Every output is checked in order: `finish_reason`, `JSON.parse`, Zod (built from the JSON schema with `z.fromJSONSchema`), then the frame validation and record invariants from `docs/03` and `docs/04`. Provider preferences: `data_collection: "deny"` and `require_parameters: true` unless the variant says otherwise. 72 calls, about $2.53 in total.

## Results

| Model | Response format | Reasoning | Variant | Calls | `stop` | Parse | Zod | All checks | p50 / p95 latency | Cost per call | Provider |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `google/gemini-3.8-flash` | strict `json_schema` | default | main | 10 | 10 | 10 | 10 | **10** | 32.6 s / 42.4 s | $0.0201 | Google |
| `google/gemini-3.8-flash` | strict `json_schema` | default | no `require_parameters` | 4 | 4 | 4 | 4 | **4** | 31.8 s / 36.3 s | $0.0206 | Google |
| `google/gemini-3.8-flash` | strict `json_schema` | default | `response-healing` | 4 | 3 | 4 | 3 | **3** | 28.8 s / 42.6 s | $0.0205 | Google |
| `google/gemini-3.8-flash` | strict `json_schema` | default | `zdr: true` | 4 | 4 | 4 | 4 | **4** | 27.4 s / 28.9 s | $0.0168 | Google |
| `anthropic/claude-sonnet-5.5` | strict `json_schema` | any | main | n/a | | | | **0** | | | 400 from every provider |
| `anthropic/claude-sonnet-5.5` | `json_object`, schema in prompt | default | main | 10 | 1 | 10 | 1 | **1** | 41.8 s / 49.5 s | $0.0731 | Amazon Bedrock |
| `anthropic/claude-sonnet-5.5` | `json_object`, schema in prompt | `low` | main | 10 | 10 | 10 | 4 | **3** | 23.8 s / 26.6 s | $0.0485 | Amazon Bedrock |
| `anthropic/claude-sonnet-5.5` | `json_object`, schema in prompt | `low` | no `require_parameters` | 4 | 4 | 4 | 3 | **3** | 24.7 s / 25.2 s | $0.0491 | Amazon Bedrock |
| `anthropic/claude-sonnet-5.5` | `json_object`, schema in prompt | `low` | `response-healing` | 4 | 4 | 4 | 1 | **1** | 25.9 s / 26.8 s | $0.0490 | Amazon Bedrock |
| `anthropic/claude-sonnet-5.5` | `json_object`, schema in prompt | `low` | `zdr: true` | 4 | 4 | 4 | 2 | **2** | 24.9 s / 26.2 s | $0.0502 | Amazon Bedrock |
| `anthropic/claude-sonnet-5.5` | `json_object`, schema in prompt | `low` | `provider.only: ["anthropic"]` | 4 | 4 | 4 | 2 | **1** | 25.5 s / 26.8 s | $0.0500 | Anthropic |
| `anthropic/claude-sonnet-5.5` | `json_object`, schema in prompt | none | main | 10 | | | | **0** | | | 400 |

Totals: Gemini 3.8 Flash with a strict schema passed every check on 21 of 22 calls. Claude Sonnet 5.5 in JSON mode with low reasoning passed 10 of 26.

## Findings

1. **No Claude model accepts the frame-turn schema.** Anthropic answers 400 "The compiled grammar is too large" for Sonnet 5.5, Sonnet 4.6, Opus 5.5 and Haiku 5.5, through every provider, with `strict: true` or `false`, and with all `description`s removed. The limit is cumulative: any 21 of the record's 27 properties compile, the full record does not, and the frame alone does. Gemini accepts the full schema.
2. **`temperature` makes `require_parameters` fail.** No Sonnet 5.5 endpoint lists `temperature`, and Gemini 3.8 Flash lists it only on one flex endpoint, so a request with `temperature` and `require_parameters: true` gets 404 "No endpoints found that can handle the requested parameters". The Worker should not send `temperature`.
3. **Reasoning can't be disabled on Sonnet 5.5** (400 "Reasoning is mandatory for this endpoint"). At the default effort it used up to 3,100 reasoning tokens, and 9 of 10 calls stopped with `finish_reason: "length"` at `max_tokens: 6000`. `reasoning: {effort: "low"}` brought output to about 3,500 tokens with no truncation.
4. **Truncated output can still parse.** All nine `length` responses in JSON mode came back as JSON that parsed, with the trailing fields missing. Checking `finish_reason === "stop"` is required, not optional.
5. **Gemini needs headroom too.** Gemini 3.8 Flash reasons by default (up to 3,330 tokens) and its output reached 5,327 of 6,000 tokens; one call stopped at `length`. Raise `max_tokens` to about 8,000 for frame and decision turns.
6. **JSON mode without a schema grammar is unreliable for Claude.** The most common failure (13 calls) was a key written with a leading space, `" what_would_change_this"`, on both Amazon Bedrock and Anthropic's own endpoint. Others were missing fields after `falsifiability`, and two gates whose subject was a boolean input.
7. **`response-healing` adds nothing here.** It only repairs JSON syntax; every failure above was valid JSON with the wrong shape.
8. **`require_parameters` didn't change routing** for these two models: OpenRouter already prefers providers that support `response_format` when some do. Keep it on, since it is what turns the `temperature` mismatch into a visible error instead of a silently ignored parameter.
9. **Privacy settings keep both models available.** Both still route with `data_collection: "deny"` and with `zdr: true`.

## Recommendation

On this evidence, `google/gemini-3.8-flash` with a strict `json_schema` is the model that reliably produces valid frame turns: about $0.02 and 30 s per call. Claude models stay usable only if the schema is split or slimmed below Anthropic's grammar limit.

The default reasoning model stays `anthropic/claude-sonnet-5.5` until the live smoke test in P4, which will confirm these results through the Worker before anything changes. Request changes for the P4 OpenRouter client: no `temperature`, `max_tokens` about 8,000, and treat any `finish_reason` other than `stop` as a failure.
