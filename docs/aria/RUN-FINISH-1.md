# RUN: FINISH-1 (26 Dec 2026)

Founder: "Finish everything yourself then", after a list of what was decided and not done.

## Done
- **Super for everybody.** The old key let one person per quarter have a super row and refused the rest. It is gone; one row per person per quarter stays. Mutation: old key back in the pretend database, 1 test red.
- **TikTok** can be saved as a connected account. **BAS** can be marked reviewed or amended. **Supplier talks** keep the outcome and the real saving. A **supplier** can be switched off. A **CSV import** keeps its own name.
- **Pay runs** keep the day they were paid, who said so and when, in columns as well as in the notes.
- **Background jobs on Haiku 5.5**: the daily report and the nightly agents. Its thinking counts toward the limit, so each call gets 30% more room plus 2,000 tokens. `ARIA_BACKGROUND_MODEL=haiku-4-5` puts them back. Not compared side by side on real answers: this workspace has no key.
- **BACKUP-1**: `.github/workflows/aria-backup.yml` and `scripts/backup/`. Needs eight secrets (scripts/backup/README.md). Rehearsed here: the row counts, the comparison, the lock and unlock, the missing-key stop. NOT rehearsed: the Supabase dump, the restore and the storage copy, which need the keys. **A tested backup does not exist yet.**

## Found
- The Xero double-invoice guard was already built (audit_logs), so ddl-pack 23 block 3 is not needed.

## Not done, and why
- **Weighed stock (ddl-pack 20).** The till already charges by weight, and no item on sale is weighed. The change retypes live stock columns, and its recipe step would take "18" of beans counted in bags. It needs units first.
- **Group debates on Sonnet 5.6.** Their calls already time out at 18 seconds and this model always thinks first. Needs a run with a real key.

## Cost
Daily report and nightly agents: a tenth of the price per token (Haiku 4.5 $1/$5, Haiku 5.5 $0.10/$0.50 per million), with more tokens per call. No call added.
