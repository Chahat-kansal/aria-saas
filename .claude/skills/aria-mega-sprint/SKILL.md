---
name: aria-mega-sprint
description: How a mega-sprint runs (RULES 15-18, 20, 21 - preflight, phases, mutation checks, standing decision table, PARK and HALT lists, response-shape test, run log, one push). Load at the start of every mega-sprint, before preflight.
---

# Running a mega-sprint

Moved word for word from `CLAUDE.md` on 2026-12-29 to cut what every session loads. **Still binding.** Rule numbers are unchanged.

## 🔒 RULE 15 — HOW A MEGA-SPRINT RUNS

**PREFLIGHT — before any phase, for the whole mega-sprint.** Report and STOP:
- every table any phase touches: columns · CHECKs · FKs · UNIQUE/partial indexes
- every helper any phase will call: **does it already exist?** Reports in this project
  systematically *understate* what exists — four confirmed cases.
- anything that contradicts the mega-sprint document. **The document is a report too.** If the code
  disagrees with it, the code wins.

**EACH PHASE carries all six:**
| | |
|---|---|
| **SCOPE** | exactly what changes |
| **NOT-SCOPE** | named exclusions, so nothing gets helpfully added |
| **VERIFY** | tests, plus **one mutation check** |
| **SWEEP** | grep for siblings of every change; report a number, including zero |
| **COMMIT** | one commit; `npx tsc --noEmit` = 0, `npm run build` = 0, `npx vitest run` green **before** it |
| **GATE** | report; continue only if this phase's own proof passed |

**The mutation check is the point, not a formality.** Revert your fix and confirm the suite goes
red. **A mutation check that fails to fail is itself the finding** — report it loudly. This has
happened twice and both times revealed the fix was structurally impossible or the test was
comparing something to itself.

Where a fix lives in SQL and the guard is a database constraint, a fake-DB unit test proves only
your model of the bug. Mutate against the real thing — a rolled-back `DO` block that reintroduces
the original statement order and shows the actual `sqlstate` is stronger evidence, and says so.

**Rules for phases:**
- A **failed phase halts the mega-sprint.** Do not work around it. Do not continue "around" it.
- A phase whose work is **already done** reports that and skips. It never invents scope to justify
  itself.
- **One commit per phase.** Never one per file. Never one for the whole mega-sprint.

---

## 🔒 RULE 16 — THE FIVE FAILURE PATTERNS OF THIS CODEBASE

Measured from this repo's own history. Check for each one before calling anything done.

1. **"Exists, looks correct, does nothing."** Seven confirmed instances — Canon Guard (0 runs
   ever), Smoke Suite (0 runs — **re-confirmed 2026-08-17, see RULE 12**), a Deploy workflow that
   verified nothing in 8s, Turnstile hardened on a route with no callers, a CHECK constraint that
   made the live booking page unable to book, an RPC referencing a non-existent column so every
   void silently failed to restore stock. **Prove behaviour, not presence.**
2. **"Fix landed on the wrong file."** Three instances in one day. **Every fix greps for its own
   siblings before it is done.**
3. **"Reports understate what exists."** Four instances — things documented as 0 rows had 2,146;
   most of a sprint was already built. **Verify against live code and the live database, never
   against a document.** (2026-08-17 added a fifth: a sprint asked for a unique index that already
   existed, predicate-for-predicate.)
4. **"N copies drift."** Six business-id resolvers, 120 revenue filters, three business-health
   computations, one canonical helper built twice four weeks apart. **Before writing a new helper,
   search for the three that already exist.** Rail first, then migrate — a new helper alone stalls
   at 9–15% adoption.
5. **Measurement errors in your own diagnostics.** A `sed` range that never matched ran to EOF and
   reported 12 false findings; a normalisation query truncated and manufactured a collision that
   did not exist; a "non-deterministic resolver" report was produced by a query that omitted the
   `deleted_at is null` filter the resolver actually applies. **Sanity-check your own query before
   building a sprint on its output — and retract loudly when it was wrong.**

---

## 🔒 RULE 17 — REPORT FORMAT, EVERY PHASE

