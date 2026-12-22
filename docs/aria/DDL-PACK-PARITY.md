# DDL-PACK-PARITY: every database change the approved Aria build needs

*Drafted 20 Dec 2026. **Nothing here has been applied.** Under RULE 10a you approve each file, Claude-in-chat applies it through Supabase MCP, and the file is then committed byte-identical into `supabase/migrations/`. Every fact below was read live from project `nxfzippunqvqsvkmwtjv` on 20 Dec 2026, using read-only SELECTs only.*

**Files:** 13 SQL files in `docs/aria/ddl-pack/`, applied in number order. Two packs drafted earlier, `DDL-PAY-SAFE-1.sql` and `DDL-AUTH-HARDEN-1.sql`, are included by reference and were re-checked (see the end of this document).

---

## The short version

- **Five existing tables are reused rather than duplicated:** `aria_business_memory`, `aria_task_outputs`, `pos_oauth_integrations`, `aria_conversations` and `aria_ai_calls`. Reports here understate what exists, and that held again this time: memory already exists (423 rows), the artifact table already exists (49 rows), and the connector table already exists.
- **There is one live bug that a database change fixes (01).** House rules have never saved. `house-rules.ts` writes `kind='house_rule'`, but the table's CHECK rejects that value, and production holds **0** house-rule rows.
- **Brand-new tables: 16.** They are feedback, privacy settings, files, goals, snapshot, evidence ledger, artifact versions, shares, share comments, standing rules, rule firings, approval grants, grant uses, data exports, tenant tokens and tenant bindings. There is also one new schema, `aria_tenant`, with 11 views.
- **Every new table** has: a `business_id` foreign key that cascades on business deletion, RLS on, and a SELECT-only policy for the owner. The policy is copied from the live pattern `business_id IN (select id from businesses where user_id = auth.uid())`. Writes go through server routes using the service role after an ownership check, which is the same pattern as `aria_plans` and PAY-SAFE-1. No new table has an insert or update policy for the browser.
- **Proof that the SQL works, not just that it exists.** The whole pack was run against a throwaway local Postgres 16 with stand-ins for the Supabase objects, applied twice to prove it can be re-run safely, then exercised:
  - 17 checks that a bad row is rejected or a function behaves correctly all behaved as stated;
  - all 10 tenant-role escape tests failed closed;
  - one fix was reverted to confirm its check goes red again.

  pgvector isn't installed locally, so the vector type was stubbed **in the test copy only**. The HNSW index and the `<=>` operator therefore have **not** been run for real. That happens on first apply in production.

---

## Order and dependencies

| # | File | Sprint | Depends on | New tables / objects |
|---|---|---|---|---|
| 01 | `01_repair_memory_checks.sql` | repair (unblocks M86) | none | none; widens 2 CHECKs |
| 02 | `02_parity1_message_feedback.sql` | PARITY-1 | none | `aria_message_feedback` |
| 03 | `03_parity2_incognito_privacy_settings.sql` | PARITY-2 | none | `aria_privacy_settings`, 2 columns on `aria_conversations`, purge function |
| 04 | `04_parity3_tenant_files.sql` | PARITY-3 | none | `aria_tenant_files`, private bucket `aria-files` |
| 05 | `05_parity4_goals_memory_vector.sql` | PARITY-4 / BRAIN-13 (D9) | 01, 03, 04 | `vector` extension, `aria_goals`, 6 memory columns, recall function |
| 06 | `06_brain1_3_snapshot_evidence_ledger.sql` | BRAIN-1/3 (D2) | none | `aria_business_snapshots`, `aria_evidence_ledger` |
| 07 | `07_brain8_artifact_versions.sql` | BRAIN-8 / PARITY-6 (D5) | 06 | `aria_artifact_versions`, private bucket `aria-artifacts`, 3 columns and 2 widened CHECKs on `aria_task_outputs` |
| 08 | `08_brain8_parity9_shares_invites.sql` | BRAIN-8 / PARITY-9 (D6) | 05, 07 | `aria_shares`, `aria_share_comments` |
| 09 | `09_parity11_connector_vault.sql` | PARITY-11 | none | 4 columns on `pos_oauth_integrations`, 3 Vault wrapper functions |
| 10 | `10_parity12_standing_rules_scoped_approvals.sql` | PARITY-12 / M86 | 01 | `aria_standing_rules`, `aria_rule_firings`, `aria_approval_grants`, `aria_approval_grant_uses` |
| 11 | `11_parity15_retention_export_ai_cost.sql` | PARITY-15 | 03, 04, 06, 08, 10 | 3 retention columns, `aria_data_exports`, 2 columns on `aria_ai_calls`, purge function |
| 11b | `11b_parity15_ai_calls_tag_index.sql` | PARITY-15 | 11 | 1 index, **built CONCURRENTLY outside a transaction** |
| 12 | `12_brain12_tenant_readonly_sql.sql` | BRAIN-12 (D8) | none | role `aria_tenant_reader`, schema `aria_tenant`, 2 tables, 3 functions, 11 views |

