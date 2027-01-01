# MS-NET (2 January 2027)

Branch ms-net, not pushed. No database change, no model call, nothing sent, charged or refunded.

**M80, sign-ins kept locked**
- New Xero, Kounta, Lightspeed, Shopify, Google and TikTok sign-ins, the older Facebook one, and Aria's own Instagram token are saved encrypted, each for its own shop, through the one lock Square and Slack already use (`src/lib/integrations/token-store.ts` over `src/lib/encryption.ts`). Each was saved as plain text before.
- One saved unlocked is still read, and is saved again locked the next time it is used. No script touched a row. A sign-in nobody uses stays as it is.
- No key set up: the connection page says so, nothing is exchanged and nothing is saved. A connection that exists keeps working; its next token is kept in the form it had, because Xero cancels the old one at once.
- The influencer settings page no longer receives the token, only dots.
- Why not the database vault (`src/lib/connectors/vault.ts`): it holds only connections that have a row in `pos_oauth_integrations`; these live in other tables, which a dozen places find by "token is not empty".
