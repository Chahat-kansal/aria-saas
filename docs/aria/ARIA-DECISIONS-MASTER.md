# ARIA + CANOPY — MASTER RECORD OF DECISIONS

**Compiled 18 December 2026, 04:00 Melbourne.** Everything the founder has decided from the start of Aria to this hour, in one place, with what still stands and what replaced what.

## How to read this
- **A decision is something the founder said.** Things Claude proposed that he never answered are listed separately in each section as "proposed, unanswered". They are not decisions.
- **Where a later decision replaced an earlier one, both are shown** and the one that stands today is named. Each section ends with its "Superseded chains".
- **This is a record, not a specification.** The sprint plan is `ARIA-MEGA-SPRINT-INDEX.md`; every sprint still gets its own preflight against the live code and database.
- **Launch timing is the founder's decision alone.** Nothing here is ordered around a date.

## Where it came from, and what it does not cover
- Sections 1 to 3 were compiled from the saved notes of his stated decisions (46 note files) and the repo rules file. Section 4 is a script count of the sprint index. Section 5 is the conversation of 17 and 18 December.
- Every past conversation (182 chats, 10 April to 17 December 2026) was re-checked against the index on 17 December; the result is the RECONCILIATION block in the index. Three chats were unreadable, five were empty, and one long working chat (2 September to 25 October) plus 16 long sessions were only partly recovered. Anything decided only inside those and never repeated may be missing.
- Nothing in sections 1 to 3 was re-checked against the live code or database today. Figures there are as recorded at the time.

## The count
- **445 mega sprints have a row in the index.** 49 done · 17 waiting on a founder action · 379 not started (315 marked open, 64 in newer blocks that carry a "when" note instead of a mark).
- **58 more pieces of work have no row yet** (from the reconciliation and the competitor re-cut): 20 founder-decided, 30 proposed or provisional, 8 unmarked. Four of the 58 are already shipped.
- An earlier count of 409 given in chat was wrong: the first script missed 36 rows.

## The product in six lines (as decided)
1. **Aria** is the AI co-owner for Australian cafés, restaurants and retail/liquor: one brain across till, stock, loyalty, bookings, staff and money. She does all internal, reversible work without asking and reports once; only money and anything that leaves the owner's control stop her.
2. **Canopy** is the per-business installable environment: the owner's whole computer that does not feel like one, built from a few general parts composed at runtime, with the shift as its operating object.
3. **The moat** is earned trust, proven dollars (Money Found), being the front door for outside AI agents, and the independents' network, on top of payments, lending, shared data and compliance.
4. **The Aria Bot** builds real, installable apps on request inside each sealed Canopy. Aria never changes Aria.
5. **Main Aria** watches every install's technical health, never its numbers, and does nothing without the founder's approval.
6. **No third-party agent is a foundation.** Nothing is removed, only added. No invented numbers.

## Contradictions that need the founder's call (collected across sections)
1. **One manager face (28 Jul) versus a visible crew of agents (liked 18 Dec).** The one-face ruling stands until he says otherwise.
2. **What stays gated.** On 28 Jul rosters/hours and customer contact were gated; the 17 Sep rule names only money and "anything leaving the owner's control". Unclear whether those two are still gated.
3. **"Used inside Aria only" versus "download … adds to my home screen" (both 18 Dec).** Which home screen is not settled.
4. **The index still lists a general-purpose app builder under "explicitly not built"**, while the 18 Dec decision makes it the product. The index needs that line retired.
5. **Competitor price comparison versus the 16 Jul scraping cut** and the rule that prices never flow sideways to competitors.
6. **Plan A versus Plan B (inventory first or money first) was never picked on record**, and the payments-and-lending moat is a research conclusion he has referred to but never explicitly accepted.
7. **Status marks disagree with themselves** in places (work recorded as shipped but marked not started: M61, M117, M196, M201; row M19 means two different sprints). The index needs a status pass.
8. **Tap to Pay "not QR" in the index versus scan-and-pay ranked second in the payments notes.**
9. **The repo rules still list "starting the next mega-sprint" as never done unattended**, against his 17 Dec instruction to run them back to back. The rules file needs his wording.
10. **The repo rules file says "108 mega-sprints" in one place and "all 130" in another;** the index holds 445 rows. The rules file needs the number removed or corrected.

---

## 1. Foundations, rules, engine, quality, security, operations

### What Aria is

- **undated** · Aria OS is the umbrella AI business co-owner product (not just Aria POS): a self-serve AI co-owner for single and small Australian operators · **Status:** stands · **Where:** aria-os memory; CLAUDE.md
- **2026-05** · Stack is Next.js on Vercel, Supabase Postgres with RLS, Anthropic and Stripe; SMS is ClickSend, email is Resend, and any Twilio import is a bug to remove · **Status:** stands · **Where:** aria-os locked rules; CLAUDE.md
- **undated** · Plans are Starter $297, Growth $597 and Pro $997 a month with a 14-day trial · **Status:** stands · **Where:** aria-os memory
- **undated** · Ten core capabilities define the product: daily briefings, winback SMS, review requests, profit leak analysis, booking reply drafts, quote generator (Pro), compliance monitoring, competitor tracking, churn prediction, Ask Aria · **Status:** stands · **Where:** aria-os memory
- **undated** · Industry order was retail first with warehouse as the long-term primary target · **Status:** superseded by the 2026-08-17 scope line · **Where:** aria-os memory
- **2026-08-17** · Scope is cafés, restaurants and retail/liquor: "Warehouse is parked; do not build for it, do not count it as scope" · **Status:** stands · **Where:** CLAUDE.md (SETUP-0)
- **undated** · Full-SaaS-depth: every feature matches about 80% of the category leader plus AI differentiation, with no scaffolds or "coming soon" stubs · **Status:** stands · **Where:** CLAUDE.md RULE 9
- **undated** · Gated propose-and-approve is core positioning; the two named differentiators are the cross-domain brain and the voice co-owner · **Status:** stands (voice noted as never actually built) · **Where:** aria-os memory
- **undated** · North star: "i want aria ai to be the most intelligent ai that will make canopy the most intelligent os" · **Status:** stands · **Where:** aria-os memory
- **2026-07-20** · Positioning: "I wanna be Apple and want Aria and Canopy to be the iPhone" — Aria is the intelligence layer, Canopy the device · **Status:** stands · **Where:** aria-os memory
- **2026-07-29** · Manager-agent frame: Aria does all the labour, the owner keeps authority over anything that leaves a mark ("the CEO reviews and the client approves"); the manager agent directs the other agents and does no domain work itself · **Status:** stands · **Where:** MANAGER-AGENT-1 (shipped)
- **2026-07-24** · Go global after Australian success; finish TZ-2-LIB-FIX and build tax rules as config so expansion is config packs, not a rewrite · **Status:** stands · **Where:** aria-os memory
- **2026-07-16** · Standing quality bar "excellent not basic": real loading, empty and error states, real motion, design-system consistency, tested on real content density, written into every sprint's VERIFY · **Status:** stands · **Where:** aria-os memory
- **2026-07-16** · Rejected a general-purpose "build any app/software" generator; only a bounded builder for the business's own public pages was validated · **Status:** stands in these sources · **Where:** aria-os memory
- **2026-08-23** · Everything discussed gets built, "nothing is ever cut"; deferred means later in the order, never removed · **Status:** stands · **Where:** master-order memory
- **2026-05** · All builds are pre-launch, and the only gates he named were Security ×4, billing/plan enforcement and onboarding · **Status:** stands (Security ×4 recorded clear 2026-07-27) · **Where:** aria-os locked rules
- **undated** · Launch timing is his decision alone; it is not raised or planned around until he says so · **Status:** stands · **Where:** saved preference
- **2026-12-13** · He raised launch himself: "make a plan to finish it and launch", with every check run and Claude Duet accounted for · **Status:** stands · **Where:** master-order memory

### Standing build rules

- **undated** · Prime directive: "Aria only ever gets better. Build up, never tear down." Never remove, stub, simplify or weaken a working feature, even to fix a build · **Status:** stands · **Where:** CLAUDE.md RULE 0
- **2026-08-17** · CLAUDE.md is binding: "If a paste contradicts this file, this file wins — stop and say so" · **Status:** stands · **Where:** CLAUDE.md (SETUP-0 merge)
- **undated** · Read the full file, the table schema and the dependency chain before editing anything · **Status:** stands · **Where:** RULE 2
- **2026-05** · Type-check and build must pass before every commit; unit tests green was added later · **Status:** stands · **Where:** RULE 3; commit protocol
- **undated** · Stage explicit paths, never `git add -A` (it once swept about 94 junk files into a commit) · **Status:** stands · **Where:** commit protocol
- **2026-05** · Every sprint verifies the working directory first, edits with str_replace only, carries a DB constraint block for DB work, and never touches the old worktree path · **Status:** stands · **Where:** aria-os locked rules; CLAUDE.md
- **2026-05** · Five locked files are never touched: AnimatedBg, FlyToCart, CursorGlow, pos-sfx.ts, aria-voice-guide.ts · **Status:** stands · **Where:** RULE 5
- **undated** · "The sale path is sacred": POS never waits on a network call to complete a sale · **Status:** stands · **Where:** CLAUDE.md
- **undated** · POS design system: deep forest green and sage, Fraunces italic for branding and totals, Inter for body; terminal page edits are additive only · **Status:** stands · **Where:** CLAUDE.md design system
- **2026-05** · Vercel capped at 22 functions with crons daily at most · **Status:** superseded by the paid-plan rule below · **Where:** aria-os memory; RULE 4 (struck through)
- **2026-07-29** · Vercel is on the paid plan (reconfirmed 2026-08-04): 100 crons per project, per-minute cadence, 300s timeout · **Status:** stands (a 2026-09-02 note says the cron budget is full at 23/23 — unresolved) · **Where:** RULE 4, revised 2026-08-17
- **2026-07-08** · A migration file in git is not a migration applied: every schema sprint ends with a live check that the objects exist · **Status:** stands · **Where:** RULE 10 (CX-AUTH-1a/1b incident)
- **2026-08-17** · Claude Code never writes schema: DDL is applied by Claude in chat through Supabase MCP after the founder approves the SQL, committed byte-identical, and lands before the code that reads it · **Status:** stands · **Where:** RULE 10a
- **2026-07-13** · Any sprint adding or changing an LLM call states its estimated $ per business per day in the commit message · **Status:** stands · **Where:** RULE 11 (AI-COST-AUDIT-1)
- **2026-07-14** · Auth, routing, middleware and RLS sprints run the smoke suite green before push; a security change that blocks the test café fails the sprint · **Status:** stands · **Where:** RULE 13 (SECURITY-P1)
- **2026-07-15** · Never read a build's exit code through a pipe · **Status:** stands · **Where:** SECURITY-P3-LITE
- **2026-07-21** · Every fix greps for its own siblings before it is called done · **Status:** stands · **Where:** audit log; RULE 16
- **2026-08-17** · Parallel sessions stay on their declared branch and file domain, and report a rail flag rather than bypass it · **Status:** stands · **Where:** RULE 14
- **2026-08-17** · A mega-sprint opens with a preflight; each phase carries scope, not-scope, verify with one mutation check, sweep, commit and gate · **Status:** stands · **Where:** RULE 15
- **2026-08-17** · Five failure patterns are checked before anything is called done: exists but does nothing, fix on the wrong file, reports understate what exists, N copies drift, errors in your own diagnostics · **Status:** stands · **Where:** RULE 16
- **2026-08-17** · Every phase report says what was not done; a claim of verification that was not performed is "the worst possible outcome" · **Status:** stands · **Where:** RULE 17
- **2026-06** · Prompt rule: if about to write "NEVER say X", extract the missing fact instead (first locked as RULE 9, the most important of nine constitutional rules) · **Status:** stands, renumbered RULE 19 · **Where:** brain-quality memory; CLAUDE.md
- **2026-08-17** · Stop and ask on schema, money, customer contact, deletion, authorisation or bypassing a gate · **Status:** stands; three other stop-and-ask cases superseded by RULE 20 for unattended runs · **Where:** RULE 18
- **2026-08-18** · Autonomous running is the default for every sprint ("The founder is not watching any of them"), with a standing decision table for the common branches; the first version covered only sprints marked AUTONOMOUS · **Status:** stands; first version superseded the same day · **Where:** RULE 20
- **2026-08-18** · Never unattended: DDL, destructive SQL on production, key rotation, bypassing the hook, committing with failing gates, real messages to real customers as a test, deleting rows, touching the old worktree path, starting the next mega-sprint · **Status:** stands in CLAUDE.md; the last item conflicts with the 2026-12-17 back-to-back instruction · **Where:** RULE 20
- **2026-08-18** · A phase that fails verification three times is reverted and parked and the run continues; a run halts only for systemic failure, an unreconcilable tree or risk of data loss · **Status:** stands; supersedes RULE 15's "failed phase halts" for unattended runs · **Where:** RULE 20
- **2026-08-18** · Consumer test for response changes: proceed only when every consumer is in the repo; installed apps that may run an old cached bundle count as outside, so removals, renames, status-code changes and widening to nullable park · **Status:** stands; replaced the same-day "additive proceeds" reading · **Where:** RULE 20; build-ci memory
- **2026-08-18** · Only BUILD_EXIT in the build log counts as evidence; the wrapper's reported exit code does not · **Status:** stands · **Where:** RULE 3; build-ci memory
- **2026-08-18** · Never amend or force-push a commit that is already pushed · **Status:** stands (recorded as a lesson; not written into CLAUDE.md) · **Where:** build-ci memory (MS7-PRE)
- **2026-09-09** · A rail test must exercise the function, never just assert an import; a diff-scanning guard cannot catch a reintroduced line · **Status:** stands · **Where:** M13c
- **2026-09-11** · "It built" is no longer the standard: `npm run check:live` is the last gate of every sprint, and a run that checked nothing fails · **Status:** stands · **Where:** RULE 3a (S6)
- **undated** · User-facing work is verified on the rendered output, not on compilation; the user should never be the one to find it broken · **Status:** stands · **Where:** CLAUDE.md verification standard
- **2026-08-17** · One commit per phase inside a mega-sprint, one commit per prompt outside it · **Status:** stands; replaced "one commit per prompt to save Vercel build quota" · **Where:** commit protocol; RULE 15
- **2026-12-17** · One push per mega-sprint, at the end of the run: "one phase can ruin the entire thing if it is not finished properly" · **Status:** stands; supersedes push-after-every-commit (RULE 1) inside mega-sprints · **Where:** RULE 21
- **2026-08-23** · No stale-memory answers: every factual claim comes from a live source at the time of answering, or is marked "unverified" · **Status:** stands · **Where:** saved preference

### Data and money rules

- **2026-05** · Database amounts are dollars (numeric), not cents, except columns named *_cents · **Status:** stands · **Where:** RULE 6
- **undated** · A fixed list of correct table and column names is binding (for example staff first_name + last_name, pos_sales.total_amount) · **Status:** stands · **Where:** RULE 6
- **undated** · Revenue was counted as every sale whose status is not "voided" · **Status:** superseded by the 2026-07-16 rule · **Where:** RULE 6 (original wording)
- **2026-07-16** · Revenue means status "completed", read through the one canonical revenue snapshot helper rather than re-queried by hand · **Status:** stands · **Where:** BRIEF-INTEGRITY-2; RULE 6
- **undated** · "No invented dollar or percentage figures, ever"; an honest "unknown" beats a plausible number · **Status:** stands · **Where:** RULE 6 (GROUNDING-TEETH)
- **2026-07** · A made-up cost fallback (price × 0.6) was removed in favour of an honest unknown · **Status:** stands · **Where:** INTEL-COMPUTE-1..4
- **2026-08-10** · Allergen hard rule: no model output may answer allergen or dietary-safety questions on any surface; structured owner fields only, and the same for prices and stock · **Status:** stands · **Where:** batch #30; RULE 6
- **undated** · Silent-failure rules: check every Supabase error, await every write, use the admin client for server reads, and verify the user owns the business on every business-data route · **Status:** stands · **Where:** RULE 7
- **undated** · Root-cause verdict accepted: the "N copies drift" bugs are ONE cause — helpers get built but nothing forces their use — so canonical work is done rail-first (a required wrapper plus a guard), never helper-first · **Status:** stands · **Where:** ARIA-ARCHAEOLOGY-1 (Jul 2026)
- **undated** · The canonical business resolver is the one that re-checks ownership; the guard blocks any new inline copy while old ones are grandfathered and migrated in batches · **Status:** stands; migration unfinished · **Where:** CANON-RAIL-1, CANON-MIGRATE-1/2
- **undated** · The 344 handlers whose "no business" response differs need one decision per recurring shape before they migrate · **Status:** open · **Where:** CANON-MIGRATE-1
- **2026-08-18** · Forward-only: historical rows are not backfilled unless a sprint says so · **Status:** stands; one approved exception on 2026-08-04 voided 19 unpaid test online sales ($360.40) · **Where:** RULE 20 table; audit log
- **2026-08** · Chose not to pad the slim Ask Aria prompt just to trigger caching: "We chose not to cache the slim path" · **Status:** stands · **Where:** PROMPT-CACHE-1
- **2026-07-27** · Per-business token metering is a hard requirement of the billing batch; the prompt-caching sprint AI-CACHE-1 is parked until after it; a separate low-budget test API key is wanted · **Status:** open · **Where:** security-authz memory
- **2026-07-27** · Test businesses are flagged is_test and kept off public surfaces · **Status:** stands · **Where:** LAUNCH-PREP-1
- **2026-09-01** · Three writers that set a status the database rejects are recorded and deliberately not fixed until each gets its own decision · **Status:** open · **Where:** CLAUDE.md TS-DEFECT-1

### The brain and model gateway

