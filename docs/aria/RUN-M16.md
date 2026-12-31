# RUN — M16 ADM-DISCLOSURE-1 (1 Jan 2027)

Scope: say plainly which decisions about people Aria makes by itself, which it only helps with, and what information it uses. No schema change, no LLM call (+$0.0000/business/day), reads only.

## Built
- `src/lib/compliance/auto-decisions.ts`: the list, and the paragraph an owner can start their own policy from. It names only what is switched on.
- `/dashboard/compliance/decisions` (owner only), linked from Compliance, in Everything and in the product map. API `/api/compliance/auto-decisions`; a failed read is an error, never "off".
- `src/app/privacy/page.tsx`: section 3 said the owner stays in control of all decisions, which is not true of rules they switch on. It now lists them. Section 6 said the United States; the database is in Sydney.

## Rules
- A new `*auto*`, `block_*` or `publish` switch in the team, early pay or roster settings fails the test until someone decides whether it belongs in the list.
- Nothing says whether the law covers a business. Source: OAIC, APP 1.7 and 1.8, read 1 Jan 2027.

## Checked
Mutations: list everything, swap decides/helps, add an unlisted switch: each red. `decisions-flow.mjs` 3 steps at 390 and 1280 in the pretend shop.

## Open
- PARK (founder): the wording is legal wording. Not on `main` until he says yes, and a lawyer should read it.
- The privacy page's line that AI providers "do not train on your data" was not checked for each provider. The code can also call OpenRouter, Deepgram, ElevenLabs, Tavily and Perplexity, which section 4 does not name.
