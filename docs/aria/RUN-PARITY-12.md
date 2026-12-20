# RUN — PARITY-12 · Proactive co-owner + always-on helper

Branch `parity-12-proactive` (worktree `/home/claude/wt/proactive`), from `main` @ `de7611f`. **Not pushed** (common brief: never push; Vercel builds on merge).

## One-screen summary

**Phases done: 5 of 5. Parked: none.** Commits: P1–P5 below (one per phase).

What the owner now has:
- **Rules & alerts** (`/owner/<slug>/autopilot`, linked from Jobs): rules in plain English ("Always ask me before reorders over $300", "Never send campaigns on Sundays", "Auto-prepare (never send) the weekly supplier order"), read back before saving; **advance approvals** ("Approve Bidfood POs under $200 this week") behind a step-up, capped, expiring, revocable.
- **Schedules from chat**: "Every Monday 7am send me takings vs last week" in Ask creates a standing job at **7am in the venue's own timezone**. "Every Monday draft the supplier order" runs the real reorder agent and leaves **drafts, never sent**.
- **Morning brief + nudges + weekly recap** on the channels the owner opts into (push / email / SMS / WhatsApp), quiet hours on the venue clock.
- **Text Aria**: from a linked, code-verified mobile (SMS via ClickSend, WhatsApp provider-agnostic) or the sign-in email (Resend inbound, SPF/DKIM/DMARC checked). "YES 4821" approves a non-money decision once. Strangers get nothing.
- **Live job strip** above the Ask composer: what Aria is doing now, **Stop** or **Change** it from the phone. Weekly recap with **Listen** when a TTS key exists.

