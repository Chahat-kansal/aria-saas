# RUN-PAY-SAFE-1 — payment hold on new/changed bank details + family co-sign

**Status: Phase 1 committed locally (not pushed). STOPPED for DDL** — `docs/aria/DDL-PAY-SAFE-1.sql`
must be reviewed and applied by the lead (RULE 10a) before Phase 2 can be written.
Founder approval (19 Dec 2026): hold payments to new/changed bank details until a logged call-back to
a number already on file; a second approver co-signs payments above an owner-set threshold.

## Summary — the three things to know

1. **The only place Aria produces a bank payment today is the payroll ABA file**
   (`src/app/api/staff/payroll/aba/route.ts`). There is **no supplier payment export, no Xero bill
   payment, no Stripe payout/transfer** anywhere in `src/`. So the supplier hold has nothing to hold
   yet. The engine handles `supplier` payees so it applies the day a supplier export exists.
2. **The hold and the co-sign need storage, so they are parked on DDL.** No table holds a confirmed or
   last-seen destination, a co-sign threshold, approvers or approvals. The four additive tables are
   in `DDL-PAY-SAFE-1.sql`. The pure engine is built and tested.
3. **Two pre-existing payroll defects were found (not fixed: money path, outside scope):**
   - The ABA route selects `businesses.bank_bsb, bank_account`. **Those columns do not exist**
     (information_schema, 19 Dec). The error is discarded (RULE 7), `biz` becomes null, and the file
     header is written with BSB `000-000` and account `000000000`.
   - Staff bank details are split across **two columns**. `bank_account` is written by the payroll
     page and read by the ABA snapshot. `bank_account_number` is written by `/dashboard/staff/[id]`
     and `api/staff/members/[id]`. Details entered on the staff profile page never reach the ABA file.
   - Also: `api/staff/payroll/approve` writes `approved_by: user.email` into a **uuid** column.

Live counts (19 Dec): `payroll_runs` 0 rows, staff with bank details 0. No live payment is affected
by anything here.

## PREFLIGHT — every place Aria creates, exports or sends a payment

| path | what it does | destination? |
|---|---|---|
| `src/app/api/staff/payroll/aba/route.ts:30-31` | `generateABA(run.line_items, …)`, a bank-upload file | **YES: staff BSB/account from the run's `line_items` snapshot** |
| `src/lib/staff/payroll.ts:290` | `generateABA` writer; skips lines with no BSB/account or net ≤ 0 | (writer) |
| `src/lib/staff/payroll.ts:213-215` | snapshots `member.bank_bsb/bank_account/bank_account_name` into line items at run creation | source of the snapshot |
| `src/app/api/staff/payroll/[id]/export/route.ts:42` | Xero payroll CSV; bank fields hard-set to null | no |
| `src/app/api/staff/payroll/approve/route.ts` | approves the run (YTD update) | no |
| `src/app/api/invoices/[id]/xero/route.ts:52` | pushes a **sales** invoice (`ACCREC`) | no (money in) |
| `src/app/api/agents/bas/super/route.ts:52-61` | marks a super obligation paid (record only) | no |
| `src/lib/inventory/invoice-dock-review.ts:130` `reviewSupplierPaymentDetails` | MB2 P4 changed-bank-details card | flag only; **0 production callers** (only tests) |
| Stripe (`stripe.payouts/transfers.create`), Xero `ACCPAY`/`Payments` | — | 0 hits |

Membership model: no business membership table. Ownership is `businesses.user_id`; the team is
`staff_members` (3 rows have a `user_id` login). Step-up is `api/owner/decisions/stepup`: password
re-auth → HMAC token (`issueStepupToken`/`verifyStepupToken`). It works for any signed-in user, so a
staff approver can step up the same way.

---

## PHASE 1 — pure engine (`src/lib/security/pay-safe.ts`)

- files: `src/lib/security/pay-safe.ts` (new), `src/lib/security/pay-safe.test.ts` (new, 26 tests),
  `docs/aria/DDL-PAY-SAFE-1.sql` (new, proposed, NOT applied), this log.