Each file except 11b is a single transaction, so a failure leaves nothing behind. Each file's own header carries its rollback notes and the RULE 10 verification queries.

---

## Plain-English summary, per migration

### 01: Let house rules save
- **What it stores:** nothing new. It widens two rules on `aria_business_memory` so that `house_rule`, `owner_stated` and `onboarding` are accepted. Those are the values the code already writes.
- **Who can see it:** unchanged. The owner sees their own memory.
- **Personal data:** none added.
- **Retention:** unchanged.
- **Why:** 0 house rules exist in production. Every save from onboarding and from the house-rules page was rejected, and nobody noticed because the error isn't surfaced.

### 02: Thumbs up / down on Aria's answers
- **What it stores:** one row per person per answer: up or down, an optional reason (wrong number, wrong advice, not what I asked) and an optional note of up to 500 characters.
- **Who can see it:** the business owner. Down-votes feed Aria's improvement loop.
- **Personal data:** the owner's user id, plus whatever the owner types in the note.
- **Retention:** deleted with the chat. An incognito chat's feedback is gone after 30 days.

### 03: Incognito chats and privacy switches
- **What it stores:** two things.
  - Two columns on chats: "this chat is incognito" and "delete after". The database refuses an incognito chat without a delete date, or with a date more than 30 days out.
  - A settings row per business: memory on/off, when it was paused, whether sensitive topics may be remembered (off by default), and the incognito keep-period (30 days, as you approved).
- **Who can see it:** the owner.
- **Personal data:** none new. The chat text itself already existed.
- **Retention:** incognito chats are deleted 30 days after they start by a nightly job. The job logs only the chat id and the reason, never the content.
- **What the database cannot do by itself:** keep incognito text out of memory, the morning brief, daily summaries, and the AI-call log's `request_summary`/`response_summary`. That log has no chat id, so the purge can't reach it. The code must skip all four for incognito turns.

### 04: A file map for uploads
- **What it stores:** one row per file the owner drops into Aria: name, type, size, fingerprint, what it's for, and which chat or goal it belongs to. The file itself goes into a new **private** bucket, `aria-files`, limited to 50 MB. The database refuses any path that doesn't start with the business's own id.
- **Who can see it:** the owner, through the app. Nothing in the browser reads the bucket directly.
- **Personal data:** whatever is in the files, such as invoices or rosters, plus the original file name.
- **Retention:** until the owner deletes it, or after the retention period they choose (added in 11). Files from incognito chats get the same 30-day date.
- **Why it's needed:** Anthropic's file ids aren't scoped per customer, and Anthropic says never to accept a file id from a user. Aria keeps its own map.

### 05: Goals, and memory that compounds (D9)
- **What it stores:**
  - **Goals**, such as "Christmas trading" or "cut waste 20%": a title, instructions, an optional tracked number with a target and period, and a status. Chats and files can be moved into a goal.
  - **Memory**, which already exists, gains:
    - a meaning-search vector, so Aria can recall by meaning rather than keyword;
    - a sensitivity flag (normal or sensitive);
    - an "owner edited" time;
    - a link to a goal;
    - a link to the chat it came from.
- **Who can see it:** the owner. The owner can already read and edit memory through the existing policy.
- **Personal data:** memory can mention people ("Maya is on leave"). Sensitive memories are **only ever recalled if you opt in**, and the recall function enforces this itself, not just the code that writes memories. If memory is switched off, recall returns nothing.
- **Retention:** until the owner deletes or resets it, or the business is deleted.
- **Note:** this installs the `vector` extension (pgvector 0.8.0, available but not installed). The 22 existing free-text "goal" memories are **not** converted into goals, because the pack doesn't backfill.

### 06: Business snapshot and number receipts (D2)
- **What it stores:**
  - **Snapshot:** one row per business with precomputed facts (last completed sale, today against a typical day, and so on) and a list of facts that couldn't be worked out honestly. Those show as "unknown", never as a guess.
  - **Evidence ledger:** every tool result behind every number Aria shows: which tool, with what inputs, what came back, a fingerprint, and when. This is what the tappable figure chips point at. The database blocks any edit to a receipt except extending how long it is kept.