The three things the founder most needs to know:
1. **Nothing new is sent to any owner until they open Rules & alerts and save.** Owners who never do keep exactly today's behaviour (the h06 push sweep).
2. **Two real bugs fixed on the way:** `process-user-task` selected `businesses.owner_email`, a column that does not exist — every background job's read failed, so the "your analysis is ready" email never sent and push links were `/owner//jobs`. And a **Stopped** job was silently overwritten to "done" when its run finished. Both fixed. Also: standing jobs could only ever notify once in their life (dedupe on the job id) — now once per run.
3. **To switch things on** (env names only): `CLICKSEND_USERNAME`, `CLICKSEND_API_KEY`, `CLICKSEND_INBOUND_SECRET` (ClickSend inbound URL `/api/webhooks/clicksend-inbound?secret=…`, already used for STOP); `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `ARIA_INBOUND_EMAIL_ADDRESS` (Resend receiving webhook → `/api/webhooks/owner-email`); `WHATSAPP_PROVIDER`, `WHATSAPP_INBOUND_SECRET`, `CLICKSEND_WHATSAPP_FROM` (provider posts to `/api/webhooks/owner-whatsapp`); `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`; TTS: any of `DEEPGRAM_*` / `AZURE_SPEECH_*` / `ELEVENLABS_*` (existing voice layer).

## Preflight (live, 21 Dec 2026)
- ddl-pack 10 is **applied**: `aria_standing_rules` (18 cols), `aria_rule_firings`, `aria_approval_grants` (16), `aria_approval_grant_uses` — 0 rows each. CHECKs proven live by a rolled-back DO block: active rule without owner → **23514**; money grant without step-up → **23514**; an `agent_settings` 'owner_channels' row → accepted.
- Reused, not rebuilt: `aria_user_tasks` (+ `schedule`, `spec`, `steps`), `/api/owner/jobs` (+ cancel), `standing-jobs-scan`, `process-user-task`, `notifyOwner` + `owner_notifications` ledger, `decision-notify-sweep`, `aria_daily_briefings` (batch brief), `house-rules.ts`, `sendSMS` (ClickSend), `sendEmail` (Resend), `sendWhatsApp`, step-up token, voice `selectTts` + `/api/voice/tts`, `getRevenueForRange`, `runAgent('reorder')`, `runTurn` + `STRATEGIES`.
- vercel.json: 23 crons, unchanged. Hourly dispatchers h01–h23 exist **except h00 and h14 UTC** (11am / 1am AEDT) — a job set for 11am Melbourne fires on the noon tick.
- `aria_autopilot_actions.kind` is NULL on most rows (kind lives in `action_type` / `agent_type`); the gate reads all three.

## PHASE 1 — standing rules + scoped approvals (K5, K6, K11)
- files: `src/lib/aria/proactive/policy.ts` (+test), `rules-store.ts` (+test), `test-db.ts` (test fake), `executor-rule.test.ts`; `src/app/api/owner/rules/route.ts`; `src/components/owner-app/proactive/RulesPanel.tsx`; `src/app/owner/[slug]/autopilot/page.tsx`; `src/lib/aria/ask/action-executor.ts` (+1 check); jobs page link.
- Semantics: deny → hold → grant → owner; missing policy permits nothing; an ALLOW rule only lets Aria *prepare*; only owner-confirmed rules act; grants need a step-up (all of them, not only money), ≤90 days, per-action cap, optional total cap / max uses, append-only use (UNIQUE per action). The sweep sets a blocked decision to `dismissed` (soft), records `held_for_approval`, and grant-approves by flipping to `approved` with `resolved_by` = granting owner — exactly what the owner's tap writes. Nothing executes beyond existing executors. A deny rule also refuses Ask actions at the `executeAction` chokepoint.
- sweep: `executeAction` callers — 1 chokepoint, all callers covered. `ASK_ACTION_DOMAIN` maps only semantically-matching action types (adjust_stock deliberately unmapped).
- mutation: disabled the deny check in action-executor → `executor-rule.test.ts` 1 red. Restored.

## PHASE 2 — /schedule + background jobs (K2, K3 partial, K4)
- files: `schedule.ts` (+test), `run-key.ts`, `standing-jobs-scan/route.ts` + `prepared-draft.ts`, 21 dispatchers (+scan), `process-user-task/route.ts`, `pipeline/run-turn.ts` (+1 candidate), `strategies/background-task.ts` (+schedule branch), `owner-app/jobs.ts` (formatSchedule reads new shapes).
- New schedule shapes beside the old (`mon_07:00`, `quarterly` unchanged): `daily_HH:MM`, `weekdays_HH:MM`, `monthly_DD_HH:MM`. Due check is hour-aware and venue-local, once per venue day; the scan now runs hourly (idempotent).
- Ask: `decide()` offers the existing `background_task` lane for a schedule request (no new lane name). Questions ("How much did I make every Monday?") and unsupported cadences ("fortnightly") are refused.
- Prepared drafts: supplier orders run `runAgent('reorder', …, supabaseAdmin)` **inside the cron dir** (WALL 8); others use the deliverable runner.
- Fixed: `owner_email` → `email`; standing-job notifications keyed per run.
- sweep: `owner_email` — 1 other hit, `src/app/admin/businesses/page.tsx:82` (out of domain, listed).
- mutation: removed the schedule candidate in `decide()` → eval `proactive.route.schedule` failed (pass 1/2). Restored.
- ⚠ The scan awaits `process-user-task` per due job inside each dispatcher (as h06 always did). Standing jobs are few; if many become due in one hour alongside a heavy dispatcher, the 300s budget is the limit.

## PHASE 3 — morning brief batch + nudges (K1 delivery, N-channels)
- files: `channels.ts` (+test), `recap.ts`, `src/app/api/cron/proactive-tick/route.ts`, `src/app/api/owner/channels/route.ts`, `ChannelsPanel.tsx`, 22 dispatchers (+tick).
- Prefs live in `agent_settings` row `agent_type='owner_channels'`, `enabled=false` (so autonomy and agent crons ignore it). Optional dedicated table drafted: `docs/aria/ddl-pack/13_parity12_owner_channels.sql` (not needed to run).
- Brief: **read** from `aria_daily_briefings` for the venue date (existing batch pipeline); no row → no brief. No new model call ($0).
- Nudges: decisions waiting ≤25h, not yet in the ledger, observations excluded, ONE grouped message per business; one-time reply code only for a single non-money, non-step-up decision.
- Quiet hours on the venue clock; held messages are not claimed → next tick sends them. Push keeps notifyOwner's own 9pm–7am hold.
- mutation: removed the quiet-hours check in `deliverToOwner` → channels test 1 red. Restored.

## PHASE 4 — message Aria by SMS / email / WhatsApp
- files: `identity.ts`, `inbound.ts` (+test), `ask-text.ts`, `webhook-verify.ts` (+test), `webhooks/clicksend-inbound` (owner branch, waitUntil, same response for every sender), `webhooks/owner-email` (Svix-verified, body + auth verdict fetched from Resend), `webhooks/owner-whatsapp` (shared secret, zod body); eval: `tasks-proactive.ts`, `eval-compute.ts`, one line each in `tasks.ts` / `ask.eval.ts`; floor 323 → **339**.
- Ask runs through the real `runTurn` with the owner's rate limit and spend gates, `talkStyle: 'short'`; a bare "yes" never confirms; Ask proposals by text answer "open Aria to approve".
- Docs read 21 Dec 2026: Resend `email.received` carries metadata only; body via `GET /emails/receiving/{id}`; `authentication` {spf,dkim,dmarc}; Svix manual verification.
- mutation: dropped `verified_at` from the sender match → inbound test 1 red. Restored.

## PHASE 5 — live job strip + weekly audio recap (K9, N7, G3 partial)
- files: `steer.ts`, `steer-recap.test.ts`, `src/components/ask-aria-ax/JobStrip.tsx` (+2 lines in AskAriaTransition), `owner/jobs/[id]/route.ts` (+`steer`), `owner/recap/route.ts`, `RecapPanel.tsx`; `process-user-task` cancel guard (committed with P2's file — same file).
- Steer: queued → amended; standing → future runs; running → **restarted** with the change (the runner has no mid-flight input; said plainly).
- Recap: code-first from `getRevenueForRange`; no prior week → no % invented; unreadable count → said in words. Audio via existing `/api/voice/tts` only when a TTS key exists.
- mutation: running→amend in `steerPlan` → test 1 red. Restored.

## Gates (final tree)
`tsc --noEmit` = 0 (sanity: an injected type error → exit 2) · `vitest run` 577 files / 5,118 tests green · eslint on changed files 0 · `eval:ask` 339/359 (floor 339; all 16 new pass) · canon-rail-guard --base=main pass. `npm run build` not run (brief). Per-phase tsc was run on the full tree, not on each intermediate commit (memory shared with other agents; tsc was OOM-killed repeatedly).

## NOT done, and why
- **No browser verification** (no cloud browser per brief). Rendered output of the Rules & alerts page, the job strip and the recap is unverified — check `/owner/sip-ff5055/autopilot` at 375px and the strip in Ask while a job runs.
- **No live send/receive tested** (no real messages to real people). Inbound webhooks are proven by unit tests and signature tests only.
- K1 "generated before opening, every figure receipted" (BRAIN-6) and K3 routing rosters/review replies to their own generators (BRAIN-9) — only supplier orders route to a real generator here.
- G3 parallel sub-jobs (Inngest / Vercel Workflows) — not built; founder decision on provider still open.
- Approving Ask *pending actions* by text — deliberately not built (text gives no step-up; the app does).
- `src/app/admin/businesses/page.tsx:82` still reads `owner_email` — out of domain.
