# RUN MIND-1: one mind answers in Ask (24 Dec 2026)

Founder: "ask aria doesn't look intelligent enough still" and "go free and make every reply type on the spot, not fixed template answers".

- **Changed:** a real question goes to one strong model (Sonnet 5.5) with every tool, the live facts and the whole chat. It looks until it can answer and writes the answer for that question. Before, it went to four advisers filling boxes, a fixed stock reply, a calculator for every "should I", or a lane that could not see the business.
- **Kept:** four advisers behind "Think it through"; the $0 setup coach for a business that has not started trading; order approval with its confirm step; the cheap path for plain look-ups; allergen, price and stock guards; the monthly budget cap.
- **Off switch:** `ARIA_ONE_MIND=off`. Model: `ARIA_MIND_MODEL`.
- **Facts fix:** a last sale is no longer called a POS sync.
- **Figures:** a suggested price ("I'd price it at $8.50") is judgement and is kept; a figure stated about the records with nothing behind it is still removed.
- **Tests:** old-route tests pinned with the switch off; new `mind.test.ts`, `one-mind-routing.test.ts`. Four mutations, all red. Ask eval 490/508 (floor 488); ten routing tasks now expect the new route.
- **Not run:** a real model answer (no key here), `check:live`, smoke, e2e-local. Real cost to be read from `aria_ai_calls` (`model_id='claude-sonnet-5-5'`, `agent_key='ask_aria'`).
