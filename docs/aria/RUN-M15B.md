# RUN M15B: what was added onto the live super page (27 Dec 2026)

**In one screen.** Two chats built M15. The one that went live (19ea68e1, `RUN-M15.md`) is the base and the only one left. This run took out the second copy and carried over what only it had. There is one date rule, one place super is marked as sent, one page and one reminder a pay.

## What M15B adds
| What | Where |
|---|---|
| Whose fund is missing, by name, on each pay | `super-due.ts` `no_fund`, `SuperDue.tsx` |
| Mark super as sent for some people. The rest stay to send, with their own amount and last day | `super-due.ts` `withPeopleSent`, the same `POST /api/staff/super` with an optional `people` |
| "Keep $X aside for super": approved and not sent, on a draft, worked, and still to come this week. Estimates say "about". People with no pay rate are named | `super-due.ts` `superAside`, `super-due-load.ts` |
| Two rows in "Needs you": late, and due within 3 business days. Both open Payroll, Super | `attention.ts`, `NeedsYou.tsx` |
| "Some public holidays are not published yet" where it can move the date | `au-public-holidays.ts` `atoHolidaysUnknown` |
| The super file: a last column "Marked as sent on", and a new person's own later date | `pay-files.ts` `superCsv` |
| One reminder a pay even if its date moves afterwards. It was matched on its title, and the title has the date in it | `super-remind.ts` |
| The nightly super reminder runs even when the BAS part fails or the BAS agent is off. `super_failed` counts shops it could not do | `bas-monitor` |

**How a part-sent pay is kept.** The live line "Super sent on 2026-12-22" still means everybody. For some people it is "Super sent on 2026-12-22 for: Kit Lane; Mia Tran". Code that knows only the plain line reads that pay as not sent, so it can never hide a debt. When the last person is marked, the plain line is written too.

**Taken out:** `pay-super.ts`, `pay-super-load.ts`, `super-reminder.ts`, `SuperOnRun.tsx`, `/api/staff/payroll/super`, `/api/staff/payroll/[id]/super-sent`, their tests, and the second version of the date rule. None of them was ever live.

## The two date rules, compared
Same answer on every date: the ATO's examples and the ones counted by hand on a calendar. No change to the rule was needed.
- **ATO:** paid 10 July 2026, due 21 July. 14 August, 25 August. 4 September, 15 September. 10 December, 21 December. New person paid 9 July, 7 August.
- **By hand:** 1 July, 10 July. 30 October, 11 November (Melbourne Cup Day is skipped). 18 December, 31 December. 21 December, 4 January 2027. 23 December, 6 January. 28 December, 7 January. 18 January 2027, 28 January. New person paid 21 December, 21 January. 1 February 2028, 10 February, holidays not published.
- **A later pay inside a new person's 20 days** takes the later date in both. After it, the ordinary date.
- **One difference in who counts as new**, and the live one is kept: it takes a start date up to the pay day, the other took it up to the last day of the pay.

## What was read, 26 Dec 2026
| What | Where |
|---|---|
| The Act that made the change (No. 57 of 2025) | https://www.legislation.gov.au/C2025A00057/asmade/2025-11-06/text/original/epub/OEBPS/document_1/document_1.html |
| SGAA 1992 as at 1 July 2026: s 6(1) business day, usual period; s 10A qualifying earnings; s 17A 12% on the day they are paid; s 18C what counts and the longer periods; ss 18D, 19A, 19B what late costs | https://www.legislation.gov.au/C2004A04402/2026-07-01/2026-07-01/text/original/epub/OEBPS/document_1/document_1.html |
| Paying super on payday (worked dates) | https://www.ato.gov.au/api/public/content/0-551ae9a6-4f2e-4566-ad5d-02caebe9ee19 |
| New employee or new fund | https://www.ato.gov.au/businesses-and-organisations/super-for-employers/paying-super-on-payday/paying-super-for-a-new-employee-or-fund |
| Making the payment | https://www.ato.gov.au/businesses-and-organisations/super-for-employers/payday-super/paying-super-on-payday/making-super-payments |
| The ATO's ruling LCR 2026/2 (business day para 42, usual period para 40, longer periods paras 48 to 68) | https://www.ato.gov.au/law/view/document?DocID=COG%2FLCR20262%2FNAT%2FATO%2F00001 |
| Late or missed | https://www.ato.gov.au/businesses-and-organisations/super-for-employers/missed-or-late-payday-super-payments/what-happens-if-you-dont-pay-super-correctly |
| First-year approach | https://www.ato.gov.au/businesses-and-organisations/super-for-employers/missed-or-late-payday-super-payments/getting-it-right-compliance-in-the-first-year-of-payday-super |

In plain words:
- **What counts as paid:** the fund has received it, with what it needs to credit it to the person. Not the day you sent it, and not the day a clearing house got it. A payment the fund sends back does not move the date. The ATO's own free clearing house closed on 1 July 2026.
- **The date:** pay day is day 0. The 7th business day after it is the last day. A Saturday, a Sunday, and a public holiday for the whole of any one state, the ACT or the NT are not business days, wherever the shop is.
- **New starters:** the first payment to a new employee's fund has 20 business days. Later pays are not due before that one.
- **Late:** the unpaid super, plus interest by the day, plus an uplift of up to 60% that can come down, sometimes to nothing. Paying the fund quickly lowers it.
- **On what:** qualifying earnings, 12%. True overtime is left out where ordinary hours are identified.

## Checks
- Mutations: 23 (B1 to B18, S1 to S5), all red. The first pass was thrown away because one test was already failing under it. The test was fixed and all 23 were run again.
- Full suite 9,644 of 9,644, and 9,647 of 9,647 after merging main at 6976317c. Type check 0 errors; eslint clean. The first run caught one read of mine that could be cut short. The read was fixed, not the list.
- Not run: `npm run build`, a signed-in browser, and `scripts/phone-pass/super-flow.mjs`. The page was drawn from the real component with made-up data at 390 and 1000 wide, and looked at.

## Not done, and why
- Super is worked out on all of a person's pay, as before, so overtime can make it a little high.
- Under 18s, the yearly earnings cap, salary sacrifice, pay outside the usual pay days and a change of fund are not worked out.
- The live page reads the newest 120 approved pay runs. That is over two years of weekly pays.

## For an adviser (accountant or payroll specialist)
1. Super on overtime, penalty rates, leave loading and allowances: which parts of this shop's pay are qualifying earnings.
2. The 20 days for a new employee, and that the next pay takes the same later date.
3. Under 18s, contractors paid mainly for their labour, and people near the yearly cap.
4. What to do about any pay since 1 July 2026 whose super went late.
5. That counting from the day of approval is acceptable when nobody has marked the paid day.

No LLM call was added: +$0.0000/business/day.
