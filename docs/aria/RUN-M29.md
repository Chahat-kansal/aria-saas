# M29 MODEL-ROUTER (1 January 2027)

**What was already there:** each kind of work is matched to a model in one file (`src/lib/aria/jobs.ts`), background work runs on Haiku 5.5, questions on the one mind, money advice on Sonnet. Not rebuilt.

**What was missing:** nothing looked at how private the words were. 168 files call an AI company without the gateway, so a rule in the gateway would have missed most of them.

**Done**
- `src/lib/ai/personal.ts` + `outbound.ts`: phone numbers, emails, card, bank, BSB, tax file and Medicare numbers are swapped for stand-ins before any request to Anthropic, OpenAI, Google, OpenRouter or Perplexity, and put back in the reply, streamed replies and tool calls included. It sits in the server's `fetch`, switched on in `src/instrumentation.ts`, so no caller can go round it. The OpenAI library carries its own fetch: its four callers pass `aiFetch`, and a test fails if a new one does not.
- OpenRouter, the free models included: only hosts that do not keep or train on what they are sent.
- The nightly reliability test was marking Haiku 4.5, which has answered no owner since MIND-2. It now runs the model Ask uses, at about a tenth of the price. Expect its score to move on the first night: it is measuring something else.
- `ARIA_HIDE_PERSONAL=off` turns the hiding off without new code.

**Not hidden, and why:** names, street addresses, birthdays (Aria needs them to answer), pictures and sound (no text to swap). "On-device for personal data" from the index line stays rejected, as decided in BRAIN-ENGINE-1.

**Checked:** `outbound.test.ts` drives the real Anthropic library, with streams cut at every length; four mutations went red. On the built app, `scripts/phone-pass/hide-flow.mjs` asked Ask Aria and the in-store chat with a number and an email, and read what a pretend AI company received: stand-ins only, real values on screen.

No LLM call added: +$0.0000/business/day

## KEYLESS-1 (same evening)

Watching M29 go live showed OpenAI answering jobs that belong to Claude. Cause, older than M29: the browser tests on GitHub use the real database and have no AI key. The library's "could not resolve authentication" was recorded as "Claude is down" for everyone, for an hour, on every push. `circuit-breaker.ts` no longer writes or obeys an incident with that cause. A key Claude itself refuses still counts.

Follow-up: Ask reports a keyless outage as "all providers returned empty", so a total outage is not recorded at all from a machine with no key. The hiding rule is now installed in the Node server only; the edge gate calls no AI.

**Seen, not fixed (needs the founder):** the same GitHub tests run against the live database. On 1 Jan at 20:46-20:48 Melbourne they used up its connections (PGRST003, statement timeouts) and four live pages and one product list timed out. `e2e.yml` asks for a separate test database; its secrets point at the live one.
