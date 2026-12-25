# RUN — TEAM-5, batch 2, part 2: one schedule, and pay slips nobody can make up (25 December 2026)

Branch `team-5`. Not pushed. No database change. No message sent. No new dependency. No LLM call: +$0.0000/business/day (one was removed).

## The three things to know
1. **There is one schedule now.** Day, Week and 4 weeks, with people down the side. The three old views are joined.
2. **Pay slips come only from the pay run.** An AI model used to write or redesign them, and a template guessed the year's tax.
3. **Next: the shift tools, repeating patterns and time off from the roster.** They are not in this part.

## Item 1: pay slips
- `/print/payslip/<id>` uses the plain pay slip layout, the same one staff see in their app.
- `/api/documents/generate` refuses any pay slip before it reads data or calls a model.
- The saved pay slip template is not used. It has no payment date, deductions, allowances or super fund, and it has year-to-date boxes the pay run cannot fill.

## Item 2: the one schedule
| | |
|---|---|
| Day, Week, 4 weeks | A phone opens on Day, a wide screen on Week. The choice is remembered on that device |
| People rows | Hours, agreed or wanted hours, job, area, type, shifts, wages and phone. The owner picks which show and what to sort by |
| What to show | Together by job or area; only one area, job or person; wider hours |
| Open shifts | Their own row at the top, and "+ Open shift" beside the views |
| 4 weeks | Says which weeks staff can see. Tapping a day in another week opens that week |
| By area | Still lists the days nobody is on in an area |
| Leaving a week | Asks first if there are changes not saved |
| If the schedule cannot load | The plain grid shows, so shifts can still be edited |

Wages that are not known say "unknown", never a smaller total. Phone numbers go to the owner only. Agreed hours already on a person's file now also reach auto rostering.

## Award notice days
Clauses and version dates are in `src/lib/staff/award-rules.ts`: Retail MA000004 cl. 10.10(a) and 15.9(e), Restaurant MA000119 cl. 15.3(d), Hospitality MA000009 cl. 15.5(d) and 15.6(a). The figure stays 7 days. The pages came back as a stored copy, so a very recent amendment could be missing.

## Found while testing, and fixed
- **On a phone, Week and 4 weeks were not a table.** The app turns wide tables into cards on small screens, which stacked the days. Every step had passed; the pictures showed it. The browser script now checks that days sit side by side.
- The phone Day view said "not recorded" without saying what.
- One test for owner-only phone numbers passed for the wrong reason: its manager was turned away earlier.
- Commit `a25eaabf` went in with one failing check in `print-payslip.test.ts` (a fault in the test). Fixed in the next commit.

## Mutation checks
15 of 15 unit checks turned red, after the phone number test was fixed.
The browser check for days side by side also failed with the table fix taken out (Week and 4 weeks), and passed with it back.

## Browser runs, pretend shop, 384px and 1280px
- Schedule and pay slips (`team5c-flow.mjs`): 12 of 12 at both sizes, on the final screens. The first phone run failed nine steps: the roster read timed out while the test server was still compiling, and the page said so with "Try again".
- Batch 1 (`team5-flow.mjs`): 20 of 20 at both sizes, including the four roster steps not proven before. The first wide run failed five steps because the test server ran out of memory and restarted; the rerun on a fresh server was clean.
- Auto rostering (`team5b-flow.mjs`): 11 of 11 at both sizes. Run before the last two small screen fixes above.

## Not tested, not done
- Not opened as a real user on the live app.
- Other documents (invoices, sales reports and so on) can still be written by a model in `/api/documents/generate`. Not changed; worth a decision.
- `RosterByArea.tsx` is no longer used. Left in place.

## Gates
Run on `d1ebc7f5`: tsc 0 errors, build exit 0, eslint 0 errors, canon rail clean. Full vitest: 7,898 passed, 2 failed.
Both failures were `public/widget/chat/booking.test.ts`, which books for 25 Dec 2026 at 10 am, a time that passed today. Not from this work; ship-4 had already fixed it (`9205b571`), merged in afterwards, and that file passes. Full tsc, vitest and build were not run again after that merge (tests only), because the live push needed the machine.
