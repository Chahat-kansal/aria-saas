# RUN-MS-GOALS (2 Jan 2027, branch ms-goals)

Fifteen rows, no database change. One new kind of model call: reading a photo of a checklist, on the owner's press. Production build not run here: the coordinator runs it.

| Item | What a person can now do |
|---|---|
| S5-2 | A yes runs exactly what was on the screen. If it changed, nothing runs and it is asked again with old beside new. Covers Approvals, the phone, its offline answers, Ask cards, plans and connected apps. |
| M11P2 | A second card for the same price, order line or roster week says what the first one did and asks. Settling two order amounts takes that item off the other order. |
| V20 | `/dashboard/approvals/after`: every yes of the last 90 days, the till's figure for the 14 days before and after, or "cannot tell" and why. |
| V14, MB15 | A food cost goal. Every goal is checked on Monday against the usual week before it began. At most one change a week for the whole shop, as a card in Approvals. |
| MB4, G5 | Something the owner asks or does every week is offered once as a standing check. A no is kept for good, and the next offer waits a week. |
| M11P4 | Jobs started together read as one report: what is missing, two figures for one thing, and a day's takings against the till. |
| V13 | An agent wakes within five minutes of a bill, a review, low stock or a missed clock-in. |
| S8a | A correction can become the rule. Every memory says where it came from. |
| S2-2 | `/dashboard/aria/checklist`: paste or photograph a list, check it, give it to Aria or to staff. |
| S3-2 | House rules drafted from eight weeks of the till, on the What Aria remembers page. |
| C-D5 | The first cost question on Ask fits the kind of shop. |
| AR-4 | Left to wait, see below. |
| M154 | Listed below. |

## Found and fixed on the way
- Looking at the screens showed that a no was met at once with the next offer. Now it waits a week.
- The Agents pages on the till sent a yes and never read the answer, so a refused order looked approved. They now show it.
- An agent's card could be approved twice, which made the same order twice.
- Two looks for the same event could have started an agent twice. What was seen is now kept only if nobody else got there first.

## How it works, where it matters
- **No new table.** Prints of what was agreed to live in `outcome_data` on a plan's steps. The rest are small documents in `agent_settings`: `write_claims`, `goal_checks`, `standing_offers`, `rule_drafts`.
- **A food cost goal** is saved as the owner's own measure with a note beside it, because the table's list of measures has no food cost. It needs a real cost for 80% of what was sold. A cost that is exactly 40% of the price counts as no cost, so most shops will first read "cannot be measured" and what to add.
- **Older pages** send no print, so they are answered as before. They are also not asked about a second card.
- **The new five-minute job** (`/api/cron/wake`) reads one row set when no shop has such an agent. It looks at one event per shop each time, counts stock only after a sale or a stock change, and starts at most six an hour for a shop.

## Not done, and why
- **S5-2:** the print covers the words and what would be done, not how many products a category holds on the day. A yes by text or voice carries no print; a link already did.
- **M11P2:** a price changed on the product page is caught for the pricing agent only. Orders typed by hand on the Orders page are not claimed.
- **V20:** one item at a time. A yes about a whole category is measured on takings.
- **M11P4:** only jobs started together inside a goal. The check reads tables and "name: $figure" lines; a figure inside a sentence is not compared.
- **S3-2:** the drafts are not in the sign-up screens. The shop does not exist yet there, so it has no till data. Sign-up now says they will come.
- **AR-4 should wait.** The route was closed on purpose: it had no callers and trusted the shop id it was sent. There is nothing to listen with either. Instagram and Facebook give an app only the comments and tags on the shop's own account, which the inbox already takes, and Google reviews are already read. Listening to the open web needs a paid service and a yes to its cost, so a screen now would be an empty one.

## M154: older team rules that are only in the live database
These team tables have no `create table` in `supabase/migrations`, and no switch-on of row rules for them was found there: `payroll_runs`, `payroll_line_items`, `pos_staff`, `pos_staffing_rules`, `shift_swaps`, `staff_announcements`, `staff_areas`, `staff_invites`, `staff_leave_balances`, `staff_member_skills`, `staff_pay_rates`, `staff_shifts`, `staff_skills`.
`staff_availability` and `staff_messages` have some rules in migrations but not the table or its first rules. `shift_swaps` and `staff_announcements` are named in no migration at all.
For the coordinator to read, so the repo can describe them:
```sql
select c.relname, c.relrowsecurity as rules_on, c.relforcerowsecurity as forced, p.polname, p.polcmd, pg_get_expr(p.polqual, p.polrelid) as using_rule, pg_get_expr(p.polwithcheck, p.polrelid) as with_check, p.polroles::regrole[] as roles
from pg_class c left join pg_policy p on p.polrelid = c.oid
where c.relnamespace = 'public'::regnamespace and c.relname = any (array['payroll_runs','payroll_line_items','pos_staff','pos_staffing_rules','shift_swaps','staff_announcements','staff_areas','staff_availability','staff_invites','staff_leave_balances','staff_member_skills','staff_messages','staff_pay_rates','staff_shifts','staff_skills'])
order by 1, 4;
select table_name, grantee, string_agg(privilege_type, ', ') from information_schema.role_table_grants where table_schema = 'public' and table_name in ('payroll_runs','payroll_line_items','staff_pay_rates','pos_staff') and grantee in ('anon', 'authenticated') group by 1, 2;
```

## A person should check
- Press Approve on a real card on the phone, and on a real order on the Orders page.
- Hire an agent that starts on a new review and see it wake.
- Photograph a real handwritten list. No photo was read here: no key is used in tests.
