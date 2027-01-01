# RUN — SCHEDULED-SEND-1 (1 Jan 2027)

Founder's yes, 1 Jan 2027. A campaign given a time was never sent: nothing read `campaigns.scheduled_at`. No schema change, no LLM call (+$0.0000/business/day).

- The owner sees the number of people and approves it now (`later: true` with `confirm_count`). Those people are written down. `recipients_count` with a time = approved; a time alone is not a yes.
- `/api/cron/campaigns-due`, every 5 minutes, texts the people written down and nobody added since. Consent and opt-outs are read again at the time.
- More than a day late: not sent by itself. The list says its time passed and offers "Send now". "Stop it" takes the yes back until it starts.
- Out of credit or a refused login: it stops, `campaigns.error` is set, and the job leaves it until the owner carries on.
- `src/lib/marketing/campaign-send.ts` is now the one sender for the button and the job.
- `vercel.json`: the four senders have 300 seconds named, because the general 60-second line also matches them.
- Fixed from REACH-1: "Send" showed on win-back series that run by themselves.

## End-to-end sweep, same day (built like Vercel, `BUILT=1 bash scripts/phone-pass/start.sh`)
Found and fixed:
- BREAK-KEEP-1: a break a manager typed on a running shift was wiped by the next break tap or the clock-out, so the person was paid for it.
- A moved shift said so on Home and once opened, but not in the Shifts list. It does now.
- The customer's item page (the live cup and food drawings) threw its first draw away on a phone set to reduce motion, and drew everything again. Rule in `src/lib/motion-safe.test.ts`.
Old steps brought up to date in `till-flow`, `team2-flow`, `team3-flow`, bar 24 (Christmas was paid as a public holiday, rightly). `team-flow`, `rq-flow --part flows`, `team2-flow --part dayline`, `team5-flow` (two roster steps) and `team5c-flow` test the roster as it was before TEAM-7: `team-bars` and `portal-bars` replace them.

Results on the built app: till 29 of 29 steps, tabs 17, tables 9, tips, super, try-outs, item starts, tool settings (18), chat, clock, inbox, wallet and rules all pass. New starter and hiring, start to finish, pass. `team-bars` 30 of 30 judged conditions except the one that needs Fair Work calculator figures, which nobody has stored. `portal-bars` 20 of 20. 106 customer, staff and shop-screen pages opened.