- **2026-06** · Nine constitutional rules locked after the 19-sprint Brain Quality Marathon; fabricated $ and % values are stripped at both advisor and synthesis layers · **Status:** stands · **Where:** GROUNDING-TEETH-V2, HEALTH-SIGNALS-1
- **undated** · Every feature feeds the briefing and business brain and logs its AI calls · **Status:** stands · **Where:** RULE 8 (Aria Intelligence Rule)
- **undated** · Intelligence and OS work (INTELLIGENCE-1 + OS-1) confirmed "now": 18 subsystems consolidated into 8 systems in three tiers, Digital Twin kept in Tier 3 · **Status:** stands · **Where:** ARIA-ENVIRONMENT-BUILD-PLAN.md
- **undated** · Local/edge inference rejected; deterministic business engines are the source of truth, the LLM handles only intent and explanation, and every model call goes through one gateway · **Status:** stands · **Where:** BRAIN-ENGINE-1
- **undated** · The gateway goes in now, not at 100 customers, so other hosted models can be evaluated quietly before any switch · **Status:** stands · **Where:** brain-engine memory
- **undated** · Quality stance: best AI available, upgrade only, never downgrade model quality to save cost · **Status:** stands · **Where:** brain-engine memory
- **undated** · BRAIN-ENGINE locked as batch #29 with ten sprints BE-1..BE-10, BE-1 and BE-2 first · **Status:** stands; later folded into the mega-sprint index · **Where:** ARIA-BRAIN-ENGINE-PLAN.md
- **2026-08-01** · From Hermes Agent take only the closed learning loop and a per-business playbook — not self-writing skills, free-form agent memory or autonomy · **Status:** stands · **Where:** BRAIN-LOOP-1 (shipped), BRAIN-PLAYBOOK-1
- **2026-08-01** · Up to 2 hypotheses a day enter the Decisions queue through one acceptance path; the 195 legacy expired hypotheses are excluded from learning · **Status:** stands · **Where:** BRAIN-LOOP-1
- **2026-08-04** · On-device and phone AI stay rejected; the real aim is faster responses and Aria learning from the business's data · **Status:** stands · **Where:** brain-engine memory
- **2026-08-09** · Target concept: "every business gets its own AI" — a business brain that learns that business · **Status:** stands · **Where:** brain-engine memory
- **2026-08-10** · Training or fine-tuning an own model is closed; per-business learning comes from memory and the outcome loop, not weights · **Status:** stands · **Where:** batch #30
- **2026-08-10** · Gemini is a managed provider inside the existing gateway, "never a second brain"; Claude stays the judgement layer · **Status:** stands · **Where:** ARIA-GEMINI-BUILD-PLAN.md
- **2026-08-10** · Gemini work is 6 rails then 14 features, built in dependency order with the gateway rail first; the other ~42 items are a menu, not a commitment · **Status:** stands · **Where:** batch #30
- **2026-08-10** · Customer-facing AI is precompute-first, capped per business per day, falls back to precomputed content, never shows a customer an error, and never uses the Gemini free tier for customer data · **Status:** stands · **Where:** batch #30
- **2026-08-12** · Wants more agents; the verifier rule: agents scale freely where a verifier exists and need a human gate where one does not · **Status:** stands · **Where:** aria-os memory
- **2026-08-22** · Use the device as local memory so Aria still runs if the APIs fail (resilience, not model hosting) · **Status:** open, no ruling recorded · **Where:** brain-engine memory
- **2026-08-23** · Aria cannot win on model choice; win on the harness — better support around the model and each model routed to what it does best · **Status:** stands; supersedes the local/self-hosting passes, including the 2026-08-22 hybrid Llama proposal · **Where:** brain-engine memory
- **2026-08-24** · Call sites declare a job against one provider map; a 5-rule verifier refuses or hedges; a 51-case eval set gives a score so model swaps are argued with evidence · **Status:** stands · **Where:** MS15
- **2026-09-05** · Wants Aria "the best in the world"; accepted the audit verdict ("fix it") that the design is sound but unenforced: six walls, each a boundary plus guard plus batch migration, run before further feature sprints · **Status:** stands; first two walls done 2026-09-07 · **Where:** ARIA-ARCHITECTURE-AUDIT.md; M13
- **2026-09-06** · Brain logic fix accepted ("fix everything"): one mandatory six-stage pipeline — understand, ground, decide, act, verify, render — with one exit · **Status:** stands · **Where:** M17–M20
- **2026-09-07** · The two councils are renamed, not merged; a retry happens before the first token, never after · **Status:** stands · **Where:** M13b
- **2026-09-09** · Agents get their database client injected with no default; the nightly council must distinguish "reported and found nothing" from "did not report" · **Status:** stands · **Where:** M13c, M13d
- **2026-09-22** · Start evaluating TypeSafe Jev inside Aria for product quality, not to replace Claude Code · **Status:** open · **Where:** JEV-EVAL-1
- **2026-05** · Model IDs fixed as Haiku 4.5, Sonnet 4.5 and Opus 4.5 · **Status:** Sonnet line superseded by MODEL-1 · **Where:** aria-os locked rules
- **2026-12-17** · `claude-sonnet-4-6` is the Sonnet for every call site; retired models are never a call target again; a model's lifecycle is read from Anthropic's deprecations page, never from the rules file · **Status:** stands · **Where:** MODEL-1; RULE 8
- **2026-12-17** · Opus 4.5 is deprecated and retires 2027-01-22; moving to Sonnet 5.5 is its own sprint because it is not a drop-in · **Status:** open · **Where:** MODEL-2
- **2026-08-10** · He would top up the Anthropic credit himself · **Status:** superseded by the 2026-10-05 line · **Where:** google-gemini-platform memory
- **2026-10-05** · He does not want to keep topping up the Anthropic API (testing drains it within hours); plans must not assume a top-up · **Status:** stands · **Where:** brain-engine memory

### Ask Aria

- **2026-08-22** · Ask Aria does not match Claude's chat quality; commissioned ASK-ARIA-AUDIT-1 as a complete read-only audit of "every tiny detail", no fixes in the same pass · **Status:** stands (report landed the same day) · **Where:** docs/ASK-ARIA-AUDIT-1.md
- **2026-08-22** · North star: Ask Aria is "an AI of its own" and "a carbon copy" of Claude for a business, not a thin wrapper that summarises · **Status:** stands · **Where:** ask-aria memory
- **2026-08-22** · Aria must produce a PDF deliverable from a conversation at the quality of Claude's chat PDFs · **Status:** stands · **Where:** ask-aria memory
- **2026-08-22** · Owners build their own prompt-defined, named agents and routines by chatting, written into existing primitives, allowlisted actions only, money always through a decision card · **Status:** stands · **Where:** ARIA-AGENTS-1
- **2026-08-22** · Owner-built agents must be unable to leak data across businesses: tenancy resolved server-side, the business id never supplied by the model, ASK-SEC-GAPS-1 before ARIA-AGENTS-1 · **Status:** stands · **Where:** ask-aria memory
- **2026-08-24** · Chat panel redesign: the avatar column stays, the target is "the best chat panel in the world", and the existing Aria avatar is kept — "no fake 2D face" · **Status:** stands · **Where:** AX-1
- **2026-08-24** · Visual tokens locked for this surface: Outfit typeface, blue #2563EB, round corners, roomy density, pure white canvas, amber and red the only other accents · **Status:** stands · **Where:** AX-1
- **2026-08-24** · Locked design is ask-aria-transition.html (welcome and working states), its CSS lifted byte-for-byte · **Status:** stands; supersedes the five-column ask-aria-FINAL.html (an older copy of the file was committed; the swap was assigned to MS16b) · **Where:** MS16
- **2026-08-24** · Keep the dashboard sidebar; Ask Aria gets its own nav for Aria-only rooms as a floating top pill · **Status:** stands; replaced the first-tried left dock · **Where:** ask-aria memory
- **2026-08-25** · "Ask Aria is ONE panel. Everything lives inside it": nothing fake on screen, no old feature lost, one surface · **Status:** stands; supersedes the 2026-08-24 parallel route at /ax · **Where:** ask-aria memory
- **2026-08-25** · Scope mandate: Ask Aria has every feature any AI has, including the agent builder, every file format and Cowork-style "Aria works"; the only exclusion is developer code execution · **Status:** stands · **Where:** ASK-ARIA-MASTER-REGISTER.md
- **2026-09-07** · Aria reads and understands code, config, schemas and data formats but NEVER writes code · **Status:** stands in these sources · **Where:** M31b ARIA-CODE-READ
- **2026-08-10** · "Ask Aria Anywhere": select anything and ask, using a structured context envelope, never a screenshot; it absorbs Ask Aria, reports entry and the command palette rather than adding a fourth surface · **Status:** stands · **Where:** batch #30

### Security

- **2026-07** · Platform-wide authorisation audit (14 critical, 17 high, 14 medium, 7 low) and Security ×4 named as a gate · **Status:** stands; gate recorded clear 2026-07-27 · **Where:** SECURITY-AUTHZ-AUDIT.md; SECURITY-P1..P5
- **2026-07-02** · Cloudflare Turnstile adopted for Security ×4 · **Status:** stands · **Where:** tools memory; SECURITY-P1/P4
- **2026-07-15** · The production build now fails on type and lint errors · **Status:** stands · **Where:** BUILD-GATES-FLIP
- **2026-07-15** · The Supabase Auth Hook (not available on this plan) is an accepted limitation, not a to-do · **Status:** stands · **Where:** SECURITY-P2
- **2026-07** · Triage question for every audit: "does this route use supabaseAdmin?" — if so it carries its own ownership check · **Status:** stands · **Where:** SECURITY-CRITICAL-3
- **2026-07-27** · The guard rejects any new SECURITY DEFINER function without a REVOKE in the same migration · **Status:** stands · **Where:** SECURITY-P5
- **2026-07-16** · The owner self-serve connector directory must show trust tiers, gate every write, and isolate each connector; SHELL-SECURITY-1 is the hard gate before any third-party content loads · **Status:** stands · **Where:** STORE-1, feature #9
- **2026-07** · Two report-only skills: /aria-cso before Security ×4 specs and /aria-review before every push; they never override the locked rules · **Status:** stands · **Where:** aria-skills memory; CLAUDE.md
- **2026-08-06** · Staff PINs are hashed and never compared as plain text; the old column is to be dropped · **Status:** open — part 2 waits on the PIN pepper rotation, and a second manager PIN column needs fixing · **Where:** SEC-PIN-1/2/3
- **2026-08-06** · RLS confirmed on all 486 tables; the unsanitised-HTML finding closed as a false positive · **Status:** stands · **Where:** RLS sweep; P4
- **2026-08-10** · A credential found committed in the repo was removed and rotated; a full-history scan then found no live credential · **Status:** stands · **Where:** security-authz memory
- **2026-08-22** · Five cross-business ownership gaps found by the Ask Aria audit need fixing · **Status:** open in these sources · **Where:** ASK-SEC-GAPS-1
- **2026-08-24** · The enforcement kill-switch lives in Vercel Global Config, switched off; arming it is an item write, not a redeploy · **Status:** stands · **Where:** MS14; build-ci memory
- **2026-08-24** · Env audit: two mis-entered Vercel variables need rotating and re-adding, and leftover Twilio credentials need revoking · **Status:** open · **Where:** build-ci memory

### Build, CI and how sprints run

- **undated** · All development is browser-only through Claude Code, solo founder, with one test business (Sip Café) · **Status:** stands · **Where:** CLAUDE.md; profile
- **undated** · Commits go by git push so the pre-push hook runs; if one goes through the GitHub API the gates are run by hand and the report says so · **Status:** stands · **Where:** commit protocol
- **2026-07-16** · "stop pushing back on things": speed first; verifying real state stays non-negotiable, re-arguing decided scope stops, independent threads run in parallel · **Status:** stands; tempers the earlier "Claude is the brake" · **Where:** aria-os memory
- **2026-07-16** · The real correctness gap is no automated tests; build a test harness on the canonical layer after the root-cause work · **Status:** stands; unit runner installed 2026-08-04 · **Where:** INFRA-UNITTEST-1
- **2026-08-04** · A "reported, not fixed" finding gets pinned by a test so a later change fails loudly · **Status:** stands · **Where:** INFRA-UNITTEST-1
- **2026-07-10** · CI green, not local green, is what "done" means · **Status:** amended by the 2026-08-17 rule · **Where:** RULE 12 (CI-E2E-1)
- **2026-08-17** · Until e2e-local is fixed, "done" means the pre-push hook green plus the phase's own proof; a red e2e-local is neither a blocker nor evidence · **Status:** stands · **Where:** RULE 12 as amended (SETUP-1)
- **undated** · Broad work runs as parallel agents with their findings merged into one output · **Status:** stands · **Where:** saved preference
- **2026-07-16** · The full Canopy build does not start until every known bug is closed; the 28 batches are Aria polish that run first (clarified 2026-08-08) · **Status:** stands · **Where:** aria-os and master-order memory
- **2026-08-08** · One master sequence for everything: 13 phases · **Status:** superseded as the run order by the 2026-09-02 index · **Where:** ARIA-MASTER-ORDER.md
- **2026-08-17** · Work is organised as 108 mega-sprints, one per session, each phase its own commit · **Status:** count superseded (RULE 20 says 130 a day later; the index says 321) · **Where:** CLAUDE.md
- **2026-09-02** · One numbered mega-sprint run order, "no sub-sprints", one per line, 277 at v2; this chat is the single working thread · **Status:** stands; grew to 295, 299, 304, 306, then 321 on 2026-09-09, the latest count in these sources · **Where:** ARIA-MEGA-SPRINT-INDEX.md
- **2026-09-06** · Run order from M13: walls, then the dated regulatory block M14–M16, brain M17–M20, dependency swaps M21–M25, then the rest · **Status:** stands · **Where:** master-order memory
- **2026-09-06** · Four dependency swaps accepted: Zod on every route input, POS state onto Zustand, React Query, Inngest as durable execution, with Next 15 last on a branch · **Status:** stands · **Where:** M21–M25
- **2026-08-19** · The first fully unattended run was judged "the model works" · **Status:** stands · **Where:** RUN-MS7
- **2026-09-27** · On the Claude Max plan; wants Aria and Canopy finished ASAP and is weighing 4 Claude Code lanes plus 1 Codex lane, but nothing changes until a solid evidence-based plan is set · **Status:** open · **Where:** tools and master-order memory
- **2026-12-17** · No more paste loop: Claude runs all remaining mega-sprints itself, unattended and back to back, "even if it's 200", and tells him only when everything is done · **Status:** stands · **Where:** master-order and aria-runs memory

### Tools chosen and rejected

- **2026-07** · Free tools locked: Nixtla statsforecast, Open-Meteo ($29/month stands), Gemini embeddings with pgvector, Groq Whisper, Gemini multimodal for receipt OCR; Sakana AI ruled out · **Status:** stands · **Where:** tools memory
- **2026-07-02** · Free-tool sweep locked: Turnstile, Pexels/Pixabay, Google Business Profile API, Search Console, Xero API, Tavily, Nominatim (one-shot address validation only), Web Speech API (draft preview only); ClickSend stays · **Status:** stands · **Where:** tools memory
- **2026-07** · Gstack and agency-agents are mined as source and rewritten for Aria, never installed wholesale and never put in the Aria runtime · **Status:** stands · **Where:** aria-skills memory
- **2026-08-01** · Dependencies locked: Vercel AI SDK 6, inngest, assistant-ui, zod, langfuse, html5-qrcode, serwist, dnd-kit, pdfme, tremor, passkit-generator, xero-node; rxdb deferred · **Status:** stands; AI SDK version superseded 2026-09-06 · **Where:** tools memory
- **2026-09-06** · The model gateway is built on Vercel AI SDK 7 with Anthropic and Google providers, with guards asked for as ESLint rules · **Status:** stands; the guards were built as canon-rail-guard rules plus a test, not ESLint · **Where:** M13 v2; M13b
- **2026-08-01** · External services: Inngest Cloud, Langfuse Cloud, a daily StatsForecast batch, WhisperX, Postiz self-hosted and never imported · **Status:** stands · **Where:** tools memory
- **2026-08-01** · Rejected: Mastra, CopilotKit, instructor-js, zxing-js, PowerSync, Temporal, mem0 (pgvector first), arima-wasm · **Status:** stands; PowerSync reappears as an open option on 2026-09-01 · **Where:** tools memory
- **2026-08-01** · Reference only, never install: InvenTree, Medusa, restaurant-pos, ERPNext, cal.com, Invoice Ninja · **Status:** stands · **Where:** tools memory
- **2026-08-01** · Adoption order: Inngest first, then ai + zod + assistant-ui as one paste, the rest per batch; try Claude vision with a Zod schema before any OCR engine · **Status:** stands; Inngest installed 2026-08-01 · **Where:** INFRA-INNGEST-1
- **2026-08-06** · OmniRoute's cheap-provider routing and lossy prompt compression conflict with locked rules; take only a visible AI spend and health surface · **Status:** stands · **Where:** AI-HEALTH-1
- **2026-09-06** · The browser-use repo is not useful for Claude Code · **Status:** stands · **Where:** master-order memory
- **2026-09-09** · Agents Office: "steal whatever we could i even liked the ui" — eight patterns S1–S8, no code reuse because of its licence · **Status:** stands · **Where:** ARIA-AGENTS-OFFICE-STEAL.md
- **2026-08** · Greptile connected to the repo · **Status:** stands · **Where:** tools memory
- **2026-08-19** · Hyperframes, build-your-own-x, Google's gen-AI use-case list and Synphony Robotics raised as references · **Status:** open, no decision · **Where:** tools and brain-engine memory
- **2026-12-18** · Wants to use Meta Muse and xAI Grok Bot, but is unhappy with Aria depending on Muse · **Status:** open · **Where:** tools memory

### Proposed, unanswered

- **2026-07-21** · Claude: block new hand-rolled rate-of-sale calculations with the guard and migrate the 15+ copies in batches, rather than one reconciliation sprint.
- **2026-08-04** · Claude: a read-only hosted MCP server over the deterministic engines as the "phone AI" answer, and build nothing for phone assistants (ARIA-PHONE-AI-DECISION.md).
- **2026-08-11** · Claude: change no models, add per-call cost logging, build a ~50-interaction eval set, re-check the leaderboard 1 Nov 2026 (ARIA-MODEL-SELECTION-DECISION.md).
- **2026-08** · Claude: point the cache-size check at the 19 other routes that request caching and have never recorded a hit.
- **2026-08-22** · Claude Code: delete rather than repair the old Ask Aria verifier.
- **2026-08-24** · Opus-for-judgement recorded as a candidate awaiting eval evidence; whether the Gemini fallback has any data tools is unverified in code.
- **2026-08-12** · How parallel dev agents actually run (worktrees, sessions, how the rail survives concurrency) was never designed.
- **undated** · The name "Canopy" was recommended by Claude and is used as the working name, never formally confirmed.