```
PHASE <n> — <name>
  files changed        (paths, +/- lines)
  sibling sweep        what you searched for, how many hits, what you did
  mutation check       what you reverted, how many tests went red
  gates                tsc · build · vitest · hook ran? y/n
  commit               sha + message
  NOT done, and why    scope you declined, and the reason
  discovered           anything that changes a later mega-sprint
```

**Say what you did not do.** An honest "mechanism proven at the SQL layer, not exercised through
the UI" is a good report. A claim of end-to-end verification you did not perform is the worst
possible outcome — worse than the bug, because it stops anyone looking.

---

## 🔒 RULE 18 — STOP AND ASK: do not decide these yourself

- The code contradicts the mega-sprint document.
- A phase needs a file outside your declared domain.
- A phase needs schema you were not given.
- The sweep finds more instances than the document predicted.
- A fix would change an existing HTTP response shape, or anything customer-facing.
- Anything involving **money, customer contact, deletion, or authorisation** where the correct
  behaviour is not spelled out.
- You are about to bypass a gate for any reason.

**Erring toward stopping is correct.** A stopped session costs an hour. A wrong assumption that
ships costs a week of archaeology — and this repo has the history to prove it.

---

## 🔒 RULE 20 — AUTONOMY BY DEFAULT  *(created 2026-08-18)*

