# RUN-M21-B6 — ZOD-BOUNDARY batch 6 (finish) — run of 21 Dec 2026

(Summary at the top is rewritten at the end of the run.)

## Method (unchanged from B1–B5)

- Each route's schema is written from the handler's own reads and from every in-repo caller's body.
  `z.object({...}).passthrough()`, every field `.nullish()`, wide primitives (`zId`, `zNumeric`, `zFlag`),
  line lists only checked to be lists. The handler keeps its existing type annotation (`bodyParse.data as T`)
  and every one of its own 400 messages — only the boundary is new.
- Optional bodies (`.json().catch(() => ({}))` and `try { body = await req.json() } catch {}`) go through
  `validateOptionalBody` so an empty POST still means `{}`. A route that answered its own message for a
  non-JSON body keeps that message (`parseBody`).
- Installed-app callers (customer app = community + `/[slug]` CX pages, inventory staff app with its
  offline replay queue, owner phone app): permissive only. A stale bundle's body is accepted if any
  previous version of the in-repo caller could have sent it.
- Proof per phase: an ad-hoc script evaluates each schema **exactly as written in the route file** and
  parses the bodies the in-repo callers send (must pass, values unchanged, key order ignored) and a
  wrong-typed body (must fail). Not committed — it is a check, not a test.

## Gates note (honest)

The whole-repo `tsc --noEmit` was killed by the kernel twice (exit 137) and ran out of heap once at 5 GB
(exit 134): the sandbox has 8 GB shared with other agents' tsc/vitest runs. Each phase was type-checked
with a **subset tsc** — a temporary tsconfig extending the real one, `files` = every changed route,
which type-checks those files and everything they import. Whole-repo tsc is re-attempted at the end
(see the summary for the result).

## PHASE 1 — community (27 routes)

- routes: block, chats, dm, engagement, follows (POST+PATCH), live, live/[id]/chat, live/viewers,
  owner/{ai-draft, b2b-follows, block, chats, cross-post, highlights, listings (POST+PATCH),
  marketer/drafts, marketer/post-all, marketer/rules, posts (POST+PATCH), profile},
  posts, posts/[id]/aria-reply, push/subscribe, push/unsubscribe, report, session (POST+PATCH), story-view.
- consumer test (RULE 20): most are called by the installed customer app (`/community`), some by the
  owner dashboard. Schemas are permissive (every field nullish, ids string-or-number, flags any form,
  free text string-or-number where the handler does `String(x)` / `.toString()`); unknown keys kept.
  Status changes only for bodies no caller sends (not JSON on a required-body route → 400 instead of 500;
  a wrong-typed field → 400).
- proof: 27 schemas, 44 caller bodies accepted unchanged, 29 wrong-typed bodies refused, 0 failures.
- sweep: 27 community routes were on the list; 27 moved, 0 left.
- mutation: a raw `req.json()` added back to `community/block` → wall red (1 test); restored → 7 green.
- gates: subset tsc 0 · vitest 5344/5344 (599 files, other phases stashed) · eslint 0 · canon rail pass.
- list: 248 → 221.
- discovered: `community/live/viewers` POST has no auth — anyone can set `viewer_count`/`peak_viewers`
  on any active stream by id. Not touched (authorisation = PARK); for a repair sprint.
- no LLM call added or changed: $0.00/business/day.
- commit: `2e99aee`.

## PHASE 2 — inventory (15 routes)

- routes: inventory/app/[slug]/{adjust, buying, count, expiring, fresh, loss, receive, review, scan,
  stocktake, tasks, ticket-batch, transfer, waste}, inventory/reports.
- skipped: `inventory/app/[slug]/login` — a staff PIN sign-in (PIN/auth paths stay on the list, as B5).
- consumer test (RULE 20): the staff app is an installed PWA and its offline queue (`enqueueSafe`)
  replays queued payloads after a deploy. Every field nullish and wide (ids string-or-number, numbers
  number-or-string, flags any form), line lists (`lines`, `items`, `recipients`) only checked to be
  lists, unknown keys kept — any payload a past or present build of the staff app could have queued
  still passes. Stock still moves only through the same rails; nothing about what is written changed.
- proof: 15 schemas, 23 caller bodies (including the queued count/waste/adjust/receive/loss/temp
  payloads with their nulls) accepted unchanged, 15 wrong-typed bodies refused, 0 failures.
- sweep: 16 inventory routes were on the list; 15 moved, 1 left (login).
- mutation: a raw `req.json()` handler added to `inventory/app/[slug]/tasks` → wall red (1 test);
  restored → 7 green.
- gates: subset tsc 0 · vitest 5344/5344 (P3 stashed; one earlier run showed 1 failure under load that
  did not reproduce on two re-runs — not in a file this phase touches) · eslint 0 · canon rail pass.
- list: 221 → 206.
