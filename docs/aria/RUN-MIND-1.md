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