- **Who can see it:** the owner.
- **Personal data:** the snapshot holds totals only. Receipts hold whatever a tool returned, possibly customer or staff names, capped at 256 KB per receipt.
- **Retention:** receipts are kept **180 days** by default (choice in 11), or as long as a saved artifact still cites them. They are deleted with their chat, and an incognito chat's receipts go after 30 days.

### 07: Artifacts with versions and honest statuses (D5)
- **What it stores:**
  - The existing `aria_task_outputs` becomes the artifact "head". Its allowed kinds widen to document, PDF, slides, spreadsheet, chart, mini-app, image and menu. Its statuses gain `partial`, `unable` and `needs_input`, and the database refuses those three without a note saying what's missing.
  - A new versions table records each version: the source, where the rendered file lives in the new **private** `aria-artifacts` bucket, the receipts it used, and the edit instruction ("make the headline bigger"), so you can compare and revert.
- **Who can see it:** the owner.
- **Personal data:** artifacts can contain names, for example a roster or a top-customers list.
- **Retention:** until the artifact is deleted, or the business is deleted.
- **Not in the SQL:** **5 existing PDFs sit on public Vercel Blob URLs.** Anyone with the link can open them. Moving them to private storage and deleting the public copies is a deletion, so it needs your yes and is done by code afterwards.

### 08: Sharing, private by default (D6)
- **What it stores:**
  - **Share records:** what is shared (an artifact, a chat or a goal), link or named invite, role (viewer, commenter or editor), the invitee's email, and expiry. The default expiry is 30 days and the hard maximum is 90. Revocation is recorded too.
  - **The link token itself is never stored**, only its fingerprint.
  - **Comments** from commenters, optionally pinned to a spot on the preview.
