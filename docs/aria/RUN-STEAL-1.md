# RUN — STEAL-1 (23 Dec 2026)

Five mechanics seen elsewhere, rebuilt as our own. Branch `steal-1` from main `a7735adb`. Not pushed.
No DDL, no production writes, no messages, no AI calls (+$0.0000/business/day for every phase).

## The three things to know
1. **On Sip today, the reward calendar and the booking extra show nothing.** The last completed sale was 25 Aug 2026.
   Both say so (or show nothing) rather than guess. They start working when sales do.
2. **PARKED, money: reward buttons at the till take 0 points.** `api/pos/loyalty/scan-lookup` reads `points_value`, but
   point rewards keep their price in `threshold_value` (Sip: 200 / 150 / 500, `points_value` 0). After a scan, the till
   offers "Free Flat White (-0 pts)" to everyone, with no discount. Customer pages use the right number.
   Decision needed: may the till charge `threshold_value`, and should it take the item off the bill?
3. **Nobody at Sip has a till login except the owner.** Until staff sign in with their own PIN, sign-ups are credited
   only when exactly one person is clocked in. Everything else is recorded as not known.

| phase | commit | what already existed | what is new | where the owner opens it |
|---|---|---|---|---|
| 1 Join credit | 53314e46 | enrolment (till, kiosk, web), identity linking, timesheets, till users; no attribution | person stamped on the new member (`pos_customers.custom_fields.join_credit`), counts and who came back, off switch | Loyalty > Members; Staff > Performance; a staff profile |
| 2 Reward calendar | 5a8105f3 | rewards, offers with start/end dates, slow-day page (whole days only), Decisions | quiet two-hour windows, cost, break-even, one-tap proposal, publish on approval, results of earlier runs | Loyalty > Rewards |
| 3 Booking extra | 4a0cdaa0 | public booking flow, services, tables | one optional item by time and party, owner switch with preview, note on the booking | Bookings > Services |
| 4 Closest reward | 46c52377 | next-reward ring on the customer Rewards page; display greeting; receipt loyalty block | one exact line on the customer display and on-screen receipt | POS > Customer Display; print receipt |
| 5 Growing card | see git log | wallet card, barcode, wallet passes, points ring | animated card from real progress, points or stamps | customer's /[slug]/wallet |

## Mutation checks (each reverted after going red)
- P1 `people.size === 1` -> `>= 1`: 1 red (two people on shift).
- P2 silent-venue guard removed: 2 red.
- P3 dietary-claim test removed: 5 red.
- P4 rule-type filter removed: 1 red ("spend A$20" read as a 20-point reward).
- P5 `>=` -> `>` on an opened flower: 2 red.

## Decisions taken
- Settings live in one `agent_settings` row (`loyalty_extras`), through the inbox's compare-and-swap writer. No new table.
- The owner's own login is never credited to the staff member who happens to be clocked in.
- An approved reward window publishes the reward's existing name and description. No new customer wording. No message.
- A reward window can be approved from Decisions or Autopilot; both run it once, and only while it is pending.
- Booking extra: noted in `bookings.aria_notes`, marked "Not paid". Not added to `amount` or the confirmation email.

## Parked / not done
- The confirmation email does not mention the extra (message wording).
- Closest reward is not on emailed, designed-template or public web receipts. The web receipt can be forwarded, so a
  balance there is a privacy decision.
- Online self-sign-ups are not credited to staff: a QR at the counter looks the same as one at home.
- Not seen in a signed-in browser. Panels were rendered at 375px in Chromium with sample data.

## Found, not touched
- The customer display's "+N points earned" is `floor(total)` whatever the venue's earn rate is (terminal page).
- Wallet page: `loyalty_preload_ledger` is read with columns `type` and `description`; the table has `entry_type` and
  `note`, so top-up history never appears. The error is discarded.
- `[slug]/page.tsx` and the customer Rewards page treat every rule's `threshold_value` as points, including
  dollars-spent and nth-visit rules.
- The wallet card shows "0 pts" for a venue that runs stamps.
