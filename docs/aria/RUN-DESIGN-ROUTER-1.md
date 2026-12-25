# RUN-DESIGN-ROUTER-1 — a cheap designer, Claude on either side of it (26 Dec 2026)

Founder's ask: "context/data comes from Claude but the design comes from these AIs to save cost … yes built it this way with deepseek."

| step | before | now |
|---|---|---|
| plan (what goes on the page) | Sonnet 4.6 | Haiku 5.5; Sonnet 4.6 if its plan is unusable |
| draw | Sonnet 5.5 | DeepSeek V4.1 Flash through OpenRouter; Sonnet 5.5 if it fails or its page still fails the look check after one fix |
| look at the printed page | Haiku 4.5 | Haiku 5.5 |
| small changes and fixes | Sonnet 5.5 | DeepSeek; Sonnet 5.5 when the patch lands nowhere |
| vouchers, cards, certificates, invitations, infographics, menus in a named style | code sandbox (two vouchers: 29c and 90c) | the same page designer, at their own paper size |
| logos, odd formats, conversions, bleed/die-cut/foil | code sandbox on Sonnet 5.5 | same sandbox, Haiku 5.5 first, Sonnet 5.5 if nothing usable came out |

- One setting: `ARIA_DESIGN_MODEL` (any OpenRouter id, or `claude`). `ARIA_DESIGN_HOSTS` overrides the host list.
- Privacy: DeepSeek runs only on US-region hosts and only on hosts that do not keep or train on data. `designCatalogue()` gives names, column types, row counts and text lengths: never an amount and never a product row. It does see the owner's request, the shop name and the plan's words. A test holds this. Exception, by nature: a change to a finished page sends that page's source, whose figures are still markers.
- Cost logged per call from OpenRouter's own `usage.cost`.
- No schema change. Everything the old route could make is still reachable (RULE 0).

NOT VERIFIED: a live DeepSeek drawing. This workspace has no OpenRouter key and Vercel's AI Gateway refused the test call. The first real file proves or disproves it; if the call fails, Sonnet draws and the failure is in `aria_ai_calls` (provider openrouter).
