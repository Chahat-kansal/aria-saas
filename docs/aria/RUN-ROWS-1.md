# RUN — ROWS-1 (1 Jan 2027)

The database returns 1,000 rows at most. No schema change, no LLM call (+$0.0000/business/day).

## Found
- The "stopped at 1,000 rows" warning on the onboarding tour was false: those reads only count (HEAD). Nothing was cut there.
- The warning was silent for `.limit(5000)` and the like, which are cut the same. 43 reads did this.
- Admin costs: Anthropic all-time is $51.12 over 23,725 rows. 1,000 rows add to about $7. December is $8.29, against about $3.
- Handing in a stock count read 1,000 lines, so in a bigger count the rest were never applied. A failed read closed the count with nothing changed; it is opened again now.
- "What is low?" and "what is dead?" in Ask Aria looked only at the 200 products with the least stock. Dead stock sits at the other end.
- Dead stock report: a product sold often crowded out the rest, which read "never sold".
- Shift report and cash session: every sale of the session now.
- Job health read the newest 1,000 runs, so a job that stopped weeks ago could be missing.

## Rail
`src/lib/pos/rows-1.test.ts`: no read may ask for more than 1,000 in one go. Use `allRows(….order('id'))`.

## Left alone (founder): who gets messaged
Each of these picks people from a short list. Fixing them sends more messages, so not without a yes: NPS (`aria/nps`, first 1,000 sales), winback launch (first 1,000 customers), campaign send (500), marketing campaigns (200).