- **Who can see it:** the owner. Invitees never read these tables directly. The share page checks the link on the server and shows only the shared item.
- **Personal data:** invitee emails (for example the accountant's) and comment text.
- **Retention:** share rows, emails included, are deleted 90 days after the share ends or is revoked.
- **Private by default is built into the structure:** nothing is shared unless the owner taps Share. Links can only be viewer links, and every share expires.

### 09: Connector passwords in Supabase Vault
- **What it stores:** connector credentials (Xero and so on) go into **Supabase Vault**, which encrypts them at rest. The connector table stores only the Vault id. Three helper functions save, read and delete a credential, and only the server can call them.
- **Tenant isolation:** reading always requires the business id. A test where business B asked for business A's credential got nothing back.
- **Who can see it:** nobody through the browser. The server's service role only.
- **Personal data:** none beyond the account name already stored.
- **Retention:** deleted from Vault when the connector is disconnected.
- **Notes:**
  - Vault is installed and empty. pgsodium is not installed, and Supabase is moving away from direct pgsodium use, so Vault is the right tool.
  - The existing app-encrypted token columns stay and keep working as a fallback.

### 10: Standing rules and scoped approvals (M86)
- **What it stores:**
  - **Standing rules:** the machine-checkable form of a house rule ("never draft a PO over $500 without asking me"). Each one links back to your own words in memory. **A rule only becomes active once you confirm it**, and the database refuses an active rule that has no confirmer. Aria may propose rules, but it can't switch them on.
  - **Rule firings:** a record each time a rule blocked something, held it for approval, or let it through. This powers "how many times it fired".
  - **Scoped approvals** ("approve Bidfood POs under $200, this week only"): every grant has a cap per action and a maximum life of 90 days. A grant touching money also needs a step-up check.
  - **Grant uses:** append-only. One action can use a grant once.
- **Who can see it:** the owner. Only server routes behind step-up can create or confirm, so a stolen browser session can't hand Aria authority.
- **Personal data:** a rule can name a staff member ("Maya can't approve her own variance").
- **Retention:** rules and grants are kept for the life of the business, because they are a record of who allowed what. Firings are kept for 2 years.
- **Note:** the plan documents name a table `aria_house_rules`. **It doesn't exist and nothing in the code uses it.** Your words stay in memory, where `house-rules.ts` already keeps them with version history, so this pack doesn't create it.

### 11 and 11b: Retention choices, export everything, and AI cost by tag
- **What it stores:**
  - **Retention choices:** how long to keep chats, files and receipts. The choices are 30 days, 90 days, 6 months, 1 year, 2 years, or keep.
  - **Export requests:** "download everything" bundles go into the existing private `aria-exports` bucket and expire after 7 days.
  - **Two new columns on the AI-call log:**
    - a **cost tag**, so spend can be grouped;
    - **cost in micro-dollars**. Today's whole-cent column stores 486 of Sip's 629 calls in 30 days as $0, so every AI-spend total shown is a floor.
  - **The old cents column stays and is still written.**
- **Who can see it:** the owner.
- **Personal data:** an export contains everything, so it lives in a private bucket behind a signed link, for 7 days only.
- **Retention:** a nightly purge applies your choices:
  - pinned chats are always kept;
  - receipts still cited by an artifact are kept;
  - only ids are logged.
- **Ordering:** 11b builds the tag index without locking the AI-call log, which is written on every model call. Run it outside café peak hours, 7–11am.

### 12: Safe "ask anything" SQL for long-tail questions (D8)
- **What it stores:** a separate read-only database login, `aria_tenant_reader`, that can see **only** 11 views of the business's own data:
  - outlets;
  - sales, and completed sales only (RULE 6);
  - sale lines;
  - products;
  - categories;
  - stock;
  - timesheets;
  - expenses;
  - suppliers;
  - purchase orders.
- **How the tenant is enforced:** the server mints a single-use, 60-second ticket for one business. The read-only connection redeems it, and the views then show that business's rows only. Without a ticket every view is empty. The model's SQL never sees the ticket.
- **Who can see it:** only Aria's server, over that separate connection.
- **Personal data left out on purpose:**
  - customer names and phones;
  - supplier contact details;
  - pay rates;
  - notes;
  - gift-card codes;
  - receipt tokens;
  - staff bank details;
  - **every allergen, dietary and ingredient field** (RULE 6).

  There is no customer or loyalty view at all.
- **Retention:** tickets and bindings are cleared after 1 hour.
- **You will need to:** set the role's password in the Supabase dashboard and store that connection string as a Vercel env var. The SQL creates the role **without** a password, and it never goes in git.

---

## Decisions this pack needs from you

| # | Decision | Recommended |
|---|---|---|
| R1 | May scoped approvals cover **money** actions at all (10)? The SQL allows it only with step-up. | Yes, with step-up, as drafted. |
| R2 | Receipt retention default: 180 days (06, 11). | 180 days. |
| R3 | Move the 5 public-blob PDFs to private storage and delete the public copies (07). This is a deletion. | Yes. |
| R4 | Tighten `pos_oauth_integrations` so the browser can't read token ciphertext or write status. This is an authorisation change, drafted **commented out** at the end of 09. | Yes, after a sweep for browser writers. |
| R5 | Owner-only access on every new table, versus also letting managers in through the existing `is_business_member()`. | Owner-only for now (private by default). |
| R6 | Widen memory kinds for `business_fact` and `intent` (see the findings below). | Not yet. Fix the writer first. |

---

## Surprising things found live

1. **House rules have never saved.** The CHECK rejects `house_rule`, and the source types `owner_stated` and `onboarding` are rejected too. There are 0 rows. Fixed by 01.
2. **`memory-writer.ts` has never written a row.** It inserts a column called `source`, which doesn't exist, and discards the error (`void … insert`). Its `business_fact` and `intent` kinds would also be rejected. **This is a code fix, not DDL.** It's flagged here, and 01 deliberately doesn't widen for it.
3. **5 Aria PDFs are on public Vercel Blob URLs** (`*.public.blob.vercel-storage.com`). This is decision D5/R3.
4. **`businesses` has plain-text credential columns:** `xero_access_token`, `xero_refresh_token`, `slack_access_token`. All are empty today (0 rows set). Nothing is dropped (RULE 0), but no code should ever write them. New connectors use Vault (09).
5. **`pos_oauth_integrations` lets the owner's browser do anything to the row.** The policy is FOR ALL, TO authenticated. That covers reading token ciphertext and the OAuth state token, and setting `status`. This is decision R4.
6. **`aria_ai_calls` has four identical indexes on `(business_id, created_at DESC)`.** Every AI call pays for four index writes. They aren't dropped here, because dropping needs a yes. It's worth a one-line cleanup decision.
7. **pgvector is not installed.** Vault is installed with 0 secrets. pgsodium and pg_cron are not installed, so the purges run from Vercel crons.
8. **The plans' `aria_house_rules` table doesn't exist**, and nothing in `src/` references it (see 10).
9. **`business_brain_cache` has RLS on but no policies and no unique key.** It isn't reused for the snapshot, for the reasons given in 06's header.
10. **A retracted claim of my own (RULE 16 #5).** I first wrote that a new database role would inherit read access to `pg_stat_statements`, which holds query text across all tenants. That was wrong: production gives PUBLIC no USAGE on the `extensions` schema, so a new role can't reach it. A revoke step was drafted and then removed from 12. Two early "bugs" in my local test, purge audit rows = 0 and Vault secrets left = 1, were also my error: I read the counts in the same statement as the call. Re-checked separately: 1 and 0, as intended.

---

## Proof run (local scratch Postgres 16, stand-in Supabase objects; nothing touched production)

- **Every file applied, then applied again, with no errors.** That shows each one can be re-run safely.
- **Rejected as designed:**
  - an incognito chat without a delete date;
  - a reason code on a thumbs-up;
  - a file path in another business's folder;
  - an edit to a receipt (only extending how long it's kept is allowed);
  - a `partial` artifact with no note;
  - a share longer than 90 days;
  - a link share carrying an email;
  - an active rule with no confirmer;
  - a 120-day grant;
  - a money grant without step-up;
  - using one grant twice on the same action;
  - a retention choice of 45 days.
- **Worked as designed:**
  - a house rule now inserts;
  - the incognito purge deleted the expired chat and wrote 1 audit row;
  - the Vault helpers saved and read business A's credential, returned nothing for business B, and left 0 secrets after disconnect;
  - the retention purge removed a 60-day-old chat but kept a pinned one and a fresh one, and removed an expired receipt.
- **Mutation check on 01:** with the old CHECK put back, the house-rule insert failed again, so the check can go red.
- **The tenant role (12), connected as itself:**
  - no ticket gives 0 rows;
  - a ticket gives that business's rows only (2 of 3 seeded sales, 1 completed);
  - reusing a ticket is refused;
  - a second ticket in the same transaction is refused;
  - reading `public.pos_sales` directly is denied;
  - reading the binding table is denied;
  - `set_config('role','postgres')` is denied;
  - `pg_stat_statements` is denied;
  - minting a ticket is denied;
  - writing inside the read-only transaction is denied.
- **Not exercised:**
  - the real pgvector type, the HNSW index and the `<=>` operator (stubbed locally);
  - real Supabase Storage bucket behaviour;
  - real Vault encryption (the stand-in stores plaintext);
  - Postgres 17 specifically (the local server is 16).

  All four are checked by the RULE 10 queries in each file's footer when Claude-in-chat applies it.

**Remaining risks on 12, written down rather than hidden:**
- The reader can raise its own `statement_timeout` with `set_config`, so the server must also cancel queries client-side.
- Two simultaneous reader sessions could see each other's **SQL text** (not results) in `pg_stat_activity`.
- Mitigation: the app's SQL check rejects `set_config` and `pg_stat` references. This is a second layer, not the boundary.

---

## Already-drafted packs, re-checked live today

- **`DDL-PAY-SAFE-1.sql`:**
  - **Not applied:** none of its 4 tables exist, and neither does `pay_safe_block_update`.
  - **Its stated facts still hold:**
    - `staff_members` has `mobile`, `user_id` and four bank columns;
    - `pos_suppliers.phone` exists;
    - `payroll_runs` has 0 rows.
  - **Test result:** it applied cleanly on the scratch database. **It is not re-runnable.** Its CREATE TRIGGER and CREATE POLICY statements aren't guarded, so a second run errors. Because it is one transaction, that second run rolls back harmlessly. It wasn't edited, because it belongs to another sprint. Apply it once.
- **`DDL-AUTH-HARDEN-1.sql`:**
  - **Not applied:** neither function exists.
  - **Its stated facts still hold:** `auth.sessions` has the columns it reads.
  - **Test result:** it applied cleanly and re-ran cleanly.

**Suggested slot:** AUTH-HARDEN-1 and PAY-SAFE-1 are independent of this pack and can go before 01.

---

## Not done, and why

- **No DDL or DML was run against production.** Only read-only SELECTs were run.
- **Nothing under `src/` was changed, and nothing was committed** (per the brief).
- **No backfill anywhere:**
  - old "goal" memories are not converted;
  - old artifacts get no version rows;
  - `aria_ai_calls` history gets no micro-dollar cost.

  This is forward-only, per the standing table.
- **No index or column was dropped,** including the four duplicate indexes (RULE 0; needs your yes).
- **Storage object policies weren't added** for the new buckets, because nothing in the browser reads them. If a future screen does, it needs a business-folder policy in the same change.
