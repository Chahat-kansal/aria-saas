---
paths:
  - "vercel.json"
  - "next.config.mjs"
  - "src/app/api/cron/**"
---

# Vercel rules

Moved word for word from `CLAUDE.md` on 2026-12-29 to cut what every session loads. **Still binding.** Rule numbers are unchanged.

## 🔒 RULE 4 — VERCEL CONSTRAINTS  *(revised 2026-08-17)*

**CURRENT — Vercel is on the PAID plan** (confirmed by Chahat 2026-07-29, reconfirmed 2026-08-04):
- **100 crons per project**
- **Per-minute cron cadence allowed**
- **300s function timeout**

**SUPERSEDED — do not reinstate from an old paste:**
> - ~~vercel.json: keep at 22 function configs max~~
> - ~~Crons: DAILY MAXIMUM (e.g. "0 9 * * *"). Sub-daily schedules silently break Vercel Pro deploys.~~
>   - ~~(Known issue to fix: parcel-insights is currently "0 \*/6 \* \* \*" — must go daily)~~
>     **RESOLVED** — verified 2026-08-17: no `parcel` cron exists in vercel.json at all, and 0 of
>     the 22 crons are sub-daily. The issue is closed twice over: the cron is gone, and per-minute
>     cadence is now allowed anyway.
> - ~~Cron count: verify against plan limit before adding new crons~~
>
> Retired 2026-08-17. This was a **free/hobby-plan** constraint. It is kept visible, struck
> through, because it survived in pastes for weeks after the plan changed and was still being
> reported against on 2026-08-17 (functions 9/22, crons 22). If a sprint document still carries
> it, **ignore it and say so in your report.**

Current state for reference: 9 function configs, 22 crons, 0 sub-daily.
