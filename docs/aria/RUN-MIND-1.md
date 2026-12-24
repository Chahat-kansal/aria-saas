# RUN MIND-1: one mind answers in Ask (24 Dec 2026)

Founder: "ask aria doesn't look intelligent enough still" and "go free and make every reply type on the spot, not fixed template answers".

- **Changed:** a real question goes to one strong model (Sonnet 5.5) with every tool, the live facts and the whole chat. It looks until it can answer and writes the answer for that question. Before, it went to four advisers filling boxes, a fixed stock reply, a calculator for every "should I", or a lane that could not see the business.
- **Kept:** four advisers behind "Think it through"; the $0 setup coach for a business that has not started trading; order approval with its confirm step; the cheap path for plain look-ups; allergen, price and stock guards; the monthly budget cap.
- **Off switch:** `ARIA_ONE_MIND=off`. Model: `ARIA_MIND_MODEL`.
- **Facts fix:** a last sale is no longer called a POS sync.
- **Figures:** a suggested price ("I'd price it at $8.50") is judgement and is kept; a figure stated about the records with nothing behind it is still removed.
- **Tests:** old-route tests pinned with the switch off; new `mind.test.ts`, `one-mind-routing.test.ts`. Four mutations, all red. Ask eval 490/508 (floor 488); ten routing tasks now expect the new route.
- **Not run:** a real model answer (no key here), `check:live`, smoke, e2e-local. Real cost to be read from `aria_ai_calls` (`model_id='claude-sonnet-5-5'`, `agent_key='ask_aria'`).

## MIND-2 (24 Dec, founder: "4 to 9 cents USD per question is a lot")
- Every question goes to Haiku 5.5, which thinks before it answers: $0.10 in / $0.50 out per MTok, a twentieth of Sonnet 5.5. Estimate $0.003 to $0.006 a question. Plain look-ups use it too; they cost more on Haiku 4.5.
- If it refuses a request, Haiku 4.5 answers. `ARIA_MIND_MODEL=claude-sonnet-5-5` puts the dearer model back.
- Ask eval 488/508 (floor 488). No real answer read yet.

## CLOCK-MIN-1 (24 Dec, founder's phone: $307 wages for 0.1 h)
- The award's shortest shift was added to every clock record. Now once for each time a person comes in; records under an hour apart are one visit; under ten minutes in all is paid as clocked, with a question to the owner. Same rule in the pay run.

## MIND-3 (24 Dec, from the first real answer, 9:06 am: 4 look-ups, 14 s, US 7 cents on Sonnet 5.5; the same tokens on Haiku 5.5 are about US 0.4 cents)
- **Counts were cut at 1,000 sales.** Ask said May was $6,650 from 320 sales; it was $19,144 from 966. Every sales look-up now reads all pages and fails loudly if one is missing.
- **Aria remembered her own guesses as facts** ("the sync is broken", over a dozen copies since June). A memory now needs the owner's own words, checked in code. Her suggestions are stored as suggestions, not as the owner's decisions.
- Hourly sales used the server's clock, not the shop's. Tool names no longer appear in answers. A read cut at 1,000 rows is logged.
- **Waiting for the founder:** switching off the false memories already saved for Sip.

## MIND-4 (25 Dec, from the first Haiku 5.5 answers: US 0.14 to 0.45 cents, 3 to 7 s)
- Aria could total sales but not open one, and said a sale of three items had none. New look-up `get_sales_list`.
- The dashboard ran the four-adviser council on every load before the day's brief exists, and after each invoice: 8 runs in 15 minutes, about US 7 cents each. A brief under six hours old is now shown again; the owner's Refresh still makes a new one. Saves up to about $0.50/business/day.
- A date no longer counts as a figure in the check on invented numbers.