> ⚠️ **Created, not amended.** The instruction that produced this section said "amend RULE 20". No
> RULE 20 existed — this file ended at RULE 19, and neither "AUTONOMOUS" nor any autonomy rule
> appeared anywhere in it. Per RULE 15 ("the document is a report too; if the code disagrees with
> it, the code wins") the scope was adjusted from *amend* to *create*, and the v1 scope line below
> is preserved struck-through anyway — it never lived in this file, but recording what it said is
> what stops it being reinstated from an old paste. Nothing was renumbered; no other rule was
> altered.

**SUPERSEDED 2026-08-18 — do not reinstate from an old paste:**
> - ~~Autonomous run mode is the default for any sprint marked AUTONOMOUS.~~

**CURRENT — autonomous run mode is the DEFAULT for EVERY sprint in this repo.** A sprint does not
need to be marked. **The founder is not watching any of them.** The exceptions are the PARK list
and the HALT list below — nothing else waits for a human.

If a sprint carries its own **DECISION TABLE**, that table wins for the branches it covers. For
everything else — including a sprint with no table at all — use the **STANDING DECISION TABLE**
below. **A sprint arriving without a table is normal, not a reason to stop.**

### STANDING DECISION TABLE — applies to every sprint, all 130

These are the branch points that recur across this codebase. Apply literally; do not ask.

| Situation | Decision |
|---|---|
| The sprint's premise is contradicted by the code or DB | The code wins. Log the contradiction, adjust scope to what is actually true, continue. If the whole phase becomes meaningless, PARK it and move on. |
| The work is **already done** | Report and skip. Never invent scope to justify a phase. Reports here systematically understate what exists. |
| A helper you need **already exists** (possibly 2–3 versions of it) | Use the one the canonical engine uses. Never write a fourth. If it is genuinely unclear which is canonical, PARK and name the candidates. |
| A fix needs a **schema change** | PARK. DDL is never yours. Name the exact column/constraint and why. |
| The sweep finds **more instances than the sprint predicted** | Fix the ones in the declared file domain; list the rest. Do not expand into other domains unattended. |
| A test asserts the **old** behaviour the phase is changing | Rewrite the test to assert the new behaviour and write in the test file why it changed. Never delete it. |
| A **mutation check fails to fail** | That is a finding, not a formality. Fix the test so it can go red, re-run, and record the whole episode. If it still cannot go red, PARK the phase — an unfalsifiable test is not verification. |
| Backfilling historical rows looks possible | **Do not backfill.** Forward-only unless the sprint explicitly instructs otherwise. Historical rows record what happened. |
| A number cannot be computed honestly (missing cost, missing data) | Render **unknown**. Never zero, never a substitute, never an estimate presented as fact. GROUNDING-TEETH. |
| Two plausible implementations, no instruction | Take the one that preserves existing observable behaviour and is revertible in one commit. Log both and why. |
| A phase would touch **money, message wording, authorisation, personal data, or deletion** | PARK. Wiring *how* something is sent or stored is in scope; changing what it says, who may do it, or what is removed is not. |
| A **compliance violation** is discovered | Build the forward fix if the sprint asks for it. PARK all remediation of past events, marked URGENT at the top of the run log. |
| A phase fails verification 3 times | Revert your own commit for it, PARK, continue. |
| A phase's dependants are parked | Skip them too, note the chain, continue to the next independent phase. |
| Everything in the sprint is parked | Write the run log, push, stop. That is a complete and successful run. |

### NEVER, UNATTENDED — no exceptions, not even with a decision table

DDL · destructive SQL against production · key or secret rotation · `--no-verify` · committing with
tsc/build/vitest failing · sending real messages to real customers as a test · deleting rows ·
touching the worktree path · starting the next mega-sprint.

> ⚠️ **The last item is superseded by founder instruction, 17 and 18 Dec 2026 — kept visible, do
> not reinstate from an old paste.** His words: *"I just want you to keep running all the mega
> sprints yourself until the last one even if it's 200"* (17 Dec) and *"Run now try to get it done
> asap keep working"* (18 Dec). **The next mega-sprint now starts without waiting for him**, under
> these conditions, which are his existing rules and not new ones: the sprint before it ended with
> its ONE push (RULE 21) and a READY deploy; every other item on this NEVER list still holds; the
> PARK and HALT lists still decide what stops; each sprint leaves its run log. Everything else on
> this line — DDL, destructive SQL, secrets, `--no-verify`, red gates, real messages, deleting
> rows, the worktree path — is unchanged.

### HALT the run entirely only for

tsc or build not green within two attempts after reverting your own change · a rejected push or an
unreconcilable tree · any risk of data loss · the same failure across three different phases
(systemic). On halt: repo green and pushed at the last good commit, run log written, stop.

### THE RUN LOG

`docs/aria/RUN-<sprint-id>.md`, written **incrementally as you go** and committed with each phase —
a halted run must still leave a readable log. Per phase: changes · sweep count · mutation result ·
gates · commit sha · decisions taken under the standing table · parked items with everything
learned · anything that changes a later mega-sprint.

Finish with a one-screen summary at the top: phases done, phases parked, commits, and the three
things the founder most needs to know. **That summary is the whole conversation he would otherwise
have had — write it for someone who has been away all day.**

### HOW THIS SITS WITH RULES 15 AND 18

Recorded here rather than by editing those rules, which this change was told not to touch. Read
them together as follows.

**RULE 18 (STOP AND ASK) — three of its bullets are superseded for autonomous runs**, because the
standing table decides them instead:
- *"The code contradicts the mega-sprint document"* → decide (the code wins), log, continue.
- *"A phase needs a file outside your declared domain"* → fix what is in domain, list the rest.
- *"The sweep finds more instances than the document predicted"* → same: fix in domain, list the rest.

**Its other bullets survive unchanged** and are reinforced by the PARK and NEVER lists above:
schema, money, customer contact, authorisation, deletion, and bypassing a gate all still stop.

**RESPONSE-SHAPE CHANGES — SETTLED 2026-08-18. Use the CONSUMER TEST, not the shape of the diff.**

RULE 18 says stop for *"a fix that would change an existing HTTP response shape, or anything
customer-facing"*, and the standing table's PARK list covers message wording but not response
shape. Resolved as follows.

**SUPERSEDED 2026-08-18 — the interim reading, do not reinstate:**
> - ~~An ADDITIVE response field proceeds; a change that removes or renames an existing field, or~~
>   ~~alters a status code, PARKS under RULE 18.~~
>
> Retired because it asked the wrong question. Whether a change is additive says nothing about
> whether anyone can be broken by it — a purely internal route can have a field deleted safely,
> and a route with a cached client can be broken by a change that adds nothing.

**THE QUESTION IS WHO CONSUMES THE ROUTE.**

**PROCEEDS unattended** — every consumer of the route is inside this repo, the sibling sweep finds
all of them, and they change in the same commit. **Type changes included**: that is an internal
refactor with a wide diff, not an API change. If the sweep cannot find every consumer, you do not
have this case.

**PARKS** — any consumer outside this repo, **or any client that may be running an old cached
bundle**. That second clause is not hypothetical here:

- The **CX app** and the **inventory staff app** are installed PWAs. The staff app registers
  `/inventory-sw.js` and injects a per-slug manifest (`inventory/[slug]/page.tsx`, PWA block); the
  root app ships `src/app/manifest.ts`. A phone that has not refreshed is running last week's
  JavaScript against today's server, which makes it **an external consumer sitting inside your own
  repo**.
- It writes as well as reads: `enqueueSafe` queues counts offline and replays them later, so a
  stale bundle can POST an old payload shape to a new route *after* the deploy that changed it.

**For routes with such a consumer:** additive fields proceed; **removing a field, renaming one,
changing a status code, or widening a type to nullable PARKS.** Nullable is on that list for a
concrete reason — a cached client calling `.toFixed()` on a newly-nullable field throws, and it
throws on the phone of someone mid-stocktake, not in CI.

**WORKED EXAMPLE — `total_variance_cents` → nullable (INV-BASELINE-1 Phase 3).** That change
**PARKS** under this rule. It reaches the staff app's stocktake summary, which is exactly a cached-
PWA consumer. **It was the correct change and it should still happen** — parking means it needs a
human present when it ships, not that it is wrong. This is the distinction the interim reading
could not draw: it would have parked the change for being a type widening, rather than for the
reason that actually matters, and would have waved through the same widening on a purely internal
route.

> **Tightens later:** when the public API batch ships, external consumers stop being a
> same-repo-cached-bundle edge case and become real third parties. At that point "every consumer is
> inside this repo" stops being true for any published route, and this rule needs revisiting rather
> than reinterpreting.

**RULE 15** says *"a failed phase halts the mega-sprint — do not work around it, do not continue
around it."* **The standing table supersedes that for autonomous runs:** a phase that fails
verification three times is reverted and PARKED, its dependants are skipped, and the run continues
to the next independent phase. RULE 15's halt survives only where the HALT list above applies —
i.e. when the failure is systemic rather than confined to one phase.

---

## 🔒 RULE 21 — ONE PUSH PER MEGA-SPRINT  *(created 2026-12-17, founder instruction)*

**Inside a mega-sprint: one commit per phase, ONE push per sprint.** Nothing reaches GitHub until
the sprint's run has ended. The founder's reason, in his words: *one phase can ruin the entire
thing if it is not finished properly.*

- **Commits are unchanged.** One per phase (RULE 15), each behind its own gates — `tsc` 0, `build`
  0, `vitest` green — before it is made. **This rule moves the push, not the gates.**
- **The push happens once, when the run ends** — complete, all-parked, or halted — and carries only
  commits whose gates passed. A parked or reverted phase leaves nothing in it. RULE 20's "on halt:
  repo green and pushed at the last good commit" IS that one push.
- **Before that push:** run the gates once more on the final tree, push, then
  `git log origin/main..HEAD` must be empty. RULE 1's "never end a session with unpushed commits"
  still holds — it is satisfied at the end of the run instead of after each commit.
- **A second push is allowed only to fix a failure the first one surfaced** (pre-push hook, CI, or
  the deploy build). Say so in the run log. It is never used to land more scope.
- **The run log is still written and committed with each phase** (RULE 20). It reaches GitHub with
  the sprint's push, not phase by phase.
- **Outside a mega-sprint** (ad-hoc prompt): unchanged — one commit, one push.

**SUPERSEDED 2026-12-17 inside mega-sprints — kept visible, do not reinstate from an old paste:**
> - ~~MANDATORY COMMIT PROTOCOL steps 4–5 after every commit~~ → after the sprint's last commit.
> - ~~RULE 1: "After EVERY commit: `git push origin main`"~~ → once per sprint.

**The second effect — measured 2026-12-17, not assumed.** Every push to `main` triggers a Vercel
build: the last 20 deployments were all `main` pushes, and the two most recent built in 6.3 and 6.6
minutes — one of them a docs-only commit. Vercel's pricing page (read 17 Dec 2026) lists Pro build
minutes at $0.007 (Basic) and $0.014 (Standard). One push per sprint is one build per sprint
instead of one per phase.

**The trade-off, recorded:** a remote failure (hook, CI, deploy build) is now discovered once per
sprint instead of once per phase. That is why the gates before each commit are not relaxed.
