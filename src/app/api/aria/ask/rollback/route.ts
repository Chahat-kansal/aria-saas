export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { rollbackAction } from '@/lib/aria/ask/action-rollback'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'

// M21 — one id, a string. The handler keeps its own 'log_id required'.
const RollbackBody = z.object({ log_id: z.string().nullish() }).passthrough()

async function _POST(req: Request, _context: unknown, { userId, businessId: bid }: BusinessContext) {
  const parsed = await validateOptionalBody(req, RollbackBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const logId = String(body.log_id ?? '').trim()
  if (!logId) return NextResponse.json({ error: 'log_id required' }, { status: 400 })

  const result = await rollbackAction(logId, bid, userId)
  return NextResponse.json(result)
}

export const POST = withBusinessContext('aria/ask/rollback', _POST)
