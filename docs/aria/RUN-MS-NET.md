# MS-NET (2 January 2027)

Branch ms-net, not pushed. No database change, no model call, nothing sent, charged or refunded.

**M80, sign-ins kept locked**
- New Xero, Kounta, Lightspeed, Shopify, Google and TikTok sign-ins, the older Facebook one, and Aria's own Instagram token are saved encrypted, each for its own shop, through the one lock Square and Slack already use (`src/lib/integrations/token-store.ts` over `src/lib/encryption.ts`). Each was saved as plain text before.
- One saved unlocked is still read, and is saved again locked the next time it is used. No script touched a row. A sign-in nobody uses stays as it is.
- No key set up: the connection page says so, nothing is exchanged and nothing is saved. A connection that exists keeps working; its next token is kept in the form it had, because Xero cancels the old one at once.
- The influencer settings page no longer receives the token, only dots.
- Why not the database vault (`src/lib/connectors/vault.ts`): it holds only connections that have a row in `pos_oauth_integrations`; these live in other tables, which a dozen places find by "token is not empty".

**M77, one health score**
- One sum, no model: `src/lib/aria/health-score.ts`, read by `health-read.ts`. The menu, Home, the morning briefing, Ask Aria and the brain's reports use it. Canopy shows the menu's. No report carried a score; none was added.
- Starts at 100. Off: takings down more than a fifth on the week before, 15. Each counted product out of stock, 10, up to 30. More than one customer in ten not in for 60 days, 15. Each unanswered review, 5, up to 20. A staff visa ended or ending in 30 days, 20. Home lists each part and what it took off.
- Fewer than two parts to measure: "Not enough data yet". A part that could not be read: no score, and it says which. Before, a failed read counted as nothing wrong.
- **Whose numbers change.** Home: every shop, because the model made that number up from a sample; it now equals the menu's. The menu: shops with Google reviews waiting for an answer go down (the old sum read an older, separate reviews table); shops with a list of customers who were never recorded as in go up (they were called lapsed); shops with a product whose count was never entered go up (it was called out of stock); shops with one thing to measure lose their grade.
- Left alone, because they measure other things: the website's SEO score and the stock room's score.
