export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { getDailySpend, spentSinceMidnight } from '@/lib/aria/cost-guard'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'

// CANON-MIGRATE-1 — this route previously had no withErrorCapture wrapping at all (a bare export);
// moving it onto withBusinessContext additionally gains error-capture/Sentry reporting on an
// unhandled exception, which it never had before. Purely additive per RULE 0 — the happy-path
// response is unchanged.
async function _GET(_req: Request, _context: unknown, { businessId: bid }: BusinessContext) {
  // FEAT-186 — `today_exact_cents` (additive): priced from tokens since the venue's midnight; null = could not be read.
  const [spend, exact] = await Promise.all([getDailySpend(bid), spentSinceMidnight(bid).catch((e: Error) => { console.error('[aria/spend] exact count failed:', e.message); return null })])
  return NextResponse.json({
    today: spend,
    today_exact_cents: exact,
    percent_used: spend.limit_cents > 0 ? Math.round((spend.spent_cents / spend.limit_cents) * 100) : 0,
  })
}

export const GET = withBusinessContext('aria/spend', _GET)
