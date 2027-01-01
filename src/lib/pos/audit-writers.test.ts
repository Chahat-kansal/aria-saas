import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

// FIX-SAFETY-1 PHASE 4 — docs/aria/RUN-FIX-SAFETY-1.md.
//
// `pos_audit_log` has ONE RLS policy, read-only for the owner — there is no insert policy. So an
// insert through the signed-in user's client is always rejected, and supabase-js reports that as
// `{ error }`, not a throw. Five routes (reprint, reopen, move, comp, cart-line-actions) did exactly
// that and never read the error: live, the table held 0 rows, ever.
//
// Every write now goes through `writeAuditLog` (src/lib/pos/check-permission.ts), which uses the
// admin client and logs a failed write. This test is what goes red if a direct insert comes back.

/** The only files allowed to insert into pos_audit_log directly, and why. */
const ALLOWED: Record<string, string> = {
  'src/lib/pos/check-permission.ts': 'writeAuditLog — the canonical admin writer',
  'src/app/api/pos/audit-log/route.ts': 'admin client, error checked — the explicit audit-log API',
  // Fallback branch only taken if the dynamic import of check-permission fails; listed in the run
  // log for a later sweep rather than changed here (it is a refund path — RULE 20 PARK on money).
  'src/lib/pos/return-engine.ts': 'unreachable-in-practice fallback beside a writeAuditLog call',
  'src/lib/pos/layby.ts': 'POS-2 — admin client, error checked; the row id is the payment id, so a payment is recorded once or the request fails',
  'src/lib/food/record-server.ts': 'M33 — admin client, error checked; the row id is made on the phone, so a check sent twice is one check, and a failed write fails the request',
  'src/lib/pos/audit-writers.test.ts': 'this file',
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(ts|tsx)$/.test(name)) out.push(p)
  }
  return out
}

const ROOT = join(__dirname, '..', '..', '..')
const DIRECT_INSERT = /from\(\s*['"]pos_audit_log['"]\s*\)\s*\.insert\(/

describe('pos_audit_log writers', () => {
  it('no file outside the allow-list inserts into pos_audit_log directly', () => {
    const offenders = walk(join(ROOT, 'src'))
      .map(f => relative(ROOT, f).split(sep).join('/'))
      .filter(rel => !ALLOWED[rel])
      .filter(rel => DIRECT_INSERT.test(readFileSync(join(ROOT, rel), 'utf8')))
    expect(offenders).toEqual([])
  })

  it.each([
    'src/app/api/pos/sales/[id]/reprint/route.ts',
    'src/app/api/pos/sales/[id]/reopen/route.ts',
    'src/app/api/pos/sale-items/[id]/move/route.ts',
    'src/app/api/pos/sale-items/[id]/comp/route.ts',
    'src/app/api/pos/cart-line-actions/route.ts',
  ])('%s writes through writeAuditLog', rel => {
    const src = readFileSync(join(ROOT, rel), 'utf8')
    expect(src).toMatch(/import \{ writeAuditLog \} from '@\/lib\/pos\/check-permission'/)
    expect(src).toMatch(/await writeAuditLog\(supabase, \{/)
  })
})
