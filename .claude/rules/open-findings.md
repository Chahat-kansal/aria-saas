---
paths:
  - "src/app/api/aria/action-feedback/**"
  - "src/app/api/cron/send-scheduled-campaigns/**"
  - "src/lib/aria/hypothesis/**"
  - "src/lib/decisions/**"
---

# Open findings

Moved word for word from `CLAUDE.md` on 2026-12-29 to cut what every session loads. **Still binding.** Rule numbers are unchanged.

## OPEN FINDINGS — recorded, deliberately not fixed

### TS-DEFECT-1 — three writers use a status the CHECK rejects (found TS-1 preflight, 1 Sep 2026)

`aria_autopilot_actions_status_check` allows exactly:
`pending | approved | rejected | executed | dismissed | expired | superseded`.

**`completed` is not in it.** Three writers set it, and their writes have been failing silently:

| file | operation |
|---|---|
| `src/app/api/aria/action-feedback/route.ts` | `.update({ status: 'completed' })` |
| `src/app/api/cron/send-scheduled-campaigns/route.ts` | `.insert({ status: 'completed' })` |
| `src/lib/aria/hypothesis/outcome-learning.ts` | `.insert` / `.update` |

**Confirmed against production, not inferred:** `select status, count(*) from
aria_autopilot_actions group by 1` returns **zero** rows with `completed`. Supabase `.update()`
returns `{ error }` rather than throwing, so every one of these has been discarded by a caller that
did not check it — the silent-failure shape RULE 7 exists for.

**NOT FIXED, deliberately.** It is a behaviour change on three unrelated paths (feedback,
campaigns, hypothesis learning) and each needs its own decision about what the correct terminal
status is — `executed`? `approved`? something else? That is a review, not a sweep. The stale
comment in `createDecision.ts` naming `'completed'` as valid **was** corrected, because that
comment is what would send the next person down the wrong path.
