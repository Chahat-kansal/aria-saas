# MS-WATCH (1 January 2027)

Branch ms-watch, not pushed. No database change, no model call, nothing sent, charged or refunded.

**Done**
- **M129, M130.** Cashier report, "Changes over weeks": discounts by hand, discounts of 30% or more, cancelled sales, refunds and the drawer opened with no sale, for every 100 sales. The last 4 weeks beside the 8 before, for a person and the shop, with the sales behind it. Said only with 80 recent and 160 earlier sales, 6 times or more, half as much again, and a difference chance would make less than once in 1,000. Mondays: one quiet card that names nobody.
- **M96.** Owner's phone, Today, "See each sale". The push is off until the owner turns it on; smallest sale ($50 to start) and quiet hours (9 pm to 7 am to start) are theirs to set; at most one message every 5 minutes. New timed job: `/api/cron/live-sales`.
- **M95b.** "Play today's minute" on the page after Close the day. Figures come from `loadMoney`, as on Made today. On a till it is there only when the owner or a manager is signed in with their PIN.
- **M54.** A total for each kind of thing waiting. What gives no amount is named. Approving is unchanged.
- **M102b.** Early fraud warnings and disputes on online orders, invoices, payment links, booking deposits, gift cards and top-ups, through both signed addresses, read again from Stripe, and matched in one place (`thingFor`). One that fits nothing is still shown, with its amount and date. Shown in Needs you with the date to answer by. Nothing is refunded.

**Who sees the facts about people and the live list:** the owner, and a manager with "View reports" ticked.

**Found and fixed:** the Cashier report showed 0 cancelled sales and 0 drawer openings for everybody. It read `pos_action_log`, which nothing writes those to. It now reads `pos_audit_log`, and counts discounts taken off a line.

**Not done:** a dispute on Aria's own account (payments from before a shop connected its Stripe) has to be answered by Aria; the card tells the owner to contact Aria. An end-of-day markdown is saved like any discount, so it counts as one; the page says so. A cancelled sale, refund or drawer opening can only be compared from the day the till began to write it down.

**Proof:** the real app on the pretend shop at 384 and 1280 (`scripts/phone-pass/watch-flow.mjs`), pictures looked at. Eight deliberate breaks each turned a test red. Not proved: a push arriving on a real phone, the sound, a real message from Stripe, the speed for a very busy shop.

**A person must do:** in Stripe, add to both addresses the events radar.early_fraud_warning.created and .updated, and charge.dispute.created, .updated and .closed. Until then no warning or dispute arrives.
