# RUN M15 — PAYDAY-SUPER (26 Dec 2026)

**In one screen.** Since 1 July 2026 super has to be in each person's fund 7 business days after every pay. Aria already gave one date on a pay run, but it ignored public holidays, started from the day of approval, had no "sent" mark, no warning after the date, and still showed quarterly dates on the BAS page. Now each pay run says how much, for whom, whose fund, by which day, and whether somebody has marked it as sent. The payroll page says how much cash to keep aside. "Needs you" and the nightly check warn before the date and after it.

- **Aria pays nobody and lodges nothing.** "Sent" is the owner's own note. It is not proof that a fund has the money.
- **After this goes live, old approved runs show as past their date** until somebody marks them as sent. Aria has no record either way. Runs more than 30 days late get no new message.
- **For an adviser:** the list at the bottom.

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

## What was built
| Part | Where |
|---|---|
| The date rule, extended in place: holidays in any state, 20 days, "not published yet" | `src/lib/staff/pay-extras.ts` `superDueDate` |
| One run's super by person, the sent mark, the aside sums | `src/lib/staff/pay-super.ts` (pure), `pay-super-load.ts` (reads and the one write) |
| Routes | `GET /api/staff/payroll/super`, `POST /api/staff/payroll/[id]/super-sent` (whoever may run pay). `/payslips` only gains fields. The super file gains one last column, "Marked as sent on" |
| Screens | `src/components/staff/SuperOnRun.tsx` on the payroll page and the pay run page |
| Warnings | `attention.ts` and `NeedsYou.tsx` (one row late, one row nearly due), `super-reminder.ts` in the nightly `bas-monitor` (once before, once after, per run) |
| Quarterly rows | From the July 2026 quarter on, `bas-agent.ts` stores no quarterly date, the cron does not warn from one, and the BAS page says "After each pay". Older quarters are unchanged |
| Database | Nothing changed. The mark is a line in the run's notes, as "Marked as paid" was. Draft for a column: `docs/aria/ddl-pack/30_super_sent.sql`, not applied |

Two existing dates in `team3-pay.test.ts` changed (30 Dec to 4 Jan, 29 Dec to 31 Dec), with the reason written there: the old rule did not skip holidays.

## Sums done by hand
- The ATO's examples: pay 10 July 2026, due 21 July. 14 August, due 25 August. 10 December, due 21 December. New employee paid 9 July, due 7 August. All four match.
- Pay 21 Dec 2026: 22, 23, 24, 29, 30, 31 December, 4 January. Due 4 January 2027.
- Pay 30 Oct 2026: 3 November is Melbourne Cup Day, so 2, 4, 5, 6, 9, 10, 11 November. Due 11 November.
- New starter, pay 21 Dec 2026: 20 business days end on 21 January 2027.
- Aside: Kit $100.01 at 12% is $12.0012, kept as $12.01. Mia $50.00 at 13% is $6.50.

## Checks
- Mutations: 26 (P1 to P21, S1 to S5 in the test files' order). 25 went red the first time. P15 (a draft can be marked) stayed green, because the write itself also refuses a draft. The test now asks for the guard's own words, and it goes red.
- Gates: tsc 0, eslint clean. Full suite with both sprints in: 9,560 of 9,562. The two were a rule against reads that can be cut short (the reminder) and a list of pages (the new page). Both fixed, and those groups run again: 526 of 526. `npm run build` was not run here.
- Sweep: every place that worked out or showed a super date: `superDueDate` (3 callers), `payment_due_date` (agent, cron, BAS page). `api/agents/bas/super` only passes it on.

## Not done, and why
- Super is worked out on all of a person's pay, as before. Whether some of it is overtime that carries no super is not separated: the ATO needs ordinary hours identified. This can only make Aria's figure too high.
- Under 18s working 30 hours a week or less, the yearly earnings cap ($270,830 in 2026-27), salary sacrifice, extra payments outside the usual pay days, and a person changing fund: not worked out. The screen says Aria does not work out unusual pay days.
- Aria sees a new starter only when their start date is inside the days the run pays. Anyone else gets the earlier, ordinary date.
- Dates after 2027 may be too early where states have not published holidays, never too late. The screen says so.
- Not looked at in a signed-in browser. The screens were drawn with the real components and made-up data at 390 and 820 wide, and looked at.

## For an adviser (accountant or payroll specialist)
1. Super on overtime, penalty rates, leave loading and allowances: which parts of this shop's pay are qualifying earnings.
2. The 20 days for a new employee, and that the next pay takes the same later date.
3. Under 18s, contractors paid mainly for their labour, and people near the yearly cap.
4. What to do about any pay since 1 July 2026 whose super went late.
5. That counting from the day of approval is acceptable when nobody has marked the paid day.

No LLM call was added: +$0.0000/business/day.
