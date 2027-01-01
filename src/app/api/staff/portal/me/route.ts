export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { loadLeaveBalances } from '@/lib/staff/leave-balance'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { saveOwnField } from '@/lib/staff/own-fields'
import { noticeNow } from '@/lib/staff/notices-store'
import { askBank, askSuper, myDetails, saveDetails, saveTaxForm, withdraw } from '@/lib/staff/self-service'

const Body = z.object({ do: z.enum(['details', 'bank', 'super', 'tax', 'withdraw', 'on_call', 'years']) }).passthrough()

async function _GET(_req: Request) {
  const identity = await resolvePortalIdentity()
  if (!identity) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const balances = await loadLeaveBalances(identity.business_id, identity.staff_member_id)
  return NextResponse.json({ identity, balances, mine: await myDetails(identity.business_id, identity.staff_member_id) })
}

/** TEAM-2 — a person changes their own details. Bank and super are requests: the owner confirms them (api/staff/money-details). */
async function _POST(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b: Record<string, unknown> = parsed.data, x = [me.business_id, me.staff_member_id] as const
  // Said plainly rather than dropped quietly: this form never takes a tax file number.
  if ('tax_file_number' in b || 'tfn' in b) return NextResponse.json({ error: 'Do not send a tax file number here. Give it to your manager in person.' }, { status: 400 })
  if (b.do === 'on_call') {
    const e = await saveOwnField(...x, 'on_call', { on: b.on === true, at: new Date().toISOString() })
    return e ? NextResponse.json({ error: e }, { status: 500 }) : NextResponse.json({ ok: true })
  }
  if (b.do === 'years') {
    const e = await saveOwnField(...x, 'years', { off: b.on !== true, at: new Date().toISOString() })
    return e ? NextResponse.json({ error: e }, { status: 500 }) : NextResponse.json({ ok: true })
  }
  const r = b.do === 'details' ? await saveDetails(...x, b) : b.do === 'bank' ? await askBank(...x, b) : b.do === 'super' ? await askSuper(...x, b) : b.do === 'tax' ? await saveTaxForm(...x, b) : await withdraw(...x, b.what === 'super' ? 'super' : 'bank')
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  if (b.do !== 'details') await noticeNow(me.business_id)
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('staff/portal/me', _GET)
export const POST = withErrorCapture('staff/portal/me', _POST)