### Superseded chains

- Vercel limits: 22 functions and daily crons (2026-05) → paid plan, 100 crons, per-minute, 300s (2026-07-29; in RULE 4 from 2026-08-17).
- Scope: warehouse as long-term primary target → warehouse parked, cafés/restaurants/retail-liquor only (2026-08-17).
- Revenue: status not "voided" → status "completed" via the canonical helper (2026-07-16).
- Sonnet: 4.5 (2026-05) → 4.6 everywhere (MODEL-1, 2026-12-17) → 5.5 pending its own sprint (MODEL-2).
- Commits: one per prompt → one per phase inside mega-sprints (2026-08-17).
- Push: after every commit (RULE 1) → once per mega-sprint (RULE 21, 2026-12-17).
- Autonomy: only marked sprints → every sprint (2026-08-18); "failed phase halts" and three stop-and-ask cases → park and continue.
- Response changes: "additive proceeds" → the consumer test (2026-08-18).
- Done: CI green (RULE 12) → pre-push hook plus the phase's proof (2026-08-17) → plus check:live (2026-09-11).
- Run order: per-batch plans → 13 phases (2026-08-08) → mega-sprint index 277 → 295 → 299 → 304 → 306 → 321 (2026-09-02 to 09-09).
- Sprint delivery: Claude writes a prompt and he pastes it → Claude runs every remaining sprint itself (2026-12-17).
- Own AI: local/edge inference → hybrid self-hosted Llama (2026-08-22) → win on the harness, rented frontier models (2026-08-23).
- Anthropic credit: he will top up (2026-08-10) → no more top-ups (2026-10-05).
- Ask Aria: five-column design → transition design; parallel /ax route → one panel (2026-08-25); left dock → top nav pill.
- Gateway library: Vercel AI SDK 6 (2026-08-01) → AI SDK 7 (2026-09-06).
- Prompt rule numbering: "RULE 9" (2026-06) → RULE 19 (2026-08-17); RULE 9 in CLAUDE.md is Full-SaaS-depth.

### Waiting on the founder

- How Anthropic calls are paid for: the account was out of credit from 27 July (recorded 2026-08-24) and he ruled out further top-ups on 2026-10-05.
- Rotate and re-add the two mis-entered Vercel variables; revoke the leftover Twilio credentials (2026-08-24).
- Rotate the staff PIN pepper so SEC-PIN-3 part 2 can run (2026-08-06).
- Console items from 2026-07-27: CI test credentials for the smoke suite, SEC-H5 email confirmation, SEC-H6 token rotation, the leaked-password protection toggle, the NPS SMS vendor, a smoke re-run.
- Decide keep/archive/drop for the unused customer merge-log table; review the stale test businesses; confirm whether Global Liquor is real or test.
- TS-DEFECT-1: choose the correct final status for each of the three writers (2026-09-01).
- Does the 2026-12-17 back-to-back instruction lift RULE 20's "never start the next mega-sprint unattended"? CLAUDE.md still carries it.
- Which cron limit is true: 100 per project (RULE 4) or "full at 23/23" (2026-09-02 note).
- Set the Inngest keys, the MONITOR-1 alert contacts and the updated Higgsfield variable in Vercel.
- Register the SMS sender ID before it is ever set; start the Google Business Profile API approval.
- Gemini: is the ~$10 cap per business or in total; the UCP bet; when customer-facing AI ships; the Android app (2026-08-10).
- Parallel building with Claude Code lanes plus Codex: the evidence-based plan he asked for (2026-09-27).
- The twelve gating decisions named in the mega-sprint index (2026-09-02), and the six left open on 2026-09-01 such as offline sync engine and forecasting runtime.
- Human checks still outstanding: the "How Aria knows this" panel, the admin AI-health page, till walks for manager override, PIN change and double refund.

---

## 2. Canopy, the owner's experience, strategy, moat, market, money

Compiled 2026-12-18 from the 21 memory files named for this section; nothing was re-checked against the live repo or database. Memory tags some research findings and sprint results as [stated]; where a bullet is a finding rather than his own direction it says so. "Where: memory: x" means no sprint or document is named.

### Positioning
- **undated** · "I wanna be Apple and want Aria and Canopy to be the iPhone — billions of smartphones exist but only iPhone has iOS." Aria is the iOS (the intelligence), Canopy is the device. · **Status:** stands · **Where:** memory: canopy
- **2026-07-20** · The model is Apple as it is today, not Apple in 2007: AI is the window now and every big company has top talent, so speed matters. · **Status:** stands · **Where:** memory: canopy
- **undated** · His read: "AI business software" is an unfinished category today, the way smartphones were before the iPhone. · **Status:** stands · **Where:** memory: canopy
- **2026-07-27** · Ecosystem positioning (his word): Apple-style, each product worth more because you own the others; two linked ecosystems (owner operations and customer loyalty/community) joined at the POS. It only works if each product is best-in-class first. · **Status:** stands · **Where:** SS billing record
- **2026-07-18** · Finding kept as the positioning rule: state precisely what is unoccupied (an installable, business-vertical environment with the full suite built in and an AI co-owner) and lead with grounding in real transactions, not the crowded "AI OS" label. · **Status:** stands · **Where:** 18 Jul deep sweep

### Canopy: what it is
- **undated** · Canopy is an installable Electron environment, one per business; Aria OS renders inside it unchanged (the Office pattern); Windows-first on low-end café hardware; 11 phases, additive-only, "everything ships before launch". · **Status:** stands as the locked plan; the owner-facing layer is provisional (see Mods and the OS bar) · **Where:** CANOPY-LOCKED-BUILD-PLAN.md
- **2026-08-10** · "Android-like ecosystem": a system-level brain that knows what the user is doing across the environment. He said "let's do this"; adopted as typed in-app events plus intent routing, not keystroke or clipboard capture. · **Status:** stands · **Where:** memory: canopy
- **2026-07-17** · Hard rules from the owner's-day walkthrough: the sale path is sacred (POS never waits on a network call), the local machine holds no source of truth (only a sync cache and the offline sale queue), and offline resync must be idempotent. · **Status:** stands · **Where:** CANOPY-BUILD-SPEC.md
- **2026-07-17** · Every Phase 3–4 prerequisite gets a design sprint before its build sprint, to close the 10 named open design gaps; the plan order does not change and bugs-first still holds. · **Status:** stands · **Where:** CANOPY-BUILD-SPEC.md
- **2026-07-20** · Keep going with the 28-batch tracker now, before moving to Canopy; the goal driving the order is to deploy Aria to a friend's café as a real pilot. · **Status:** stands · **Where:** next-batch record
- **2026-07-30** · Staff must be able to log in with scoped identities before the Canopy shell can begin; this was named the last prerequisite and has shipped. · **Status:** stands (done) · **Where:** ACCESS-MODEL-1

### The shift model
- **2026-07-20** · The shift is Canopy's operating object. The first screen is "Today's Shift", not "Overview", with one dominant action: OPEN BUSINESS. · **Status:** stands · **Where:** memory: canopy
- **2026-07-20** · START SHIFT switches on the whole business: staff and permissions, registers and payment devices, menus and prices, stock tracking, kitchen routing, break and award rules, compliance tasks, loyalty, cash controls, live labour cost, exception monitoring. · **Status:** stands · **Where:** memory: canopy
- **2026-07-20** · Everything that happens during the day belongs to that shift. · **Status:** stands · **Where:** memory: canopy
- **2026-07-20** · END SHIFT reconciles cash and card, finalises hours and breaks, finds stock discrepancies, records waste and refunds, completes compliance records, surfaces unusual activity, prepares tomorrow's order and staffing, and produces one final shift record. · **Status:** stands · **Where:** memory: canopy
- **2026-07-20** · Aria is the intelligence inside the shift (before, during, after), not another app or chatbot beside it. · **Status:** stands · **Where:** memory: canopy
- **2026-07-20** · "Start the business. Run the business. Close the business." The applications should disappear from the owner's mental model. · **Status:** stands · **Where:** memory: canopy
- **2026-07-20** · The bar: an owner says "why did business systems ever make me operate sales, staff, stock and compliance separately?" · **Status:** stands · **Where:** memory: canopy

### Manager agent and autonomy line
- **2026-07-16** · Aria is Canopy's Cowork: one Aria with two modes (talk and act), the same mind that grounds every figure, not a bolt-on automation layer; every action still gated. · **Status:** stands · **Where:** CANOPY-BUILD-SPEC.md
- **2026-07-16** · Undo-window tier (his idea, "gated but undoable within a timeframe"): low risk is just done; genuinely reversible actions are done with a real undo window; money, deletion and anything irreversible sit behind a hard approval gate. · **Status:** stands as design; the build waits on the reversibility matrix · **Where:** CANOPY-BUILD-SPEC.md
- **2026-07-17** · Correction: an SMS cannot be undone, so it is never undo-tier; an action with no real reversal built is hard-gate or immediate, never undo-tier. · **Status:** stands · **Where:** CANOPY-BUILD-SPEC.md
- **2026-07-28** · ONE agent for the whole of Canopy, framed as a supermarket store manager, with a tier above it (a CEO / county-wide manager over a chain of stores). · **Status:** stands; replaces the earlier visible roster of about 6 agents (one face, domain modes behind it) · **Where:** memory: canopy
- **2026-07-28** · The manager agent is the hero: the owner, as CEO, should not have to come in and operate the store. Default flipped to act-within-boundaries (do reversible, no-money actions alone and report after; gate only money above an owner-set limit, irreversible actions, customer contact, roster/hours). · **Status:** superseded by 2026-07-29 · **Where:** canopy-manager-hero-mockup.html
- **2026-07-28** · Autonomy is earned per decision type as accuracy proves out; "N need your call" is a failure metric that should trend to zero. · **Status:** stands in spirit (returned 2026-12-18 as the approved "earned trust" moat) · **Where:** memory: canopy
- **2026-07-28** · Precondition: stock data must be trustworthy first — "an autonomous agent on bad data is the villain". · **Status:** stands (the "~8%" figure quoted beside it had been reported unreproducible on 2026-07-21) · **Where:** memory: canopy; INV-DECREMENT-FIX
- **2026-07-29** · His own correction: autonomy must not remove owner control — "the CEO reviews and the client approves." Aria carries 100% of the labour; the owner keeps authority over anything that leaves a mark. Default is drafted-to-done plus one-tap release; Aria acts alone only when the action is invisible, reversible, costs nothing and nobody outside sees it. · **Status:** stands as the base rule, extended 2026-09-13 and 2026-09-17 · **Where:** MANAGER-AGENT FRAME

### JARVIS / do-everything / generality rulings
- **2026-09-07** · Aria reads code, never writes it. · **Status:** open — reframing it is one of the five open calls of 2026-09-13; his 2026-12-18 answer is to build in a separate per-business space · **Where:** M31b
- **2026-09-13** · The JARVIS framing is Aria's concept, not hype: Aria itself sees, acts, runs work in parallel and finishes real artifacts; no separate desktop-agent product beside it. · **Status:** stands · **Where:** memory: canopy
- **2026-09-13** · Aria must be an all-rounder — every capability shown in the film, not a café-only subset. · **Status:** stands · **Where:** aria-allrounder-mockup.html
- **2026-09-13** · Canopy must do everything for the owner — "every tiny task, not just about business but about everything"; the Life OS is the frame of the JARVIS work, not a later layer. · **Status:** stands · **Where:** canopy-everything-v3.html
- **2026-09-13** · Not just voice plus action: Aria must also notice, schedule and suggest, and the suggestion must then get done. Easy for the owner is the whole bar. · **Status:** stands · **Where:** memory: canopy
- **2026-09-13** · Generality ruling: the capability must be general, not a feature list — "you don't use the hands to eat only, you basically do everything with your hands". A curated list may be a reliability layer, never the ceiling. · **Status:** stands · **Where:** ARIA-JARVIS-PLAN.md (J1–J18)
- **2026-09-13** · Rejected a layered build order as "building a plane but just running it on the runway"; wants a vertical slice that flies end to end early. · **Status:** stands · **Where:** ARIA-JARVIS-PLAN.md
- **2026-09-13** · OpenClaw: do not adopt, fork or depend on it; copy the mechanisms that give it its power and build Aria's own. · **Status:** stands · **Where:** memory: canopy
- **2026-09-13** · Autonomy line: Aria does everything on its own when asked; the gate is money and anything that leaves the owner's control and cannot be taken back; everything internal and reversible she does and reports after. · **Status:** stands · **Where:** memory: canopy
- **2026-09-13** · Delegate framing: the owner hands over or speaks the requirements and Aria gets it done and checks the result — "every back and forth will be between you and Aria, not me and you". · **Status:** stands · **Where:** memory: canopy
- **2026-09-17** · Zero back-and-forth: Aria must not come back even for preference calls on internal, reversible work; she assumes, does and reports once. Only money and anything leaving the owner's control stop her. · **Status:** stands (the current autonomy rule) · **Where:** memory: canopy

### Owner custom builds and the main Aria
- **2026-12-18** · After trying Grok's Build feature: let the business owner "build anything inside aria". · **Status:** stands · **Where:** memory: canopy
- **2026-12-18** · Definition: whatever the owner wants is built right then ("the same time") and stays there; tagline idea "go limitless inside your business"; each build should feel like a finished website or app. · **Status:** stands, except "used inside Aria only", replaced by the downloadable-app correction below · **Where:** memory: canopy
- **2026-12-18** · Answer to the "Aria doesn't touch its own code" limit: builds happen in a separate space per business, never in the real Aria. · **Status:** stands · **Where:** memory: canopy
- **2026-12-18** · Where builds live: inside Canopy only. Every Canopy gets its own separate-ID "Aria Bot" that builds inside that Canopy only; each Canopy is the OS of one business, so it is sealed. · **Status:** stands · **Where:** memory: canopy
- **2026-12-18** · No sandbox data leak may happen — "we need everything sealed". · **Status:** stands · **Where:** memory: canopy
- **2026-12-18** · A "main Aria" that monitors all the Canopy/Aria businesses — the technical part only, never their numbers. · **Status:** stands (idea) · **Where:** memory: canopy
- **2026-12-18** · The main Aria also goes through a gate by him: it "does not and cannot and should not be able to do anything automatically". It may watch and draft; every action waits for his approval. · **Status:** stands; overrides Claude's suggested short list of automatic fixes · **Where:** memory: canopy
- **2026-12-18** · Bar: it "has to be a real website builder or app builder with full capability", and because that is "a big claim" it must be tested seriously before it is claimed. · **Status:** stands · **Where:** memory: canopy
- **2026-12-18** · Correction: not small tools built from parts ("this already exists on aria dashboard custom feature"). He means real end-to-end apps — "build me Google maps app", download it, add it to the home screen, use it from there. · **Status:** stands · **Where:** memory: canopy
- **2026-12-18** · Reference frame: "think of this as Lovable" — a finished, polished app builder. His worry: "we are gonna need to add so many skills inside that and a lot more". · **Status:** open (how to reach that polish) · **Where:** memory: canopy

### Mods and the OS bar
- **2026-10-11** · Wants a Windhawk-style mod platform for Canopy ("Canopy Tweaks"), explicitly additive with the Aria plan unchanged; asked for an investor-ready working mockup. · **Status:** stands, reshaped by the corrections below · **Where:** design canvas "Canopy Tweaks" (4 screens)
- **2026-10-11** · The Aria-authoring version (owner types a sentence, reviews a recipe) "requires too much from the owner side"; he wants a store of ready-made tweaks added in one tap. · **Status:** stands; authoring is superseded · **Where:** memory: canopy
- **2026-10-11** · What he meant: make Canopy an OS — mods change the shell itself (taskbar, Start menu, windows, alerts, theme), not business-rule automations. · **Status:** stands · **Where:** memory: canopy
- **2026-10-12** · Bar raised: Canopy must be "the most advanced OS in the world" and "the best OS in the world for everything" — a complete general-purpose OS; a business-only shell with a mod store was "so basic". · **Status:** superseded by the same-day clarification below · **Where:** memory: canopy
- **2026-10-12** · Clarified: not millions of apps or competing with other OSes. The bar is an owner saying "with Canopy I don't need anything else". The general-OS demo "feels like a Linux shell and no business owner would like Linux"; owner-facing Canopy must not feel like a computer. · **Status:** stands · **Where:** memory: canopy
- **2026-10-12** · Standing bar for the owner experience: "something different and best", not the familiar dashboard. A living picture of the venue the owner taps (till, kitchen, floor, store, office, home) was approved — "this is great". · **Status:** stands · **Where:** memory: canopy
- **2026-10-12** · The venue view "cannot just replace the entire system"; it is one of several owner modes, "not the only way". · **Status:** stands · **Where:** memory: canopy
- **2026-10-12** · The Canopy OS / owner-modes direction is not fixed: update the sprint plan only lightly ("don't make it hardcore"), after research on similar projects online and on GitHub. · **Status:** open (provisional) · **Where:** memory: canopy
- **2026-10-12** · Canopy OS must be "the entire computer, not just 1 thing", while still not feeling like a computer. · **Status:** stands · **Where:** memory: canopy
- **2026-10-14** · Rejected the six-screen mockup as "a hard coded system, not an OS": Canopy is a few general parts composed at runtime (screens, rooms, flows made by the owner, Aria or mods). Standing test for any Canopy OS work. · **Status:** stands · **Where:** memory: canopy
- **2026-10-26** · Add the 3D Venue View (drawn from the tables data, one of the owner modes) to Aria itself, ahead of the inventory engines, under Bookings → Tables. · **Status:** stands · **Where:** VENUE-VIEW-1 (BUSINESS-VIEW-1 slice 1)