- What it does:
  - `destinationFingerprint`: an **HMAC** of the normalised BSB+account (leading zeros and formatting
    ignored; name is not identity), or of the PayID. It is keyed because a bare hash of ~15 digits can
    be brute-forced. The key is `PAY_SAFE_FINGERPRINT_KEY`, falling back to `ARIA_MASTER_ENCRYPTION_KEY`.
    With no key, every line is held as `cannot_verify` (fails closed).
  - `screenPaymentLines` is read-only. Only the payee's **latest** confirmation counts. The outcomes:
    new payee → held; changed details → held; switching back to an older account → held; a call-back
    that **denied** the details → held; unidentified payee → held; no details → listed separately,
    never paid. **Nothing in the engine releases a hold.**
  - `validateCallback`: the dialled number must equal a number **already on file**
    (`staff_members.mobile` / `pos_suppliers.phone`), normalised via the canonical `toE164AU`. "Who"
    is required. The call must be no more than 72 h old and no more than 5 min in the future.
  - `evaluateCosign`: applies above the owner's threshold only; no threshold set → `not_configured`.
    Needs a designated approver **other than the initiator**, approving the **same batch
    fingerprint**. One person approving twice counts once. If the initiator is the only approver the
    result is `no_eligible_approver`, which stays blocked.
  - `batchFingerprint` covers every payee, destination and amount, so changing any line voids earlier
    approvals. `payrollToPaymentLines` screens exactly what `generateABA` would write.
- Sibling sweep: `bsb|ABA|bank_account|payId|payout|transfers.create|ACCPAY|Payments` across `src/`.
  The 1 payment writer and 1 dormant flag detector are listed above. Existing helpers reused rather
  than duplicated: `mask` (supplier-payment-details.ts), `toE164AU` (phone.ts). There were 0 prior
  hold/co-sign helpers.
- Mutation checks (each reverted and restored, then 26/26 green):
  - M1, changed details treated as clear → 2 red.
  - M2, any dialled number accepted → 1 red.
  - M3, initiator allowed to co-sign → 2 red.
  - M4, "latest" by array order instead of time → 1 red.
  - M5, no key fails open → 1 red.
- Gates:
  - scoped `tsc` 0
  - vitest 26/26
  - eslint 0
  - canon-rail `--working-tree`: 0 violations in my files. The 1 violation is in
    `src/lib/pos/refund-limits.ts:114`, another worker's uncommitted file. Not touched.
  - full `npm run build`: not run (memory-tight shared box, other workers' dirty tree)
  - hook: not run (no push, per coordinator)
- DDL: 4 tables, all additive with no DROP. Owner-read RLS; INSERT/UPDATE/DELETE revoked from
  anon/authenticated, so writes only go through server routes after step-up. Confirmations and
  approvals are append-only (an UPDATE trigger raises). UNIQUE (batch, approver) enforces "the same
  person cannot approve twice" in the database. **Not executed anywhere, so the syntax is unverified
  against a server.**

## PHASE 2+ — PARKED until the DDL is applied (resume plan)

1. **ABA hold:** in `aba/route.ts`, screen `run.line_items` (via `payrollToPaymentLines`) against
   `payment_destination_confirmations`. Pass only the **clear** lines to `generateABA`. Return the
   held lines (masked) alongside, using an additive response, e.g. an `X-Pay-Safe-Held` header or a
   JSON preflight endpoint. `aba_generated_at` is stamped only when the file is generated.
   The payroll page shows each held line as "Held — confirm by phone".
2. **Release route** `POST /api/security/pay-safe/confirm`:
   - owner only (`businesses.user_id`)
   - `verifyStepupToken`
   - payee belongs to the business
   - `validateCallback` against the payee's number on file
   - insert a confirmed or denied row; on denied, raise an urgent `createDecision` card
   - audit_logs entry
   - never auto-release
3. **Co-sign:**
   - owner sets the threshold and the approvers (staff with a login), behind step-up
   - `POST /api/security/pay-safe/approve`: step-up, then insert an approval for the current
     `batchFingerprint`
   - the ABA download refuses (409, nothing written) while `evaluateCosign` is `needs_second` or
     `no_eligible_approver`
   - the initiator's own approval is recorded as `initiator`
4. **Payroll bank-change before a pay run:** covered by (1), because any line whose destination
   differs from the latest confirmation is held, whenever the change happened. No timing window is
   needed.
5. Supplier: there is no export to hold. `reviewSupplierPaymentDetails` still has no caller, and
   nothing extracts bank details from bills.

### Founder decision needed for Phase 2 (RULE 20, money)
- **First pay run after go-live:** every staff member's details are "new", so the whole first ABA
  file is held until each person is called back. That is what "new … details" means. It can be done
  once per person, but it is a real burden on day one.
- **The number on file can be changed alongside the bank details.** If the same session edits both
  `staff_members.mobile` and the bank details, the "number on file" is the attacker's. There is no
  phone-change history without more DDL. Phase 2 will show the number's last-updated date and warn.
- **Co-sign is measured on the batch total** (the whole ABA file is one upload). The alternative was
  per line. The batch total is stricter, so it is the default.
- **Rotating the fingerprint key** re-holds every destination. That fails safe, but it is noisy.
- Env: set `PAY_SAFE_FINGERPRINT_KEY` (≥16 chars, never rotated casually). Without it, the hold uses
  `ARIA_MASTER_ENCRYPTION_KEY`. With neither, everything is held.
