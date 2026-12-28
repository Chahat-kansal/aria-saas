---
paths:
  - "supabase/**"
  - "src/types/database.types.ts"
---

# Schema and migration rules

Moved word for word from `CLAUDE.md` on 2026-12-29 to cut what every session loads. **Still binding.** Rule numbers are unchanged.

## 🔒 RULE 10 — MIGRATION VERIFICATION (learned: CX-AUTH-1a/1b incident)

**Migrations in git ≠ migrations applied to production.**

Writing a `.sql` file to `supabase/migrations/` does NOT apply it. Every sprint that adds or
alters a table must end with a live `information_schema` check via Supabase MCP or SQL Editor.

**End-of-sprint verification query (run this, not "trust the file"):**
```sql
SELECT table_name FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN ('new_table_a', 'new_table_b');  -- must return N rows

-- For new columns:
SELECT column_name FROM information_schema.columns
WHERE table_name = 'target_table' AND column_name = 'new_col';

-- For new indexes:
SELECT indexname FROM pg_indexes
WHERE tablename = 'target_table' AND indexname = 'new_idx';
```

- ❌ "File exists in supabase/migrations/" is NOT evidence the migration ran
- ❌ Never close a migration sprint without the row count matching expected tables/cols
- ✅ N rows returned = N objects live in prod. Fewer = apply the missing migration NOW

**Always dump CHECK constraints properly:**
```sql
select conname, pg_get_constraintdef(oid) from pg_constraint
where conrelid='public.<table>'::regclass and contype='c';
```

**Incident record:** cx_otp_codes + cx_sessions (CX-AUTH-1a) and loyalty_identity.phone
(20260622000001) were all written to git but never applied to prod. The entire CX-AUTH-1b
sprint 500'd on every auth request as a result. Applied 2026-07-08 via Supabase MCP.

### 🔒 RULE 10a — YOU DO NOT WRITE SCHEMA  *(added 2026-08-17, composes with RULE 10)*

**This is absolute. It changes who authors DDL; it does NOT replace RULE 10, which is still how a
migration gets verified once applied.**

- **All DDL is applied by Claude in chat via Supabase MCP**, after the founder approves the SQL.
  Columns, constraints, indexes, RLS policies, functions, grants — none of it is yours to invent.
- **You still write DML**: test fixtures, seeded proof rows, rolled-back `DO` blocks. That is how a
  phase proves itself, and you tear it down afterwards.
- **You WILL be given the exact migration SQL to commit** into `supabase/migrations/`. Commit it
  **byte-identical**. Do not reformat, rename, or "clean up" the file. The repo must describe
  production exactly — `git-migration ≠ prod-schema` drift is a documented recurring failure here.
- The migration always lands **before** the code that reads it. If you are asked to write code
  against a column that does not exist yet, **stop and report** — do not create it yourself.
- Reading the database is encouraged, and required by RULE 10's verification step.