### Phone control and the owner app
- **2026-07-24** · The owner must be able to run the entire business from the phone — Canopy controlled by phone "just like Cowork" (remote control, not a rebuilt mobile app). A full requirement, not a nice-to-have. · **Status:** stands, narrowed by the till correction · **Where:** memory: canopy
- **2026-07-24** · It is a functionality requirement: a dashboard plus approvals queue is "bare minimum" and not acceptable; the owner must control, not just view and approve. · **Status:** stands · **Where:** memory: canopy
- **2026-07-24** · Scope correction: the phone must not control the till; till/POS stays on the PC. The phone covers the owner's back office (money, rosters and social/marketing were examples, not an exhaustive list). · **Status:** stands; supersedes the till sections of POCKET-CANOPY-FUNCTIONAL-SPEC.md · **Where:** memory: canopy
- **2026-07-24** · Owner phone app design LOCKED: four tabs (Today / Decisions / Jobs / Aria), a decision sheet with evidence, before-after and Aria's reason, Face ID step-up on money, standing jobs, offline banner. · **Status:** stands · **Where:** aria-owner-app.jsx
- **2026-07-24** · Boundary rule: next 60 seconds → PC/Canopy; this week → phone. Decision domains: money, people, growth, supply, compliance. · **Status:** stands · **Where:** DEFINITION-RUNNING-A-BUSINESS-ON-PHONE.md
- **2026-07-28** · Only the ~16 genuine decision sites go through the single createDecision() path; the ~19 audit writes are left alone, so owners are not buzzed on telemetry and no false "proposed" events are recorded. · **Status:** stands (shipped) · **Where:** SPINE-1
- **undated** · Attention law enforced in the database: one buzz per decision, never per event; job steps never push; quiet hours by business time zone. · **Status:** stands (shipped; real device push not yet exercised) · **Where:** PH-4
- **2026-07-30** · Manager money rule: read-only and owner-gated; a manager's view still masks fields their permission flags forbid — a decision card is not a backdoor. · **Status:** stands · **Where:** PH-5
- **2026-07-30** · Manager access is narrow: 5 tables widened, about 400 stay owner-only (payroll, banking, pay rates, supplier pricing) as the correct posture; a manager can never escalate to owner. · **Status:** stands (shipped) · **Where:** ACCESS-MODEL-1
- **undated** · Deferred with no clock: split audit rows out of the dual-use decisions table; close the ~29 un-emitted "proposed" sites before benchmarking. · **Status:** open · **Where:** owner-app record
- **2026-08-03** · Idea: Aria available system-wide on the owner's phone (a keyboard-level panel usable in any app); he leans to option E, exposing Aria to the OS assistant (Gemini AppFunctions / Siri App Intents). · **Status:** open (not scoped) · **Where:** memory: owner-app
- **2026-08-22** · Ideas: smartwatch Ask Aria by voice; buy white-label watches, program them and sell an "Aria watch". · **Status:** open (ideas) · **Where:** memory: owner-app

### Displays and multi-screen
- **2026-08-10** · Wants all three multi-screen shapes: customer-facing counter display, kitchen display, Canopy multi-window across monitors. · **Status:** stands · **Where:** memory: canopy
- **2026-08-10** · The pairing-code screen is the natural home for the VerifyCore animation. · **Status:** stands · **Where:** memory: canopy
- **2026-08-10** · Customer display rule: fun content is subordinate to the transaction; if the cashier finalises fast it skips and the screen returns to idle. · **Status:** stands · **Where:** memory: canopy
- **2026-08-10** · Display content is generic, shipped to every business, product-agnostic and not tied to the order; an original Aria mascot, no licensed characters. · **Status:** stands · **Where:** memory: canopy
- **2026-08-10** · Approved format: one recurring original creature travelling through changing real-world places, in a premium style (a luminous porcelain-like being), not the "ugly-cute" direction the research argued for; the journey is continuous, so regulars notice it has moved on. · **Status:** stands (shipped) · **Where:** ARIA-DISPLAY-1
- **2026-08-10** · The existing customer display stays; the owner chooses classic or journey in POS settings and can switch any time. · **Status:** stands (shipped) · **Where:** ARIA-DISPLAY-2B

