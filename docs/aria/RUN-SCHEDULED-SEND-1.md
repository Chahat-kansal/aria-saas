# RUN — SCHEDULED-SEND-1 (1 Jan 2027)

Founder's yes, 1 Jan 2027. A campaign given a time was never sent: nothing read `campaigns.scheduled_at`. No schema change, no LLM call (+$0.0000/business/day).

- The owner sees the number of people and approves it now (`later: true` with `confirm_count`). Those people are written down. `recipients_count` with a time = approved; a time alone is not a yes.
- `/api/cron/campaigns-due`, every 5 minutes, texts the people written down and nobody added since. Consent and opt-outs are read again at the time.
- More than a day late: not sent by itself. The list says its time passed and offers "Send now". "Stop it" takes the yes back until it starts.
- Out of credit or a refused login: it stops, `campaigns.error` is set, and the job leaves it until the owner carries on.
- `src/lib/marketing/campaign-send.ts` is now the one sender for the button and the job.
- `vercel.json`: the four senders have 300 seconds named, because the general 60-second line also matches them.
- Fixed from REACH-1: "Send" showed on win-back series that run by themselves.
