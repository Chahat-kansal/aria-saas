# RUN MS-OFF-SWITCH (27 Dec 2026)

**In one screen.** The off button on the Agents page reached no agent. Now off is off, in one place that every agent and its timed jobs ask. An owner who pressed it before is obeyed from the first run. A guest is only marked a no-show by Aria on a day when the shop marked arrivals; otherwise the owner is asked. The loyalty hold now holds. No database change, no menu change, no customer message changed, no model call.

- **After this goes live, some agents may go quiet.** Those are agents an owner switched off earlier, when the button did nothing.
- **For the founder:** six points under "For the founder to decide". The first matters most.

## 1. Off is off
| Part | Where |
|---|---|
| The one place. Off if either place says off. Cannot be read: off | `src/lib/agents/switch.ts` |
| Every agent, through `base-agent.ts`; the nightly meeting | `proposal-council.ts`, `cron/council-session` |
| Jobs and agents that never asked at all | supplier negotiation, end-of-day stock check, BAS drafts and reminders, weekly AI-visibility check |
| Saves write both places, keep the rest, and save nothing when the old settings cannot be read | `api/agents/council/settings`, `api/pos/agents/[type]` |
| Three writes that could have switched a stopped agent back on | menu reset, flash-offer learning, both settings routes |
| The Agents page showed every agent as Active after a reload. It now shows what is saved, and puts the button back if a save fails | `dashboard/agents/page.tsx` |

**The shop-wide setting** (Suggest or Co-pilot) was saved but customer-value offers, quiet-time offers, staff texts and review replies never looked at it. Acting without asking now needs both the agent's own Auto and the shop-wide one. No screen can set an agent's own Auto, so no shop is expected to notice.

Payday Super reminders do not stop with the BAS agent. They belong to payroll, and stop when the super is marked as sent.

## 2. Each switch, off through the real route, then the real job
On first, to see it act. Then off, to see nothing sent, changed or written.

| Decision | Test |
|---|---|
| Daily reviews, value offers, quiet-time offers, the agents' meeting, birthday, win-back, points expiry, review after a sale, shop-wide setting | `src/lib/agents/off-switch.test.ts` |
| Early finish texts | `src/lib/agents/labour-rates.test.ts` |
| Publish and build a roster | `src/lib/staff/auto-roster.test.ts` |
| First who fits | `src/lib/staff/bids-self-service.test.ts` |
| Swaps, hard stops | `src/lib/staff/team3-rules.test.ts` |
| Timesheets | `src/lib/staff/team3-timesheets.test.ts` |
| Late alert | `src/lib/staff/team3-day.test.ts` |
| Early pay, and approving it | `src/lib/staff/team3-pay.test.ts` |
| Hiring summaries | `src/lib/staff/team3-hiring.test.ts` |
| Inbox replies | `src/lib/inbox/off-switch.test.ts` |
| Loyalty hold | `src/lib/loyalty/hold.test.ts` |

**Decided by Aria with no switch at all:** which group a customer is in; blocking an abusive chat message; marking a training quiz (the owner sets the pass mark); loyalty tiers (the owner sets the levels); a discount at the till (the owner writes the promotion); no-shows (now only on days with arrivals).

**One promise kept by doing less.** The Loyalty page has a box "Points expiry (days, 0 = never)" that the expiry job never read. Where the months were never set and the owner saved 0 there, points no longer expire.

## 3. No-shows
- The nightly job marks a day only if that shop marked at least one booking as arrived that day ("Complete").
- **Seating a table is not counted.** A table forgets when it is cleared, and seating it does not say which booking came.
- "Needs you" asks about the latest unanswered day in the last 7: "3 bookings yesterday were not marked: did they come?" Buttons: They all came, None came, One by one. Only bookings still unmarked are changed.
- Past no-shows are untouched.

## 4. Points on hold
The setting existed in the database and no screen showed it. It is now a tick box under Loyalty, beside the flags, off to start. While it is on, a member with an open flag still earns but cannot spend. It is checked at the scan (before the customer's code is used up), at the counter and on the owner's page, and the till hides the rewards. A till that is already open learns of a new flag when it is reloaded; if a sale is made before then, the points for it are still taken, so nobody is given a reward for free.

## For the founder to decide
1. **Review requests:** should choosing Suggest for the whole shop also stop the daily review texts? Today it does not, though the words say nothing is sent without you.
2. **Auto on the Agents page:** it says Aria will carry out approved proposals, but the code never does, because it checks a copy from before the approval. Should it be made to work, or should the button go?
3. **Points expiry has two boxes:** the job follows the months box only, and a number in the days box does nothing. Which one stays?
4. **The words "every action waits for your approval":** they are not true of things an owner has switched on, such as swaps, timesheets and birthday rewards. Should the sentence say so?
5. **The privacy page** still says AI content is "always a suggestion". That needs the adviser's wording.
6. **Customer groups and blocked messages** have no off switch. Should they?

## Checks
- Mutations: 32 in all. 30 went red the first time. "Asks about today" stayed green because the read also leaves today out, and "the list ignores the shop-wide setting" had no test. Both now have one and go red.
- Tests changed on purpose, with the reason in each: the nightly no-show test, the staff text test, the settings-route test.
- Gates: tsc 0, eslint no errors. Full suite: 9,608 of 9,611. Two were mine and are fixed: my own rail counted `base-agent.ts` as an agent, and I had changed a type the till's own test holds still. The groups they touch ran again: 1,346 of 1,346.
- The third, `src/lib/aria/similar/similar.test.ts`, is not from this work: it fails the same with my `src/lib/aria` changes taken out. It counts days from the clock and was run just before 1 am. Not changed.
- Not seen in a signed-in browser. `npm run build` was not run here.

No LLM call was added: +$0.0000/business/day.