### Moat
- **2026-07-24** · Wants a real, research-grounded moat: "find a moat and we build that, use every research possible." · **Status:** stands · **Where:** ARIA-MOAT-STRATEGY.md
- **2026-07-24** · First moat action taken: instrument everything now — an append-only business-events record of decisions proposed and resolved and of job outcomes, capture only. · **Status:** stands (shipped) · **Where:** PH-2 Part B
- **2026-07-18** · Finding: the consented, business-owned, privacy-preserving cross-business benchmark is the top long-term defensibility item. · **Status:** stands as a finding · **Where:** 18 Jul deep sweep
- **2026-08-22** · Criterion sharpened: a big moat that is "notable every second, every use of it" — felt in the product, not background defensibility; the local-AI / local-memory passes had not produced one. · **Status:** stands · **Where:** memory: moat
- **2026-12-18** · Wants a new moat on top of the earlier one, because better-resourced competitors are catching up fast. · **Status:** stands · **Where:** memory: moat
- **2026-12-18** · Aria must not depend on third-party agents such as Meta Muse or Grok Bot — "if muse changes something we are also in trouble"; they can only be optional extras. · **Status:** stands · **Where:** memory: moat
- **2026-12-18** · "I like them all": approved four new moats — earned trust (Aria earns the right to act alone per action type from a venue's approval history; money stays with the owner), the Money Found ledger (dollars per approved action against a comparison group), the front door (Aria as the system outside AI agents go through to check stock, book and order) and an independents' network (nearby venues pooling signals / shared loyalty, later). · **Status:** stands · **Where:** memory: moat

### Market and expansion
- **2026-07-16** · Every major market must be checked by real research, not assumed (Petpooja, Square and Toast had been missed before). · **Status:** stands · **Where:** memory: competitive-landscape
- **2026-07-18** · Demanded a live-web check of all the big AI companies and every region, not top-10 lists. · **Status:** stands (done) · **Where:** 18 Jul deep sweep
- **2026-07-29** · HCMNorth flagged as a competitor to track for the TEAM batch, alongside Deputy. · **Status:** stands · **Where:** memory: competitive-landscape
- **2026-07-24** · Adopted the report ranking: New Zealand first, then UK and Ireland; wants the plan improved and the features needed for success identified. · **Status:** stands · **Where:** ARIA-GLOBAL-EXPANSION-PLAN.md
- **undated** · India is a poor early fit and is not being pursued early. · **Status:** stands · **Where:** memory: global-expansion
- **2026-08-17** · Most target businesses are family-owned and family-worked; features should be designed with that in mind. · **Status:** stands · **Where:** memory: family-business-icp
- **2026-08-17** · Standing scope: cafés, restaurants and retail/liquor only; warehouse parked. · **Status:** stands · **Where:** CLAUDE.md standing rules

### Pricing and billing
- **2026-07-27** · Tier matrix founder-approved: starter $297 / $20 AI budget / 1 outlet / 5 staff; growth $597 / $50 / 3 / 15; pro $997 / $120 / unlimited / unlimited. The AI budget is in dollars, not token counts. · **Status:** stands · **Where:** ARIA-SS-BILLING-PLAN.md
- **2026-07-27** · All tiers get the full ecosystem; plans scale by size, not by crippling features. · **Status:** stands · **Where:** ARIA-SS-BILLING-PLAN.md
- **undated** · Capability tiers follow the existing sidebar sections: starter = Overview / Operations / Revenue; growth adds Marketing / Reputation; pro adds Intelligence / Warehouse / Pro tools. · **Status:** stands · **Where:** SS-1
- **undated** · Customer surfaces (loyalty, community) are universal on all tiers — the ecosystem lock-in decision. · **Status:** stands (shipped) · **Where:** SS-1
- **undated** · Over-limit AI policy: soft-warn, never block (warn at 80% and 100%, never interrupt an in-flight Aria action); hard cap or metered overage is Phase 2, after real SS-4 data. · **Status:** stands · **Where:** SS batch
- **undated** · Decision (a) locked: the section tier is the sole entitlement truth; feature flags retire as enforcement; a feature that must be higher-tier moves into a higher-tier section. · **Status:** stands (shipped: five loosens, zero tightens) · **Where:** SS-RECONCILE
- **undated** · Lapsed policy (default, overridable): past-due, cancelled or expired-trial accounts can read their own data and reactivate, with no new AI actions or writes. · **Status:** stands · **Where:** SS-2 / SS-3
- **undated** · SS billing is the batch that must exist before subscription money comes in (the source calls it the "money-in launch gate"): plan registry, Stripe subscriptions, enforcement, metering, portal. · **Status:** stands · **Where:** SS-1 to SS-5
- **2026-08-01** · "SS-3 is blocked on SS-2" because two billing tables disagree. · **Status:** superseded by 2026-08-19 · **Where:** SS batch
- **2026-08-19** · The two billing models are layers, not rivals: the plan field is entitlement-canonical, the subscriptions table is lifecycle-canonical; an unknown price ID must refuse rather than quietly downgrade a payer to starter. · **Status:** stands · **Where:** MS12, docs/aria/BILLING-MODEL.md
- **2026-08-19** · Billing shipped inert: no checkout flow, no enforcement, nothing that moves money, until he creates the Stripe products, prices and endpoint. · **Status:** open (his setup step) · **Where:** RUN-MS12.md

### Payments and money layer
- **undated** · Wants the useful merchant-facing functions of Paytm / PhonePe / UPI inside Aria — "start Paytm in Australia through Aria". · **Status:** stands, narrowed to closed-loop on 2026-09-01 · **Where:** memory: payments-acceptance
- **undated** · Hard constraint: only the parts that need no licence or legal permission; not a Paytm clone. · **Status:** stands · **Where:** memory: payments-acceptance
- **undated** · What drew him: those apps confirm every single transaction to the owner. · **Status:** stands · **Where:** memory: payments-acceptance
- **2026-09-01** · Must include a soundbox that speaks aloud when a payment is received; treat the batch as a killer feature — "money is the main focus of any business". · **Status:** stands · **Where:** memory: payments-acceptance
- **2026-09-01** · "Paytm for Aria" means closed-loop: payments that work only at venues running Aria POS. Locked as CX-PAY inside the CX app; a standalone product was rejected. · **Status:** stands · **Where:** ARIA-PAYTM-STANDALONE-DECISION.md
- **undated** · Hard line accepted: preload balances stay per-venue (gift-card-shaped); one pooled cross-venue balance is licence territory — lawyer first, never a sprint. The wallet may show many balances as one view. · **Status:** stands · **Where:** CX-PAY
- **undated** · Two pull-forwards from the 12 mapped features: chargeback defence, and pocket announce (the owner's phone speaks sales and exceptions off-site). · **Status:** stands · **Where:** aria-money-suite-v2.html
- **2026-09-01** · Combine it as a full Paytm/PhonePe-style app: two surfaces of one closed-loop system — the merchant money suite and a consumer app. · **Status:** stands, re-weighted by the 2 Sep pivot · **Where:** aria-pay-app.html
- **2026-09-02** · Pivot: the main focus was always the owner side — an "Aria bank app" where the owner sees every transaction his bank receives, income and expenses; he accepted that the consumer app lacks a reason to be on a phone. · **Status:** stands · **Where:** memory: payments-acceptance
- **2026-09-02** · Build both owner and user sides; money filters by source (card, online, Aria Pay) and also by outlet; the owner Money view must look like an app, not a dashboard — a Money tab inside the locked owner-app shell. · **Status:** stands · **Where:** aria-money-app.html, aria-money-bank.html
- **2026-09-02** · Consumer install wedge: a café-offered instant discount or cashback at the counter for paying with the app. · **Status:** stands (idea) · **Where:** memory: payments-acceptance

### Marketplace and competitor prices
- **undated** · Triggered by Fresha, whose moat is demand: wants an equivalent for cafés/retail. Thesis: not "find a café" but "find what I want, near me, in stock, right now." · **Status:** stands · **Where:** ARIA-MARKETPLACE-PLAN.md
- **undated** · Barcodes (GTIN) make a bottle the same searchable product in every store, so the beachhead is liquor and convenience; cafés join later through loyalty. · **Status:** stands · **Where:** ARIA-MARKETPLACE-PLAN.md
- **undated** · Hard prerequisite: stock accuracy. Never show a binary "in stock"; show confidence and freshness. · **Status:** stands · **Where:** ARIA-MARKETPLACE-PLAN.md (M-0, M-1)
- **undated** · Eight stages M-0 to M-7; density beats breadth — 10–15 stores in one postcode before a consumer launch; sequenced after the café pilot proves the shift-run and after INV-DECREMENT-FIX. · **Status:** stands · **Where:** ARIA-MARKETPLACE-PLAN.md
- **undated** · Money model: charge only for a genuinely new customer proven by a reservation or order-ahead record; walk-ins are never billed. · **Status:** stands · **Where:** ARIA-MARKETPLACE-PLAN.md (M-5)
- **undated** · Legal guardrails: age gate before any alcohol result; reserve-and-collect only; hard rule — prices flow out to consumers, never sideways to competitors. · **Status:** stands · **Where:** ARIA-MARKETPLACE-PLAN.md
- **2026-07-21** · A multi-restaurant discovery screen is marketplace stage M-3, not a bookings feature; do not build it inside bookings. · **Status:** stands · **Where:** BOOKINGS-UI-SPEC.md
- **2026-07-29** · Wants public retail shelf-price scraping built (the legitimate half of the scraping question), scoped by retail category, not liquor-only. · **Status:** stands · **Where:** memory: marketplace
- **undated** · Competitor price comparison is a "gold feature": for purchasing (Aria searches the sites owners search by hand) and for selling (each product holds other retailers' prices for price-matching, refreshed daily). · **Status:** stands · **Where:** memory: competitor-pricing
- **undated** · It must be automated; manual PDF upload of supplier price lists may exist but must not be relied on. His originating idea: the owner opens competitor sites in tabs inside Canopy and Aria takes over, since the owner's own session is not blocked. · **Status:** stands · **Where:** memory: competitor-pricing

### Franchise and POS ingest
- **2026-12-13** · Build the same-owner shared catalogue first (working name SHARE-1), as the first slice of M177 MENU-1 and M228 FRANCHISE-1; fix Add location's defects first. · **Status:** stands · **Where:** ARIA-FRANCHISE-DECISION.md
- **2026-12-13** · Each store keeps its own product rows, linked to the parent store's with a per-field lock enforced in the database; a store's override is a visible layer over the head-office value, never a fork. · **Status:** stands · **Where:** SHARE-1
- **2026-12-13** · Cross-owner franchise plus royalty stays at M228 until a head office asks and the price rules get a legal check (resale price maintenance). · **Status:** stands · **Where:** M228 FRANCHISE-1
- **2026-08-07** · After PayNuts flyers: explore "you won't have to change your current POS" — connect a third-party POS read-only with all writes in Aria; Square first, run inside Canopy. · **Status:** stands as an extra door (see 2026-11-24) · **Where:** memory: pos-ingest
- **2026-08-10** · His concern with delivery apps is inventory accuracy (uncaptured delivery sales corrupt velocity, reorder suggestions and rosters), not the ordering channel. · **Status:** stands · **Where:** memory: pos-ingest
- **2026-08-10** · The Uber Eats sandbox integration goes last, after other inventory work. · **Status:** stands · **Where:** memory: pos-ingest
- **2026-08-10** · Doshii raised as a possible middleware route to delivery apps. · **Status:** open (not decided) · **Where:** memory: pos-ingest
- **2026-11-24** · Aria's own POS stays primary; ingest is only an extra door; Aria must not change completely or rely on Square. · **Status:** stands (the decision doc is a recommendation, not locked) · **Where:** ARIA-POS-INGEST-DECISION.md

### Connectors and the Aria browser
- **2026-07-16** · The connector model is an owner-facing directory inside Canopy / Ask Aria: the owner browses, adds and authenticates, and their own Aria can use the tool. · **Status:** stands; supersedes "we wire a fixed tool set in" · **Where:** build plan feature #9
- **2026-07-16** · It comes strictly after STORE-1, a real Action Safety Kernel and SHELL-SECURITY-1. · **Status:** stands · **Where:** build plan feature #9
- **2026-07-16** · Security is a persistent connector broker: Aria never talks to a connector directly; requests are checked, the connector runs sandboxed, its answer is validated against real business data, and any write still hits the approval gate. · **Status:** stands; replaces his connect-then-disconnect-per-use idea while keeping its goal · **Where:** SHELL-SECURITY-1
- **2026-07-16** · Read-only and low-risk tool calls run automatically and visibly; anything moving money or customer data needs approval; trust tiers are shown on every connector. · **Status:** stands · **Where:** memory: connector-architecture
- **2026-07-16** · Keep the active tool set small (3–6 servers) using tool search and lazy loading rather than loading every tool. · **Status:** stands · **Where:** memory: connector-architecture
- **2026-07-16** · Risk cut at his request: scraping connectors (Apify/Octoparse) cut; no self-added community connectors at launch, only Canopy-vetted ones; Zapier moved to advanced/later. · **Status:** stands (scraping stance later softened — see chains) · **Where:** memory: connector-architecture
- **2026-07-16** · First connector wave mixes hard-but-essential with easy: Xero, Gmail/Drive, Weather. · **Status:** stands · **Where:** STORE-1
- **2026-08-01** · Wants a Comet-style "Aria browser" inside Canopy: the owner opens their apps (MYOB, Xero) and Aria reads everything, including emails. · **Status:** open (idea, not scoped) · **Where:** memory: connector-architecture

### Voice, avatar, gesture, UI references
- **undated** · Voice: the Kokoro-js voice pipeline is proven; if the avatar gate fails, ship orb mode (animated voice orb, avatar behind a settings flag). · **Status:** stands (avatar style still open) · **Where:** voice-avatar record (May–June 2026)
- **2026-08-04** · Ambition: Aria should be the assistant — the owner's own Siri — not an integration into Siri. · **Status:** open (Claude's research verdict that day was "closed"; no reply from him is recorded) · **Where:** memory: voice-avatar
- **2026-08-16** · Wants camera-based hand-gesture control (gestures in the air, not touch); explicitly no holograms. · **Status:** stands · **Where:** memory: gesture-ui
- **2026-08-16** · The MediaPipe hand-tracking mockup "worked really good"; the earlier skin-blob tracker was rejected. · **Status:** stands · **Where:** aria-gesture-lab.html
- **undated** · Wants it "completely like a sci-fi movie", marketable as first-of-its-kind and really useful to owners; commissioned a research pass; the bar for novelty is Huawei's gesture drag-and-drop between phones. · **Status:** stands · **Where:** memory: gesture-ui
- **undated** · Rejected air-signature for delivery receiving ("why would I sign on my own system to receive a delivery delivered by another company?"); AIRDECK v1 judged too basic — no working hand zoom, skeleton overlay "feels like veins". · **Status:** stands · **Where:** AIRDECK v1
- **2026-12-17** · Softhour Planner reel: use that UI style and its animations in Aria — take the system, not their art (scene header that is the data, tiles that reward on tap, drag inputs with live wording, a day timeline strip); protected animation files untouched. · **Status:** stands, bar raised the same day · **Where:** PHASE AN
- **2026-12-17** · A flat Softhour-style mockup was "so basic"; two more reels set the bar — a dark "Advanced Dashboard" command centre and an aurora-light sign-in where the glass card forms out of light. · **Status:** stands · **Where:** memory: aria-ui-references
- **2026-12-18** · Likes the Grok Bot UI ("an interactive kind of bot") and called Grok's Build feature "beautiful and advanced". · **Status:** stands (reference) · **Where:** memory: aria-ui-references

### Owner life (My Life / Life OS)
- **2026-07-12** · Aria keeps the business dashboard plus one owner-only dashboard bridging personal and business life; the two talk (business shows profit/runway needs, personal shows what is actually spendable). · **Status:** stands · **Where:** OWNER-LIFE-1..4 (thesis §17)
- **undated** · Aria tracks outside prices for life intents (flights, trips, parties) and plans them with business context; guardrails: no licensed financial advice, and the personal store is owner-keyed and never pooled. · **Status:** stands · **Where:** ARIA-COMPETITIVE-THESIS-2026.md
- **undated** · Schedule-first: the owner's personal schedule is the hard constraint; Aria runs the business around protected personal time; time is gated like money. · **Status:** stands · **Where:** OWNER-LIFE-5/6
- **undated** · The life layer is a need, not a nice-to-have: accepted the six-pillar Owner OS spec (pay-yourself-first, sick-day continuity pack, licence wall, dual-ledger life projects, energy/burnout ledger, exit horizon), continuity and licence wall first. · **Status:** stands · **Where:** OL-7..12 (thesis §18)
- **undated** · Accepted the "Aria Life OS" architecture with the business platform as its flagship app; sequencing unchanged (business funds it, owner-first). · **Status:** sequencing superseded by 2026-09-13 (Life OS is the frame, not a later layer) · **Where:** thesis §19

### Adjacent ideas
- **2026-08-29** · Hiring agent: asked whether Aria could video-interview, scan resumes and shortlist; a decision doc exists, placed in batch 7 (TEAM, last). · **Status:** open (its re-check date, 30 Sep 2026, has passed) · **Where:** ARIA-HIRING-AGENT-DECISION.md
- **2026-08-17** · Fitness-coaching platform (one system replacing MyFitnessPal, Skool and Google Sheets): a completely separate product, not a Canopy vertical. · **Status:** open (idea) · **Where:** memory: coach-platform
- **undated** · A separate inventory-only app built with Codex, with a Canva/Figma-style store layout builder; considering open-source repos as read-only references. · **Status:** stands (separate from Aria) · **Where:** memory: codex-inventory-app

### Recorded in these files, owned by other sections
- **2026-07-21** · Bookings UI: one shared booking flow mounted twice (CX tab and the standalone booking link); a slot grid, not a time stepper. · **Status:** stands · **Where:** BOOKINGS-UI-SPEC.md
- **2026-07-21** · Table selection is not deferred: owner-controlled per business (auto-assign / pick an area / pick a table), falling back to auto-assign when no tables exist. · **Status:** stands; supersedes "table selection deferred"; it later regressed and needs restoring · **Where:** BOOKINGS-MOCKUP-MATCH
- **2026-08-17** · Stock counts: every count-driven change is attributed; approval is by size, not role — 5 units or 10% of book stock, with no dollar threshold until costs exist. · **Status:** stands · **Where:** INV-BASELINE-1
- **2026-07-21** · No backfill of historical stock movements; forward-only. · **Status:** stands · **Where:** INV-DECREMENT-FIX
- **2026-07-20** · Will not pay for GitHub Actions unless it actually blocks the project; enforcement must be free. · **Status:** stands (on 2026-08-17 Actions was found not to be billing-blocked) · **Where:** CI-FIX-1

### Proposed, unanswered (not decisions)
- Embedded finance as the core moat (payments first, then capital, then payroll/insurance/banking) with a data flywheel and compliance packs — Claude's research conclusion in ARIA-MOAT-STRATEGY.md. No stated acceptance, though his 18 Dec request for a new moat "on top of" the earlier one treats it as the base.
- "Become the payment rail" as an explicit roadmap epic, and benchmarking at a minimum cohort with privacy protections (ARIA-MOAT-STRATEGY.md).
- Plan A (inventory-first) vs Plan B (money-wedge-first), Claude's read "B, after the decrement fix", and Plan B's kill triggers and benchmarks. The doc was written by Claude in another chat; no founder pick is recorded.
- 10 owner demand conversations before the chosen batch ships; pain-keyword marketing; ROUTINE-LEARN-1 (Aria learns the owner's routine and offers gated automation).
- Verify MONEY-2's debt-collection and credit-licence claims against ASIC guidance or real legal advice before building it.
- Voice verdict of 4 Aug: don't chase the assistant role; voice is an input method for narrow tasks.
- Per-country feature candidates (16 Jul): regional-language voice ordering, pluggable compliance packs, local delivery connectors, WhatsApp-first, agent-readable public pages — "candidates, not yet decided".
- The POS-ingest recommendation (ARIA-POS-INGEST-DECISION.md) — "not locked".
- The 10 open Canopy design gaps (reversibility matrix, machine-off execution, permission matrix, offline conflict model, broker contradiction rule, empty-business onboarding, support surface, cost governance, update safety, data export).
- An animated owner "Today" screen mockup in the Softhour style — offered, no answer recorded.

### Superseded chains
- **Agent face:** visible roster of about 6 agents → one manager agent with domain modes (28 Jul). One face stands.
- **Autonomy:** uniform propose-approve → act-within-boundaries (28 Jul) → walked back, propose-approve stands with a reversibility test (29 Jul) → "when asked, do everything; gate money and what leaves the owner's control" (13 Sep) → zero back-and-forth (17 Sep). The 17 Sep rule stands, on the 29 Jul base.
- **Mods / OS:** Aria-authored tweaks → one-tap store of ready-made tweaks → mods change the OS shell → "best OS for everything" → "I don't need anything else", must not feel like a computer → venue view as one of several modes → composed-at-runtime test (14 Oct). The 14 Oct test stands; the modes design is provisional.
- **Phone:** run the whole business including the till → till excluded (24 Jul) → locked owner app. An older sequencing line putting the phone app after the billing gates and the inventory batch was overtaken: PH-1 to PH-5 are recorded as shipped.
- **Build feature (18 Dec):** small tools used inside Aria only → real end-to-end apps the owner downloads to a home screen, built inside each Canopy by its own Aria Bot.
- **Main Aria:** short list of automatic technical fixes (Claude's suggestion) → nothing automatic, every action through his gate.
- **Connectors:** "we wire tools in" → owner self-serve directory; connect/disconnect per use → persistent broker; SMS in the undo tier → never undo-tier.
- **Scraping:** scraping connectors cut (16 Jul) → public retail shelf-price scraping wanted (29 Jul) and automated competitor prices a "gold feature".
- **Payments:** Paytm-style features in Aria → closed-loop CX-PAY, standalone rejected (1 Sep) → two-surface app (1 Sep) → owner-side "Aria bank app" as the main focus, both sides built (2 Sep).
- **Billing:** feature flags as enforcement → section tier is the sole truth; "SS-3 blocked on SS-2" (1 Aug) → layers, not rivals (19 Aug).
- **Life layer:** later layer, "sequencing unchanged" (Jul) → the frame of the JARVIS work (13 Sep).
- **Assistant route:** lean to the OS-assistant route (3 Aug) → "Aria should be the assistant" (4 Aug) → watch idea back on the OS-assistant route (22 Aug). Not settled.
- **Customer display:** one transport, two presentations → journey is a background mode of the existing display (DISPLAY-2B).

### Waiting on the founder
- Plan A or Plan B, and whether the 10 owner conversations happen first.
- The five open JARVIS calls (13 Sep): avatar style (24 Aug VRM ruling vs the 2.5D person he asked for); whether "never writes code" becomes "orchestrates hosted tools, never authors or executes code"; human-present-only browsing; which wedge runs first (life or business); AU data residency by self-hosting in Sydney.
- The film's "build a playable game" beat against the "Aria never writes code" ruling — and how the 18 Dec build feature squares with it.
- Build feature: how it reaches Lovable-grade polish, and the serious test that must pass before the claim is made.
- Canopy OS / owner modes: the final design after the research he asked for (12 Oct).
- Franchise: whether each added store is its own subscription or covered by the parent's plan (decision doc re-check date 13 Mar 2027).
- POS ingest: whether it becomes a real batch, how it sits with the payments-rail idea, whether the shift object survives when Aria doesn't own the till, and Doshii.
- Billing setup that only he can do: Stripe products, prices and webhook endpoint (RUN-MS12.md); the push-notification keypair (PH-4).
- Autonomy edge: whether roster/hours and customer contact (gated on 28 Jul) stay gated under the 17 Sep rule, which names only money and "anything leaving the owner's control".
- Competitor price comparison for merchants against the marketplace hard rule that prices never flow sideways to competitors.
- Phone ideas not yet scoped: Aria anywhere on the phone (option E), the watch, the Aria browser; plus the open item of what Canopy shows at the counter when the owner acts from the phone.
- Hiring agent: the 30 Sep 2026 re-check has not been recorded as done.
- The undo-window reversibility matrix and the other open design gaps, each needing a design sprint before its build.

---

## 3. Product modules

Legend: dated bullets are founder decisions (memory lines tagged [stated]). "State:" bullets are facts the sources record about what is built. "Proposed, unanswered:" bullets have no recorded answer. A line with no date of its own is written "undated", with the nearest dated line of the same file in brackets. Sprint ids and marks come from PHASES B, F, G, I, L and P of `docs/aria/ARIA-MEGA-SPRINT-INDEX.md`: ✅ done · ⏸ parked (the index's own key words it "blocked on a founder action") · ○ not started. No row inside those six phases is marked ✅. Customer ids, order numbers, commit hashes and project identifiers are left out on purpose.

### POS
- **2026-08-26** · Aria's own POS "is the main money tool in our SaaS" and must have "no loose strings, no gaps" · **Status:** stands · **Where:** pos-integrity memory; ARIA-POS-INTEGRITY-1.md
- **undated (near 2026-08-26)** · Open-source POS repos are to be studied and compared against Aria's POS to find what is missing · **Status:** stands; no result recorded in the files read · **Where:** pos-integrity memory
- **undated (near 2026-08-26)** · POS work runs in the commissioned order: POS-INTEGRITY-1 (the sale write path records how money arrived) → POS-DRIFT-1 (dead twin tables) → POS-OFFLINE-1 → POS-HARDWARE-1 · **Status:** stands · **Where:** ARIA-POS-INTEGRITY-1.md; M65, M61/M62, M66
- State: The gap figures in ARIA-POS-INTEGRITY-1.md are dated live query results; the memory file says to re-query before repeating any of them.
- State: Two POS paths used to skip the stock ledger (layby completion, sales-history void); both were fixed in INV-DECREMENT-VERIFY. Till scanning of customers is recorded under Loyalty.
- State: Phase B has no row for POS-INTEGRITY-1 and marks M61 POS-OFFLINE-1a ○, but a run table later in the same index (outside the phases read, seen only through a mark search) lists POS-INTEGRITY-1 and POS-OFFLINE-1a as shipped. Unresolved inside the plan file.
- State today (per sources): Sprint doc for POS-INTEGRITY-1 written. In Phase B, M56a POS-LINE-NO, M56-2 POS-IDEM-1, M57 POS-ATOMIC-1, M58 EJ-1, M59 EJ-2, M62 POS-OFFLINE-1, M63 CHAOS-1, M65 POS-DRIFT-1 and M66 POS-HARDWARE-1 are ○; M60 OFFLINE-SPINE-0 is ⏸. In Phase F, M95 ANNOUNCE-1, M105 LAYBY-1, M106 RETURN-1, M107 PRICE-1 and M108-2 PROMO-1 are ○.

### Inventory
- **undated (near 2026-06)** · Inventory is a 12-sprint build · **Status:** stands · **Where:** INV-1 … INV-12
- **2026-07-29** · No backfill of old stock movements: April–June sales predate the movement code, replaying them would be "fiction", so fix-forward only · **Status:** stands (recorded as locked) · **Where:** INV-DECREMENT-VERIFY
- **2026-07-29** · Scope is verification-first: fix the one real gap, add a coverage query and a seeded end-to-end proof; not a full rebuild of working, constraint-protected code · **Status:** stands · **Where:** INV-DECREMENT-VERIFY
- **2026-07-29** · Vercel is on the paid plan, so the old cap of 22 functions and the daily-only cron rule no longer apply and must stop being written into prompts · **Status:** stands · **Where:** inventory memory
- **undated (near 2026-08-17)** · INV-COST-1 is not a data-entry sprint; the gap is cost provenance (catalogue figure versus verified purchase cost from supplier invoices) plus the 2 products with no cost · **Status:** stands · **Where:** INV-COST-1
- **undated (near 2026-08-17)** · Stock-count variance stays quantity-based in v1, and the stated reason must be "recorded costs are catalogue estimates, not verified purchase costs", never "costs have not been entered" · **Status:** stands; the word "estimates" was overtaken on 2026-08-19 (costs found to be back-calculated) · **Where:** count-policy.ts
- **undated (near 2026-08-18)** · On units of measure correctness is the bar — "we need this right" (not a timing statement); stock is stored in base units so a pack-size change cannot rewrite stock or cost · **Status:** stands; built in MS11 · **Where:** INV-UOM-1 (M116)
- **2026-08-19** · The cost resolver must consult a recorded transaction (purchase-order unit cost) before the catalogue figure, and the provenance tier must show wherever a cost-derived figure appears · **Status:** stands; resolver shipped in MS9, migration unfinished · **Where:** INV-COST-2 (M112)
- **undated (near 2026-08-19)** · A cost that looks derived from price is detected and disclosed with a fix route; nothing is auto-corrected · **Status:** stands · **Where:** MS9
- **undated (near 2026-08-19)** · Par is inferred from sales velocity; a never-sold product has no par, which is different from a par of zero · **Status:** stands · **Where:** MS9; M117 INV-PAR-1
- **undated (near 2026-08-19)** · A canon-rail guard comes first, then the remaining direct cost reads are migrated in batches · **Status:** stands; guard shipped in MS10 · **Where:** MS10; M112
- **2026-08-19** · Purchase-order drafts can be created but cannot send: one draft per supplier group, and items with no supplier are reported, not dropped · **Status:** stands · **Where:** MS10
- **2026-08-19** · The dead "Order N" button is wired, not removed — as one "Draft purchase orders" button grouped by supplier · **Status:** stands; replaces MS9's choice to leave it dead · **Where:** MS10
- **2026-08-19** · closure, page-insight and reports.ts keep reading stored cost on purpose, because historical snapshots are the correct source there · **Status:** stands · **Where:** MS11
- **2026-08-19** · Pack-size changes are forward-only and opt-in: Shopfront's per-outlet grid is kept but its default is inverted (nothing pre-ticked, no write without an explicit apply) · **Status:** stands · **Where:** MS11
- **2026-08-19** · Unit conversion refuses rather than guesses when pack data is missing — never a default of 1, never inferred from a name like "24pk" · **Status:** stands · **Where:** MS11 (uom.ts)
- State: 3 of 12 sprints done plus a full Pipel reskin (June 2026): INV-1 manifest + scan, INV-2 movement ledger, INV-3 13 reports. INV-4→12 not built. INV-1 loose ends: add-to-catalogue form, per-outlet locate on staff scan.
- State: The stock decrement had already shipped before the 29 Jul pre-flight; double-decrement is blocked by unique constraints; recipe ingredient depletion exists. INV-DECREMENT-VERIFY fixed two bypasses and left three paths alone on purpose (splits, Lightspeed/Square imports, refund with no line to reverse).
- State: "0 of 74 products have cost" was false (corrected 2026-08-17: 72 of 74 carry a cost). On 2026-08-19 those costs were found fabricated — cost = price × 0.4 on 72 of 76 active costed products — so margin read as exactly 60% storewide and the low-margin detector could never fire.
- State: MS8 fixed two features that had never worked (the low-margin detector; the resolver's purchase-order tier read an empty table). MS9, MS10 and MS11 shipped. Files still reading cost directly: 53 after MS9 → 48 after MS10 → 42 after MS11, so some surfaces still quote the fabricated ~60% margin.
- State: Owner banner shipped in MS11 — 72 of 72 costed Sip products derived from price, plus 2 with no cost, counted live. Bundles with an unknown-cost member are refused a price.
- State: No real pack data exists (all 106 rows have a pack quantity of 1 and no purchase unit). CSV import still writes the tombstoned pack columns.
- State: Reference inputs he supplied — Coles MATE handheld screenshots (2026-07-19) and the "Future Store Inventory — FSI Phase 3" poster; the Shopfront / Thirsty Camel "Case Quantity Adjustments" screen (2026-08-18). Square + MarketMan are live in AU at AUD $149/month, which he reads as validating the category.
- State today (per sources): Built — INV-1, INV-2, INV-3, INV-DECREMENT-VERIFY, MS8–MS11 (cost resolver and tiers, guard, purchase-order drafts, base-unit model). Phase G rows M112–M130 are all ○, including M112 INV-COST-2 (42 files left), M116 INV-UOM-1 (finishing), M119 INV-STAFF-APP, M122 INVOICE-OCR-1, M126 INV-FORECAST-1.

### Loyalty
- **2026-08-11** · A customer created at the till gets a loyalty identity through the same code as public enrolment, so the two paths cannot drift; a name-only customer gets none (a made-up key would make the row unmatchable later) · **Status:** stands · **Where:** ARIA-LOYALTY-FIX-1 (link-identity.ts)
- **2026-08-11** · Point balances are reconciled to the ledger, not blanket-zeroed, with a reversible backup · **Status:** stands · **Where:** ARIA-LOYALTY-FIX-1
- **2026-08-11** · The ledger drift check lives in the existing daily points-expiry job (the one job that deletes points), looks in both directions, and reports residue rather than hiding it · **Status:** stands · **Where:** ARIA-LOYALTY-FIX-1
- **2026-08-11** · Engine default rule: on by default if it only reacts to something the customer did, off if it initiates contact or takes money — so referrals and challenges default on, while birthday, win-back and preload stay off · **Status:** stands · **Where:** ARIA-LOYALTY-FIX-1 §4; ARIA-LOYALTY-FIX-2
- **2026-08-11** · One phone-normalising algorithm; storage keeps the raw number so a bad number stays obviously bad, and sending refuses it locally · **Status:** stands; closes the fix specified in June 2026 (canonical +61 helper + partial unique index) · **Where:** ARIA-PHONE-NORMALISE-1
- **2026-08-12** · A customer is attached at the till by scanning their 10-digit code with the product scanner (1 physical action, 0 screen taps); the customer-display QR idea was ruled out · **Status:** stands · **Where:** ARIA-ATTACH-CUSTOMER-1
- **2026-08-12** · Scan order: a local product match wins, then a 10-digit code is tried as a customer, then the global product lookup — so a real 10-digit product barcode keeps working · **Status:** stands · **Where:** scan-route.ts
- **2026-08-12** · A second, different customer code prompts Replace/Keep; silent replace was rejected (points land on a stranger and neither party finds out), and so was ignoring it · **Status:** stands · **Where:** ARIA-ATTACH-CUSTOMER-1
- **2026-08-12** · Camera scanning for a tablet-only till is out of scope for now · **Status:** stands (deferred) · **Where:** ARIA-ATTACH-CUSTOMER-1
- **2026-08-17** · A link that hits an identity already held by another customer returns "identity_taken" instead of success; the public enrol route keeps its response unchanged on purpose, so it cannot be used to test who is enrolled · **Status:** stands · **Where:** ARIA-LOYALTY-CLOSEOUT-1
- **2026-08-17** · Customer merge runs as one atomic database transaction with the audit row inside it, and clears the merged-away customer's Square id in the same step · **Status:** stands · **Where:** ARIA-MERGE-FIX-1
- State: Audit verdict (2026-08-10): "Nine of ten engines work and have never been handed a customer." All 10 earn paths have code; five are switched off in config.
- State: Loyalty history was seeded — 13,785 points sat on customers while the ledger held 9. The till earn path first fired in production on 2026-08-12 (a $6.00 sale earned 6 points). Earning depends on the sale carrying a customer, not on a loyalty identity.
- State: Menu sign-in dead end fixed 2026-08-10 (the cart now survives sign-in); untested end to end.
- State: Scan path proven end to end on 2026-08-14; the scanner-buffer timing was fixed the same day; a diagnostic log was left in on purpose until a real scan is seen landing.
- State: The feature is correct but unreachable today — 0 scanners registered and no product carries a barcode.
- State: Identity backfill script is committed but NOT executed (expected: 42 linked · 6 skipped · 41 identities). The 6 skipped customers have unusable phone numbers; if one self-enrols later a second, invisible customer row is created and there is no repair path.
- State: The merge route had never run and has no callers, so its bug was latent. 14 of 22 customer-table writes discarded their error; 12 remain.
- State: Only the default changed — 0 of 5 existing businesses have referrals or challenges switched on.
- Proposed, unanswered: the fix order for the 12 remaining silent writes (the balance update first, because it is money); routing the second, product-only scanner path through the same scan order (registering a handheld scanner would otherwise switch customer scanning off); the enrol lookup's missing deleted-row filter (source: "Live, left alone").
- State today (per sources): Built — ARIA-LOYALTY-FIX-1, FIX-2, PHONE-NORMALISE-1, ATTACH-CUSTOMER-1, CLOSEOUT-1, MERGE-FIX-1 (all Aug 2026). Not run — the identity backfill. Not started — M93b PAY-PRELOAD-LINE ○.

### Bookings
- No founder decision about bookings appears in the ten memory files read; everything below is index status.
- State: Bookings is one of the engines mapped into the Aria Connect inbox (aria-connect memory).
- State today (per sources): M197 BOOK-TABLE-RESTORE ○ (table selection regressed after being verified working) · M198 BOOK-DEPOSITS ○ · M199 BOOK-WAITLIST ○ · M200 BOOK-UPSELL ○ · M68 READ-CONSISTENCY-1 ○ (stale reads on booking availability and table mode).

### Customer app and community
- **undated (near 2026-07-02)** · The customer app is an installable PWA per business slug at /app/[slug], never a native app per café (Apple 4.3 rejects white-label) · **Status:** stands (summary line, no [stated] tag) · **Where:** CX-APP
- **2026-07-02** · CX app design locked after 4 Higgsfield mockup iterations; it builds after ordering + payment · **Status:** stands (summary line, no [stated] tag) · **Where:** CX-APP
- **undated (near 2026-07-02)** · Design system is Pipel: cream #f3efe4, lime #d9f54e, Cormorant italic + Outfit, screens pixel-matched to the Higgsfield reference frames · **Status:** stands · **Where:** CX-APP
- **undated (near 2026-07-02)** · Screens: business-first offers-led home, food-forward menu, visual prize-shelf rewards, black wallet card with barcode · **Status:** stands · **Where:** CX-APP
- **undated (near 2026-07-02)** · Four sprints: CX-APP-1 hub shell, CX-APP-2 dynamic PWA manifest per slug, CX-APP-3 wallet/barcode + rewards shelf, CX-APP-4 locations + outlet context · **Status:** stands · **Where:** CX-APP-1 … CX-APP-4
- **undated (near 2026-07-02)** · The loyalty code is a numeric 10-digit short code, shown as a QR on the card face with tap-to-enlarge · **Status:** open — a revert to a wide 1D barcode strip (QR only in the fullscreen view) is specced but not confirmed in the repo · **Where:** CX-APP-3
- **undated (near 2026-07-02)** · Positioning: Per Diem is the category leader and is Square-locked, which is Aria's wedge; Starbucks drivers locked as loyalty #1, scan-and-pay #2, order-ahead #3, preload as the hidden engine · **Status:** stands · **Where:** cx-app memory
- **2026-07 (no day)** · Gamification borrows Skool's mechanics (levels, leaderboards, classroom, discovery, daily hook); Aria's edge is gamifying real purchases from loyalty/POS data · **Status:** stands · **Where:** CX-GAME
- **2026-07-23** · Locked as 2 pastes, not 5 sprints: CX-GAME-LEAN (display only, no reward issuance), then CX-GAME-2 (level-up and top-3 rewards, idempotent) · **Status:** stands; both shipped 2026-07-23 · **Where:** ARIA-CX-GAME-PLAN.md
- **undated (near 2026-07-23)** · Deferred to later batches: level-gated "Behind the Counter" content, a discover rail (needs more than 1 live community), and a push digest (after Block 28 NN) · **Status:** stands · **Where:** CX-GAME-3, CX-GAME-4
- **2026-07-23** · Leaderboard weights: visits×15, points×0.1, challenges×30, referrals×50 · **Status:** stands · **Where:** CX-GAME-LEAN
- **2026-07-23** · Level and leaderboard awards are keyed on the loyalty identity; one customer counts once even with several linked devices · **Status:** stands · **Where:** CX-GAME-2; dedupe sweep 2026-07-24
- **undated (near 2026-07-23)** · The community theme follows the locked theme.ts (Inter), not Cormorant/Outfit · **Status:** stands in memory; index row M193 says otherwise · **Where:** cx-gamification memory
- **2026-07-24** · He found the community "useless and complex to understand" next to Skool; the fix is a comprehension layer, not more features · **Status:** stands; shipped · **Where:** CX-CLARITY-1
- **2026-07-25** · Community URLs use business slugs with 308 redirects from the old UUID routes, and entry is café-first · **Status:** stands; shipped · **Where:** CX-CLARITY-1
- **2026-07 (no day)** · Aria Connect is a Snapchat-style layer — ephemeral snaps, stories and streaks — between a business and each customer · **Status:** stands as design (summary line, no [stated] tag) · **Where:** aria-connect memory
- **undated (near 2026-07)** · Connect's creation pipeline defaults to free tools (MediaPipe, WebGL LUTs, CC0 music, Remotion); Higgsfield is a plan-included quota · **Status:** stands · **Where:** aria-connect memory
- **undated (near 2026-07)** · Existing engines (KDS status, earn-on-sale, bookings, inventory expiry) feed the Connect inbox through an event-to-message map · **Status:** stands · **Where:** aria-connect memory
- **undated (near 2026-07)** · Sequencing locked: Connect builds after ordering → payment → CX-APP · **Status:** stands · **Where:** aria-connect memory
- **2026-06 (no day)** · Community mockup built to Instagram-level polish with POS-signal chips on every surface (busy-now, fresh-batch, live order rate), and three decision gates set: CX-D1 identity model, CX-D2 live scope, CX-D3 cold start · **Status:** stands; the gate answers are not recorded in the files read · **Where:** M194 CX-D2, M195 CX-D3
- State: All four main CX screens (home, menu, rewards, wallet) are built and pixel-matched; customer sign-in shipped (one-time codes, sessions, httpOnly cookies).
- State: CX-GAME-LEAN, CX-GAME-2, the digest fix and CX-CLARITY-1 all shipped; the full path was proven on live Sip data (earn → link → level → leaderboard → awards → digest); batch closed 2026-07-25.
- State: Community tables exist but are cold (0 business follows, 0 live streams ever); community posts are business-authored only. 7 Connect screens exist as Higgsfield mockups; Connect has no sprint row in the phases read.
- State: Index row M93c says "Tap to Pay, NOT QR" for taking cards, while the memory positioning ranks scan-and-pay #2 and M97 CX-PAY-1 keeps scan & pay. The sources do not reconcile these.
- State today (per sources): Built — four CX screens, customer sign-in, CX-GAME batch, CX-CLARITY-1. Index marks M193 CX-UI-POLISH, M194 CX-D2, M195 CX-D3, M196 CX-GAME and M97 CX-PAY-1 through M98 CX-PAY-WEDGE all ○ (M196 conflicts with memory, which records CX-GAME shipped).

### Ordering
- **undated (near 2026-07)** · Ordering follows ARIA-ORDERING-FLOW-PLAN.md: an 8-screen journey, a data model extending pos_sales, 13 sprints across 5 phases · **Status:** stands · **Where:** ARIA-ORDERING-FLOW-PLAN.md
- **undated (near 2026-07)** · Four owned-stack hooks: paid orders decrement inventory; guests are loyalty members who can pay from a preloaded wallet; online orders appear in the existing POS/KDS; background removal makes owner photos look polished · **Status:** stands · **Where:** ARIA-ORDERING-FLOW-PLAN.md
- **2026-07 (no day)** · 3D visual system locked: 360° real-frame spins from Higgsfield turntable videos, cut to 24 transparent WebP frames and shown in Spin360Viewer — after AI GLB scans (Tripo) failed and procedural three.js was rejected · **Status:** stands · **Where:** ORD-3D
- **2026-07 (no day)** · Opaque drinks sit on #fafafa with background removal, transparent-vessel drinks on #c8c8c4 with none; a 10-spin set covers all 29 Sip drinks · **Status:** stands · **Where:** ORD-3D
- **2026-07 (no day)** · Liquor visuals use 12 generic blank bottle shapes with a label overlay on the front arc — uploaded art only, never AI · **Status:** stands · **Where:** ORD-3D
- **2026-07 (no day)** · The order-tracking page must be light #fafafa per frame 6 · **Status:** open (reported dark) · **Where:** ORD-3D-6
- **2026-07 (no day)** · ORD-3D-7 is queued next: dietary badges, allergy disclaimer, descriptions · **Status:** open (queued) · **Where:** ORD-3D-7
- **2026-06 (no day)** · The phone-number bug (two customer rows for one number, split points) is fixed with a canonical +61 helper, a partial unique index and membership linking always called · **Status:** stands; closed by ARIA-PHONE-NORMALISE-1 (2026-08-11) · **Where:** ordering-3d memory
- State: Shipped in Batch 29 (July 2026) — ORD-3D-3b (modifiers, either-or pills, quantity steppers, layout modes), ORD-3D-5 live-verified, ORD-3D-6 (public order tracking with 5-second polling, owner queue at /pos/online-orders, status texts by ClickSend with Resend fallback).
- State: Lane B — 9 GLBs parked, a 3-layer archetype plan, coffee ingest pending.
- State: A June 2026 line says a $20 online order produced a sale row and a +20-point earn row; the 2026-08-10 loyalty audit says the earn path had never fired in production. Unresolved.
- State today (per sources): Built — ORD-3D-3b, ORD-3D-5, ORD-3D-6. Queued — ORD-3D-7. Index marks M201 ORD-3D ○ (does not reflect the shipped sprints) and M97c CX-PAY-ORDER ○.

### Reports
- **2026-07-27** · One report model (report = report_key + filters + group_by + format) on three surfaces: Ask Aria emits, the /dashboard/reports page runs, the scheduler repeats; the shared catalogue and consistent filter bar are the product · **Status:** stands · **Where:** ARIA-REPORTS-CENTER-PLAN.md; M265
- **undated (near 2026-07-27)** · Scope covers financial/sales and cross-domain (inventory, loyalty, staff, customers); inventory reports reference inventory's existing 10-report library through one shared registry, never duplicate it · **Status:** stands · **Where:** M269 REPORTS-CROSS
- **undated (near 2026-07-27)** · All channels, because email alone is not enough for the owner: Resend email, owner phone app, WhatsApp (consent-gated, reusing the loyalty provider, no Twilio), ClickSend SMS; degrade cleanly to email and keep a delivery log · **Status:** stands · **Where:** M267 REPORTS-CHANNELS
- **undated (near 2026-07-27)** · Reuse what exists: aria_scheduled_reports, the daily cron, PDF and Resend · **Status:** stands · **Where:** ARIA-REPORTS-CENTER-PLAN.md
- **undated (near 2026-07-27)** · Five phases: P1 REPORTS-CORE → P2 SCHEDULER-UI (email) → P3 CHANNELS (waits on the WhatsApp provider and push) → P4 ARIA-EMIT → P5 cross-domain fill; sequenced after loyalty → SECURITY → billing → onboarding · **Status:** stands · **Where:** M265–M269
- Proposed, unanswered: fold FIN/BAS #21 and Weekly BI #26 into REPORTS-CORE (recommended yes; the M265 row already assumes it); nav at /dashboard/reports or /pos/reports; Excel later or CSV/PDF only in v1.
- State today (per sources): The engine is largely built (scheduled-reports table, daily cron, PDF, Resend email through the canonical sender); the scheduler has no UI and no extra channels. M265–M269 are all ○.

### Team and Team Space
- **2026-09-01** · Replace the staff WhatsApp group inside Aria's team management: group chat plus polls, decision polls and "fun" features, because work should also be enjoyable · **Status:** stands · **Where:** ARIA-TEAM-SPACE-DECISION.md; TS-1, TS-2, TS-3
- **undated (near 2026-09-01)** · Pack it into as few sprints as possible with the backend wired end to end · **Status:** stands · **Where:** ARIA-TEAMSPACE-BUILD-PLAN.md
- **undated (near 2026-09-01)** · Live per-message translation is the piece he is most interested in (multilingual café teams) · **Status:** stands · **Where:** M151 TS-TRANSLATE
- **undated (near 2026-09-01)** · Build approved, and the go given on the schema · **Status:** stands; schema applied · **Where:** TS-1 phase 1
- **undated (near 2026-09-01)** · Deliberately not built: crowd-reported shelf truth (belongs to the parked marketplace) and a manager log book (7shifts ships that) · **Status:** stands · **Where:** team-space memory, "Locked direction"
- State (2026-09-01): TS-1 phase 1 is applied to the production database — 4 migrations, 8 new team tables with row-level security, an anonymised weekly mood view (k ≥ 4), and 'staff' added as an event actor. Proof data was torn down.
- State: Remaining — TS-1 phases 2–5 (expiry sweep, poll engine, execution binding, labels + supersede), the TS-2 surface, the TS-3 human layer. staff_shifts has 0 rows, so quiet hours run on a business-hours fallback.
- State today (per sources): Built — TS-1 phase 1 schema only. Not started — M147 TS-DEFECT-1, M148 TS-1-REST, M149 TS-2, M150 TS-3, M150b WHATSAPP-BSP, M151 TS-TRANSLATE, M152–M164 and M166–M169b, all ○. Parked — M165 AWARD-1 ⏸ (build vs integrate).

### Studio and reels
- **2026-08-19** · He shared Meta AI's in-camera photo restyle picker and asked whether Aria can build it "like a pro" · **Status:** open (research and plan requested; no result recorded) · **Where:** aria-studio memory
- **undated (near 2026-08-19)** · "Product Looks" must look and feel like a standalone separate product while living inside Aria — not a basic mockup — with proper research and a real plan behind it · **Status:** stands · **Where:** M207 LOOKS-1
- **2026-08-19** · Product Looks must not be limited to POS products; it has to cover other subjects the business photographs · **Status:** stands; corrects the v2 mockup, which came back POS-product-only · **Where:** M207 LOOKS-1
- State: Aria Studio (image editor + Veo) shipped 23 May, per the memory file's description. No founder line about reels appears in the ten memory files; reels ids below come from the index only, which also carries its own "deliberately NOT built from the Postiz comparison" note.
- State today (per sources): Built — Aria Studio. Not started, all ○ — M202 REELS-R2-R5, M180 REELS-R6a, M180b REELS-R6b, M180c REELS-R7a, M180d REELS-R7b, M180e REELS-R8, M204 REELS-R9-R11, M204b REELS-FACESWAP (contingent), M205 STUDIO-GEN-A, M206 STUDIO-GEN-B, M207 LOOKS-1, M208 PUBLIC-PAGES-1, M209 SEO-2-3-4.

### True-numbers rail
- **2026-08-17** · Lesson locked: measure every data claim a disclosure string makes at the time it is written — a data fact is measured, never asserted from a brief · **Status:** stands · **Where:** inventory memory (count-policy.ts incident)
- **2026-08-19** · Unknown-cost lines are counted and named but never summed as $0.00, and an all-unpriced draft shows no total · **Status:** stands · **Where:** MS10; MS11
- **undated (near 2026-07-29)** · A measure with no data behind it is reported as undefined — stock-movement coverage went from 8% to "UNDEFINED", not 0% and not 100% · **Status:** stands · **Where:** INV-DECREMENT-VERIFY
- State: Related rules sit under Inventory (no backfill, provenance tiers, nothing auto-corrected) and Loyalty (ledger is the record; drift reported both ways). None of the ten memory files is about Phase B itself.
- State today (per sources): Every Phase B row is ○ except two ⏸ — M60 OFFLINE-SPINE-0 (decision + spike) and M69 ALERT-1. Not started includes M53-2 TZ-RAIL-1, M54-2 TZ-RAIL-2, M55-2 LOC-1, M64 SLO-1, M67 CI-FIXTURE-1, M68 READ-CONSISTENCY-1, M70–M73 RELY sprints, M74 CANON-MIGRATE-3, M75 CANON-BUCKET-B, M76 CANON-REVENUE, M77 CANON-HEALTH, M78 SCHEMA-STAMP.

### Superseded chains
- Inventory cost facts: "0 of 74 products have cost" (false) → 72 of 74 carry a cost (2026-08-17) → those costs are back-calculated from price on 72 of 76 products (2026-08-19). The last stands.
- Variance-threshold reason: "costs have not been entered" (rejected) → "catalogue estimates, not verified purchase costs" (2026-08-17) → costs found fabricated (2026-08-19). No reworded reason is recorded.
- "One resolver, all 65 sites" → never true: 27 files fixed in MS9, then 53 → 48 → 42 files still reading cost directly. 42 stands (M112).
- "Order N" button: left dead on purpose (MS9) → wired, grouped by supplier (MS10). Wired stands.
- Pack-size grid: Shopfront's every-row-pre-ticked default → nothing pre-ticked (MS11). The inverted default stands.
- Vercel limits: cap of 22 functions and daily-only crons → retired 2026-07-29. The "≤22" checks still written in the ordering and Team Space files are stale.
- Attaching a customer: customer-display QR (0 interactions, proposed) → ruled out → the till scans the customer's 10-digit code (1 physical action, shipped 2026-08-12). The scan stands.
- Loyalty engine flags: "false by default in code" (FIX-1) → corrected: no code default exists, the default lives in the database column (FIX-2). The correction stands.
- Loyalty backfill expectation: 48 customers → 47 identities (FIX-2 dry run) → 42 linked · 6 skipped · 41 identities (amended script, 2026-08-11). The second stands; neither has been run.
- "Still owed: one real till sale with a loyalty customer" (2026-08-10) → met on 2026-08-12.
- Silent-write sweep: 11 of 22 → corrected to 14 of 22 (2026-08-17); 12 remain.
- "Customer lookup is non-deterministic" → retracted 2026-08-12 (the diagnostic query had left out the deleted-row filter).
- First-character scan drop: the "reset-and-return" explanation → withdrawn 2026-08-14; the mechanism is not established.
- CX gamification: 5 sprints → 2 pastes (2026-07-23).
- Community URLs: UUID routes → slug URLs with 308 redirects (CX-CLARITY-1).
- Product visuals: AI GLB scans (Tripo) → procedural three.js → 360° real-frame spins (July 2026). Spins stand.
- Wallet card code: QR on the card face (built) → wide 1D strip with QR in fullscreen only (specced, not confirmed in the repo).
- Product Looks: v2 mockup limited to POS products → corrected 2026-08-19 to cover anything the business photographs.

### Waiting on the founder
- Run the loyalty identity backfill (script committed, never executed; it needs his local environment file).
- Say what hardware the first venue's till has (handheld scanner or tablet only): customer scanning is unreachable with 0 scanners and no barcodes, and the left-in diagnostic log can only come out after a real scan.
- Referrals and challenges for existing businesses: 0 of 5 have them on; no decision recorded on switching Sip on.
- The 6 loyalty customers with unusable phone numbers: no repair path and no decision recorded.
- Reports: nav location, folding #21 + #26 in, Excel versus CSV/PDF for v1.
- Wallet card: confirm the 1D-strip design or keep the QR on the face.
- Ordering: the tracking page colour (#fafafa spec, reported dark).
- Index rows marked ⏸ in these phases: M60 OFFLINE-SPINE-0 (PowerSync vs RxDB vs Dexie), M69 ALERT-1, M109 MONEY-2 (verify RG 96 and the credit-licence position), M165 AWARD-1 (build vs integrate). The index also calls M56a POS-LINE-NO "the open decision from POS-INTEGRITY-1".
- Contradictions needing his ruling: (1) June "online order earned +20 points" versus the August audit "earn path never fired"; (2) index marks M196 CX-GAME, M201 ORD-3D and M117 INV-PAR-1 ○ while memory records that work shipped, and marks M61 POS-OFFLINE-1a ○ while its own run table says shipped; (3) inventory's "13 reports" (INV-3) versus the "10-report library" (reports plan, M121, M269); (4) community theme "Inter, not Cormorant/Outfit" versus M193 taking community to Pipel; (5) M207 LOOKS-1 is scoped "product photography" although he said Product Looks must not be limited to products.

---

## 5. The last two days — 17 and 18 December 2026 (from this conversation)

### How the work runs
- **2026-12-17** · Claude runs the mega sprints itself, back to back, with no prompts pasted into Claude Code: "I just want you to keep running all the mega sprints yourself until the last one even if it's 200." · **Status:** stands · **Where:** this chat; pushes go straight to `main`
- **2026-12-17** · One push per mega sprint, not per phase: "one phase can ruin the entire thing if not finished properly so 1 per sprint only." · **Status:** stands · **Where:** CLAUDE.md RULE 21
- **2026-12-17** · Finish Aria 100%, and "I need canopy finished as well." Canopy is inside the finish scope, not after it. · **Status:** stands · **Where:** index R-E
- **2026-12-17** · "Change the main model." Done the same day: every call site moved to `claude-sonnet-4-6`. · **Status:** done · **Where:** MODEL-1; MODEL-2 (the newer Sonnet and the Opus replacement) is owed before 22 Jan 2027
- **2026-12-17** · The goal is advanced, not the bare minimum: "this is basic the bare minimum we need to go advanced." His standing rule that nothing is cut into a post-launch list still holds. · **Status:** stands

### Competitors and dependence
- **2026-12-17** · Re-check every competitor and inspiration (including Google and Microsoft), then change the plan so Aria beats them on "better value better results better performance and better profits to customers." · **Status:** research delivered 18 Dec; 13 plan changes recorded · **Where:** `ARIA-COMPETITOR-AI-UPDATE-2026-12.md`, index C-A and C-D
- **2026-12-18** · No third-party agent is ever a foundation: "if muse changes something we are also in trouble." Muse, Grok Bot and the like are optional extras or founder tools only. · **Status:** stands · **Where:** index C-B

### The moat
- **2026-12-18** · A new moat is needed on top of the August one, because "competitors are catching up quickly and they have resources." · **Status:** stands
- **2026-12-18** · "I like them all" — the four-part moat spine is accepted: earned trust, Money Found measured against a comparison group, the front door for outside AI agents, and the independents' network. · **Status:** stands · **Where:** index C-C (MOAT-1 to MOAT-4)

### The real app builder (Aria Bot)
- **2026-12-18** · After trying Grok's Build: let an owner build anything inside Aria. Tagline direction: "go limitless inside your business … whatever the business owner wants will happen the same time, will be built the same time and stays there." · **Status:** stands · **Where:** index C-G
- **2026-12-18** · The bar is a real, finished app, not a small tool: "let's say I ask you to build me Google maps app, you build it like a real end to end app and I download that from you and it adds to my home screen." Think of it "as lovable." · **Status:** stands · **Where:** index C-G
- **2026-12-18** · Claude's first mockup was rejected: "this is nothing, this already exists on aria dashboard custom feature." Custom Features stays as the small-tool version. · **Status:** stands
- **2026-12-18** · Builds are for use inside Aria only; "the build is inside canopy only." · **Status:** stands
- **2026-12-18** · Every Canopy gets its own builder identity: "every canopy gets a separate id bot — you can call that aria bot — that does the build part inside canopy only." · **Status:** stands
- **2026-12-18** · Aria never changes Aria. Builds happen in a separate space per business: "every business every aria every canopy has separate space and it adds the code or build inside that, not to the real aria." This rewords the 7 Sep "Aria reads code, never writes it" ruling. · **Status:** stands (supersedes the 7 Sep ruling inside sealed build spaces only)
- **2026-12-18** · "We need to make sure that no sandbox data leak happens, we need everything sealed." · **Status:** stands · **Where:** the seven seals, index C-G
- **2026-12-18** · "We need to test that seriously … it has to be a real website builder or app builder with full capability." The public claim is whatever the test set passes. · **Status:** stands · **Where:** build bench, index C-G

### Main Aria
- **2026-12-18** · Build a main Aria that "controls/monitors all the canopy/aria businesses, of course not their numbers but technical part." · **Status:** stands · **Where:** index C-H
- **2026-12-18** · Main Aria never acts on its own: "the main aria also goes through a gate by me, it does not and cannot and should not be able to do anything automatically." · **Status:** stands (supersedes Claude's proposed automatic action list)

### Proposed by Claude, not yet answered
- The Grok-Bot-style visible crew. It conflicts with his 28 Jul ruling of one manager face; that ruling stands until he says otherwise.
- Two automatic behaviours inside a single venue's own Aria (falling back to the second AI model; pausing a crashing build) staying outside his main-Aria gate.
- An Aria services kit (maps, messaging, AI, images) that built apps use through Aria, metered per business.
- Slice A of the app builder as the first mega sprint.

### Waiting on the founder
- Which home screen a built app installs to: Canopy's, the phone's, or both.
- Seal the old web builder's preview now, or move it into Canopy.
- Approval of new database tables for saved builds, once drafted.
- An xAI API key, if Grok's coding model is to be tested against Claude.
- One small database change left from MODEL-1 (a column default that still names the retired model).
- Gemini credit top-up; Stripe products, prices and webhook; the Canopy modes plan (CO-0 to CO-12 is still provisional).

---

## 4. The sprint map — exact census

Source: `docs/aria/ARIA-MEGA-SPRINT-INDEX.md` only (925 lines, read in full). Every figure below comes from that file or from a script run over it.

### Totals

| Measure | Rows |
|---|---|
| Sprint rows in the file | 445 |
| Done (✅) | 49 |
| Parked (⏸) | 17 |
| Not started (○) | 315 |
| No status mark | 64 |

How counted: a python3 script took every table row that sits under a phase or suffix-block heading and starts with a sprint id, then read the mark in that row's last cell (49 + 17 + 315 + 64 = 445; all 445 ids are unique).

Correction to the earlier figures (409 rows; 46 / 16 / 293 / 54): they are right for the rows that script saw, but its id pattern skipped 36 rows — 23 M ids and 6 S ids ending in "-2", MS7-PRE, the 4 AR rows and the 2 POS- rows (3 done, 1 parked, 22 not started, 10 unmarked). Full count by id family: M 366, S 20, MS 14, G 9, P 3, V 22, K 5, AR 4, POS 2.

The 64 unmarked rows are the 15 "new fifteen" rows (M26–M40, which carry a target-phase column instead of a status) and 49 suffix-block rows that carry a "when/with" note.

### By phase

| Block | Name | Rows | Done | Parked | Not started | No mark |
|---|---|---|---|---|---|---|
| A | Ask Aria — the hero surface | 56 | 15 | 1 | 25 | 15 |
| B | True numbers — reliability rail | 27 | 0 | 2 | 25 | 0 |
| C | Security | 13 | 0 | 1 | 12 | 0 |
| D | Billing + plan enforcement | 5 | 0 | 1 | 4 | 0 |
| E | Onboarding, branding, soft launch (the file's name) | 12 | 0 | 0 | 12 | 0 |
| F | The money layer | 46 | 0 | 1 | 45 | 0 |
| G | Inventory | 19 | 0 | 0 | 19 | 0 |
| H | Brain + intelligence | 15 | 0 | 1 | 14 | 0 |
| I | Team | 25 | 0 | 1 | 24 | 0 |
| J | Canopy | 16 | 0 | 2 | 14 | 0 |
| K | Owner phone app | 7 | 0 | 0 | 7 | 0 |
| L | Customer surfaces | 22 | 0 | 0 | 22 | 0 |
| M | The moat | 17 | 0 | 1 | 16 | 0 |
| N | Scale | 9 | 0 | 0 | 9 | 0 |
| O | The brain engine + Gemini rails | 30 | 0 | 0 | 30 | 0 |
| P | Reports | 5 | 0 | 0 | 5 | 0 |
| Q | Owner life OS | 12 | 0 | 0 | 12 | 0 |
| R | Marketplace (the demand engine) | 7 | 0 | 0 | 7 | 0 |
| S | Gesture + novel interaction | 3 | 0 | 0 | 3 | 0 |
| T | Canopy design gates | 10 | 0 | 3 | 7 | 0 |
| U | Expansion | 3 | 0 | 0 | 3 | 0 |
| **A–U** | **subtotal** | **359** | **15** | **14** | **315** | **15** |
| S block | Agents-office steals (S1-2 … S8c) | 10 | 1 | 0 | 0 | 9 |
| AR block | Agent Reach (AR-1 … AR-4) — not in the requested list, but it is in the file | 4 | 0 | 0 | 0 | 4 |
| G block | One surface + Grok Bot + 118-catalogue (G1–G9) | 9 | 0 | 2 | 0 | 7 |
| P block | Competitors chat, P0–P2 | 3 | 0 | 0 | 0 | 3 |
| V block | Competitors chat, V1–V22 | 22 | 0 | 1 | 0 | 21 |
| K block | Parking list (K1–K5) | 5 | 0 | 0 | 0 | 5 |
| MS block | Shipped work that had no index row (MS 14, S 10, M 7, POS 2) | 33 | 33 | 0 | 0 | 0 |
| **Suffix** | **subtotal** | **86** | **34** | **3** | **0** | **49** |

- The 15 unmarked Phase A rows (M26–M40) are filed under Phase A but each names another target phase: J 5, A 2, O 2, M-moat 2, F 1, D-hardware 1, H 1, N 1.
- K1–K4 and V8 carry no ⏸ mark, but the file's text parks them behind two founder calls (telephony, call-recording consent).
- M131 and M203 have no row; M104 exists only as M104b–e; M13 exists only in the shipped block.

### Done (✅) — 49

- **Phase A (15):** M1 · ASK-CHAT-SURFACE; M2 · ASK-PERSISTENCE; M3 · ASK-THREADS; M4 · ASK-SEND-FIX; M5 · ASK-SWAP; M6 · ASK-EMPTY-CLASS; M7 · ASK-RENDERERS; M8 · ASK-COUNCIL-TRUTH; M9 · ASK-REGISTER-CLEAR; M10 · ASK-LIMITER; M11 · ASK-WORKS-1; M12 · ASK-WORKS-2; M14 · SURCHARGE-BAN-1; M17 · BRAIN-1; M18 · BRAIN-2
- **S block (1):** S6 · CHECK-LIVE
- **Shipped block, M ids (7):** M11B · THE PLAN GETS A SURFACE; M13 · THE FIRST TWO WALLS; M13B · THE HERO PATH BEHIND THE WALL; M13C · THE COUNCIL THAT SAYS STEADY STATE; M13D · THE AGENTS CAN'T SEE OR WRITE; M17B · LAND THE SPINE; M18B · PROVIDER-SPEND-CONTROL
- **Shipped block, MS ids (14):** MS7-PRE · GATE RELIABILITY; MS7 · COUNT-TRUTH + AU-COMMS-RAIL; MS8 · COST-TRUTH + CI-FIXTURE; MS9 · TRUSTED NUMBERS + PAR LEVELS; MS10 · COST RAIL + ORDER DRAFTING; MS11 · CLOSE THE COST STORY + BASE-UNIT MODEL; MS12 · ONE BILLING TRUTH + IMPORT HOLE; MS13 · TENANT ISOLATION + OWNER-BUILT AGENTS; MS14 · ENFORCEMENT (INERT) + ONBOARDING THAT TEACHES ARIA; MS15 · THE HARNESS + THE INERTNESS LEDGER; MS16 · AX-1 THE ASK ARIA PANEL; MS16B · AX-1 CORRECTIONS; MS16C · AX-1 FRAMING + THE REAL AVATAR; MS17 · ONE PANEL. EVERYTHING REAL. NOTHING LOST.
- **Shipped block, S ids (10):** S1 · THE CHAT SURFACE; S2 · CONVERSATION PERSISTENCE; S2B · THREADS, SEARCH, SOFT DELETE; S3 · what the screenshot showed; S4 · why doesn't send send; S5 · the swap; S7 · FINISH THE CLASS; S8 · FIX THE BUGS; S9 · CLEAR THE REGISTER; S10 · THE LIMITER AND THE LAST GATE
- **Shipped block, POS ids (2):** POS-INTEGRITY-1 · money is recorded correctly from the deploy date; POS-OFFLINE-1a · the sync swallow

Not in the 49, because they have no row: four more pieces of shipped work the file records in R-A (see "Work with no row yet").

### Parked (⏸) — 17

- M52 · ASK-VERIFIER-PLACEMENT · a design call first: where accuracy checking belongs (gating decision 10)
- M60 · OFFLINE-SPINE-0 · a decision plus a spike: PowerSync vs RxDB vs Dexie (gating decision 1)
- M69 · ALERT-1 · the row gives no reason; the head-of-queue list names `ALERT_WEBHOOK` as waiting on the founder
- M82 · SEC-LIMITER · the rate limiter needs fixing; waits on the four lockout-critical routes and the fail-open/closed call per route (gating decision 11)
- M76-2 · SS-2 · founder Stripe setup (products, prices, webhook)
- M109 · MONEY-2 · verify the RG 96 and credit-licence position before building (B2B only)
- M140 · FCST-1 · runtime decision: JS vs a Python service (gating decision 2)
- M165 · AWARD-1 · build vs integrate decision (gating decision 3; C-D item 10 recommends integrate, founder's call)
- M179 · AGG-2 · decision: middleware vs direct (gating decision 4)
- M185 · CANOPY-LITE · decision: funnel or standalone product (gating decision 8)
- M210 · PAY-RAIL-DECISION · licensing research first; own payfac vs Stripe Connect vs partner acquirer (gating decision 9)
- M292 · DESIGN-REMOTE-EXEC · no reason stated beyond the mark; a go/no-go design question on machine-off scheduled runs
- M293 · DESIGN-OFFLINE-SCOPE · no reason stated beyond the mark; design question on what works offline
- M294 · DESIGN-BROKER-CONTRADICTION · no reason stated beyond the mark; design question on connector data that conflicts with the ledger
- G6 · FLOOR-CAPTURE · privacy review (rides with M31)
- G9 · SUPPLIER-PORTAL-NO-API · parked behind HANDS/broker and S4 connector ceilings; the file later says K5 SHOW-ONCE-1 supersedes it
- V4 · SINGLE-USE-CARD · behind the money rail

### Work with no row yet

Format: name · who originated it (as the file marks it) · status. A block such as CO-0…CO-12 counts once.

**R-A — ran or shipped without a row (file's source: run logs, git, Vercel)**
1. M19 as actually run on 9 Oct (index truth, outage chain, lane determinism) · origin not marked · 4 of 5 phases shipped, phase 3 parked; it is not the BRAIN-3 in row M19
2. M19B PULSE-SENTINEL-1 · origin not marked · halted at Phase 0 on 26 Oct; a revised brief was written and never run
3. VENUE-VIEW-1 · founder-decided · shipped 26 Oct, never opened in a browser; one follow-up parked (two POS routes need fixing)
4. BUILD-MEM-1 · origin not marked · shipped 17 Dec
5. MODEL-1 · founder said ("change the main model") · shipped 17 Dec, called a stop-gap
6. MODEL-2 (Sonnet to `claude-sonnet-5-5`, Opus 4.5 to 5.5) · origin not marked · owed before 22 Jan / 17 Feb 2027

**R-B — the file's "founder-asked or founder-accepted" list**
7. SHARE-1 shared catalogue with per-field locks · founder decision 13 Dec · decided, not started
8. CONNECT-1…CONNECT-5 (+ REELS LENS-1/2), Aria Connect · founder's idea 5 Jul · no row; file says slot it in Phase L
9. M19C MONEY-HOLES-1 · founder's request (Oct) · prompt written, never run
10. M19D · M19E (decision expiry; inventory re-measure) · listed under the founder-asked heading · named only, never written
11. EVENT-RAIL · founder said ("lets do this then?", 17 Aug) · not started
12. CARD-GATE-1/2/3 · founder said yes to the spec only (8 Sep) · spec only
13. ARIA-ATTACH-CUSTOMER-1 · founder said ("do it next sprint", Aug) · stopped at preflight
14. JEV-EVAL-1 · listed under the founder-asked heading (22 Sep) · not written
15. GSI consent screen should read `ariaos.site` · founder said (4 Aug) · mockup only
16. CO-0…CO-12 Canopy OS modes block · founder asked for the plan · **provisional** — not locked; he rejected the six-screen mockup on 14 Oct
- Not counted: the HOUSE-RULES-1 six-phase paste (row M86 exists; the paste predates the current rules and must be rewritten before use).

**R-B footnote — "no row by that name, settle at preflight, do not assume missing"** (origin not marked)
17. Canopy Store Manager agent (28 Jul) · 18. INV-STOCK-BASELINE (2 Aug) · 19. staff-PWA shift reminders (20 Jun) · 20. industry-specific dashboard sidebar (20 May; may already be built)

**R-C — parking-list additions · Claude proposed · never answered by the founder**
21. Live Floor (FLOOR-STATE-1, FLOOR-PUSH-1, FLOOR-SENSE-1, FLOOR-ACCURACY-1)
22. ARIA-MCP-1 (file says map it to M50/M51, not a second row)
23. Model trials: Grok A/B, Qwen for captions, MiniMax for video
24. Staff-training simulation
25. Four Macro mechanics (nightly memory build, @-mention live data, tasks that close on real events, unified inbox)
26. WhatsApp Web's chat screen as the study for Team Space
27. Meta Cloud API direct for the WhatsApp sprint, 360dialog as fallback
28. Canopy browser reading the owner's own logged-in supplier session
29. Two CLAUDE.md rules adapted from the Karpathy repo
30. White-space money set (six ideas)
31. Mechanic-harvest set (seven ideas)
32. Loyalty mechanics from the Pulse review (three)
33. Stock-and-margin content calendar for R8/R9
34. Autonomous build pipeline (Conductor → Learner)

**R-D and R-E**
35. LIVE-REPAIR sprint for the live breakage · Claude proposed (12 Dec chat) · never answered
36. "Finish Aria 100%" · founder said 17 Dec · scope decision, no row of its own
37. "Canopy finished as well", inside the finish scope · founder said 17 Dec · scope decision; the CO block joins only once he locks it
- R-E's other two decisions are already done: the model change (MODEL-1) and one push per sprint (RULE 21).

**COMPETITOR RE-CUT (C-A and C-F hold evidence and a watch list, no work items)**
38. C-B standing rule: no third-party agent is a foundation · founder said 18 Dec · founder yes
39. MOAT-1 EARNED TRUST · Claude proposed · founder yes 18 Dec
40. MOAT-2 MONEY FOUND · Claude proposed · founder yes 18 Dec
41. MOAT-3 THE FRONT DOOR · Claude proposed · founder yes 18 Dec
42. MOAT-4 INDEPENDENTS' NETWORK · Claude proposed · founder yes 18 Dec (file marks it "later")
- C-D carries no founder tag. Items 2, 6 and 7 restate MOAT-2, MOAT-3 and MOAT-1; the other ten are counted as proposed:
43. C-D1 reliable answer path first (funded fallback, failure monitoring, MODEL-2)
44. C-D3 peer benchmark from published ATO ranges
45. C-D4 CARD-GATE criterion: each proposal justified from two or more lanes
46. C-D5 lead with the cost lever that fits the vertical
47. C-D8 voice order: missed-call rescue first, then K1/K3
48. C-D9 drop three things as paid features (generic FAQ/DM bot, generic social-post writer, standalone invoice OCR)
49. C-D10 AWARD-1: integrate, do not build (recommended; founder's call)
50. C-D11 three compliance adds
51. C-D12 pricing shape (the numbers are the founder's)
52. C-D13 Canopy "Night Shift" plus tools proposed after a routine repeats three times
53. C-E THE CREW interface direction · Claude proposed 18 Dec · proposed; he has not seen Aria's version
54. C-G owner-built apps: real installable apps built on request, inside Canopy only, by a per-Canopy Aria Bot, sealed and seriously tested · founder idea and five founder rulings, 18 Dec · direction decided
55. C-G build plan: BUILD-0…BUILD-5 (six sprints), slices A/B/C, services kit, build bench · Claude's shape · proposed
56. C-G preview-seal fix: the existing web builder's preview is not sealed and needs fixing · Claude found it by reading the code · its own small sprint, needs founder approval
57. C-H MAIN ARIA: watches the technical side of every install, never acts without the founder's approval · founder idea and founder ruling, 18 Dec · direction decided
58. C-H Main Aria's shape (signals watched, fixes it may draft, owner health light, fleet brief) · Claude's shape · proposed

**Count: 58 items.** Founder-decided: 20 (items 3, 5, 7–15, 36–42, 54, 57). Proposed or provisional, awaiting the founder: 30 (items 16, 21–35, 43–53, 55, 56, 58). Origin not marked by the file: 8 (items 1, 2, 4, 6, 17–20). Four of the 58 are already shipped (1, 3, 4, 5).

### Head of the queue

In the file's own order, oldest statement first:
1. **STATUS AT THE HEAD OF THE QUEUE** (the 2 Sep text): done = M1–M10. Blocked on the founder: the feedback table DDL, the approve/reject design call, the verifier's placement, the four lockout-critical rate-limit routes, `ALERT_WEBHOOK`, Stripe products/prices/webhook, the Sip logo, wallet certs, a WhatsApp provider.
2. **Phase A's own ordering:** the dated block (M14–M16) "run immediately after M13, before any other feature"; then the Brain (M17–M20) "before any Aria Works or feature sprint". Phase B is "not negotiable ahead of the rest".
3. **Order notes in the suffix blocks:** S5-2 "anytime — do it early"; S8a "can ship first"; P0 ONE-REAL-VENUE "before the next build sprint", P1 with it, P2 before INV-DECREMENT-FIX; V17 "decision, now".
4. **Parallel build:** eight gates before any lane runs, then a two-week pilot (lanes A + D + Codex E), and only then lanes B and C. New ideas go to the parking list, reviewed every 2 weeks.
5. **R-D live breakage (measured 17 Dec), which the file says "belongs ahead of every feature row":**
   - the retired Sonnet id returned "not found" (19 failed calls in 30 days; 78 files still named it);
   - the Gemini fallback is out of prepaid credit (18 failed calls); when both fail, an owner gets no answer;
   - reported 12 Dec and not re-measured: briefing decisions failing on a priority-word mismatch, and one cron returning a 400 error;
   - the LIVE-REPAIR sprint was proposed and never answered; it needs two founder calls first.
6. **R-E founder scope decisions (17 Dec):** finish Aria fully (his words; timing is his); Canopy is inside that scope, with the Aria-OS rows that Canopy renders running first (his 8 Aug ordering); main model changed (MODEL-1); one push per sprint.
7. **C-D plan changes (18 Dec), ranked by the file:** 1 reliable answer path first, with MODEL-2 before 22 Jan 2027 · 2 MOAT-2 as one product · 3 peer benchmark from ATO ranges · 4 the CARD-GATE two-lane criterion · 5 the cost lever per vertical · 6 MOAT-3 · 7 MOAT-1 with deadline-based approval cards · 8 voice order · 9 the drop list · 10 AWARD-1 integrate · 11 compliance adds · 12 pricing shape · 13 Canopy Night Shift.
8. **C-G build order:** BUILD-0 SEAL FIRST → BUILD-1 THE DOOR → BUILD-2 THE BOT → BUILD-3 STAYS → BUILD-4 BUILD BENCH → BUILD-5 SHARE + MAIN ARIA HOOKS ("order is dependency not date"); the preview-seal fix comes before any owner-facing build ships on that preview.

### Founder actions outstanding

**Approvals and schema**
- Feedback table DDL.
- The two-table DDL for HOUSE-RULES-1 (and that paste must be rewritten before use).
- Storage DDL for owner-built apps, once drafted.
- The general queue of schema changes (a parallel-build gate).
- Approval for the preview-seal fix sprint.
- A yes or no on LIVE-REPAIR, and on each R-C parking item before it can enter a lane.

**Keys, accounts and assets**
- `ALERT_WEBHOOK` value; Stripe products, prices and webhook; Sip logo; wallet certs; a WhatsApp provider.
- Anthropic credit top-up with a spend cap; Gemini prepaid credit top-up; branch protection on `main`.
- API key and setup for JEV-EVAL-1; an xAI API key if Grok's model is to be benched.

**Decisions**
- The 12 gating decisions: offline sync engine · forecasting runtime · award build vs integrate · aggregator direct vs middleware · brand colour extracted vs picked · branding per-business vs per-outlet · money wedge vs inventory first (the 10 owner conversations have not happened) · Canopy Lite funnel vs product · payment rail route · verifier placement · rate-limiter fail-open routes · approve/reject on the default Ask Aria surface.
- The `line_no` decision left open by POS-INTEGRITY-1 (M56a).
- Telephony (the ClickSend-only rule vs a carrier that streams inbound calls) and a legal check on call-recording consent — together they gate K1–K4 and V8.
- V17 ROUTE-LIFE-OUT ("decision, now"); G6 privacy review; M109 licence check; M210 licensing research; the three ⏸ design gates M292–M294.
- SHARE-1: does each added store carry its own subscription?
- EVENT-RAIL: the retention window.
- CARD-GATE: the spec's three questions.
- ARIA-ATTACH-CUSTOMER-1: the §1.4 decision.
- CO-0…CO-12: lock it or not (owner tests, CO-11).
- Models: which Sonnet id replaces the retired one (R-D asks; R-A says MODEL-1 already chose `claude-sonnet-4-6`); MODEL-2 is owed before 22 Jan / 17 Feb 2027.
- C-D: the AWARD-1 call, the pricing numbers, the drop list.
- C-E: whether his 28 Jul one-face ruling reopens for a visible crew roster.
- C-G: which "home screen" he means (Canopy launcher or phone web app); the web builder — seal it or move it into Canopy; confirm or reverse Claude's reading that the "Aria never writes code" ruling is lifted for sealed in-Aria builds only.
- C-H: whether a venue's own automatic self-repairs come under his gate too. By design, every Main Aria action waits for his approval.
- Standing: the parking list is due a review every 2 weeks.

### Contradictions inside the file

1. **Done list.** The head-of-queue text says done = M1–M10; the tables mark 49 rows done (M11, M12, M14, M17, M18, S6 and the 33 shipped-block rows on top).
2. **Dated block order.** M15 and M16 are to run "before any other feature" and are both ○, while M17 and M18, which were to follow them, are ✅. M16's stated date is 10 Dec 2026; the file's latest blocks are dated 17–18 Dec.
3. **Surcharge ban twice.** M14 SURCHARGE-BAN-1 is ✅; M102d SURCHARGE-BAN, the same dated work, is ○.
4. **POS-OFFLINE-1a twice.** M61 in Phase B is ○; the shipped block marks POS-OFFLINE-1a ✅.
5. **M19 means two things.** The row says BRAIN-3, not started; R-A says a sprint labelled M19 ran with a different scope, and the shipped block is "added by M19 phase 1".
6. **Retired Sonnet model.** R-D lists it as live breakage needing a founder call on the replacement; R-A and R-E, same date, say MODEL-1 already moved every call site.
7. **Duplicate ids.** The hygiene note says 29 duplicate ids and 336 unique; the script finds 0 duplicates and 445 unique ids (29 ids now end in "-2"). "Index v3" is still listed as a gate to do.
8. **Gating-decisions list uses old numbers.** It cites M33, M113, M138, M152, M158, M183, M25 and M46, which now belong to unrelated rows; the decisions actually sit on M60, M140, M165, M179, M185, M210, M52 and M82.
9. **Stale cross-references.** The header says the cron limit blocks "M42 (alerting), M99 (replenishment), M104 (competitor prices)"; those are now M69, M126 and M108. M34 folds "M153 EOD-1 + M66e", but EOD-1 is M180-2 and M66e has no row. INV-DECREMENT-FIX, INV-COST-1, FLOOR-1, GUEST-LINK, HANDS and M31b are cited and have no row.
10. **Function and cron limits.** The header calls the ~22-function limit stale and superseded; V5 still asks whether sandboxes count against "the ≤22 function budget". The header says the cron budget is full and blocks sprints; R-C calls the daily-cron limit superseded, and M24 and V13 each say they remove it.
11. **App builder.** "Explicitly not built" lists "a general-purpose app builder"; C-G now makes real, general, installable apps built on request the product.
12. **Aria writing code.** The 7 Sep ruling (Aria reads code, never writes it) is restated in the licences note; C-G records it as lifted for sealed in-Aria builds — on Claude's reading of the founder's words, marked reversible.
13. **C-G against itself.** The founder definition says a build is a saved recipe, no compile, ready at once, never a separate link; the 03:33 correction says real apps from an isolated build machine, taking minutes, with outside services and a home-screen icon. The correction says it resets what follows, yet the stack and six-sprint plan below it still describe the earlier "parts kit, no compile" shape.
14. **Main Aria's power.** C-G seal 7 says Main Aria's alarm "can disable the build"; the C-H ruling says Main Aria can never act on its own.
15. **One face vs a crew.** C-E's visible crew roster conflicts with the 28 Jul one-face ruling; the file flags it and keeps one-face until he says otherwise.
16. **Nothing is ever cut vs a drop list.** The standing rule says nothing is cut; C-D item 9 proposes dropping three things as paid features.
17. **Spine mapping.** C-D says items 1–3 and 6–7 "are the spine above", but the C-C spine holds four moats and only items 2, 6 and 7 match one by name.
18. **Same work listed twice.** ESL-1 is both M39 and M230; prompt caching is both M26 ("was BE-2") and M237 BE-2.
19. **QR framing.** M93c says to correct any QR-first framing elsewhere; M97 ("scan & pay") and M100 ("multi-outlet QR") are unchanged.
20. **Status key.** ⏸ is defined as "blocked on a founder action", yet G9 and V4 are parked behind other sprints; "▶ next" is defined and never used on a row.
21. **File header.** It still reads "2 Sep 2026 · v2", "run top to bottom" and "no sub-sprints", while the content runs to 18 Dec with five lanes and 36 lettered M sub-rows (M56a, M93a–h and the like).
