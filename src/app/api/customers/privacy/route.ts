export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/**
 * M92 — one customer's data: find, look, export, remove. The owner only, never a manager. Everything is a POST, so a name or a phone number is never in an
 * address. The export and the removal ask for the owner's sign-in again; the removal is off until ARIA_PERSON_REMOVAL=on (lib/aria/privacy/person.ts).
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { resolveMembership } from '@/lib/access/membership'
import { hasValidStepUp, stepUpRequired } from '@/lib/auth/step-up'
import { recordDataExport } from '@/lib/security/export-watch'
import { exportPerson, find, look, PersonError, removalOn, removePerson, WORD } from '@/lib/aria/privacy/person'

const NO_STORE = { 'Cache-Control': 'private, no-store' }
const Who = z.discriminatedUnion('kind', [z.object({ kind: z.enum(['customer', 'crm']), id: z.string().uuid() }), z.object({ kind: z.literal('contact'), contact: z.string().min(3).max(200) })])
const Body = z.discriminatedUnion('op', [
  z.object({ op: z.literal('find'), text: z.string().max(200) }),
  z.object({ op: z.literal('look'), who: Who }),
  z.object({ op: z.literal('export'), who: Who }),
  z.object({ op: z.literal('remove'), who: Who, word: z.string().max(40), seen: z.string().max(64) }),
])

async function _POST(req: Request, _ctx: unknown, { userId, businessId }: BusinessContext) {
  const say = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE })
  if (!(await resolveMembership(userId, businessId))?.is_owner) return say({ error: 'Only the business owner can open this.' }, 403)
  const parsed = await validateBody(req, Body); if ('error' in parsed) return parsed.error
  const b = parsed.data
  try {
    if (b.op === 'find') return say({ found: await find(businessId, b.text) })
    if (b.op === 'look') return say({ look: await look(businessId, b.who), removal_on: removalOn(), word: WORD })
    if (b.op === 'remove' && !removalOn()) return say({ error: 'Removing is not switched on yet. Nothing was changed.' }, 409) // before the sign-in: nobody is asked for it in vain
    if (!hasValidStepUp(req, userId)) return stepUpRequired()
    if (b.op === 'remove') { const r = await removePerson(businessId, userId, b.who, b); return say({ result: r }, r.done ? 200 : 500) }
    const { file, rows } = await exportPerson(businessId, b.who)
    await recordDataExport({ businessId, userId, actor: 'The owner', kind: 'customers', rowCount: 1, source: `One customer’s data (${rows} rows)`, request: req })
    return say(file)
  } catch (e) {
    if (e instanceof PersonError) return say({ error: e.message }, e.status)
    console.error('[customers/privacy]', b.op, (e as Error).message)
    return say({ error: b.op === 'remove' ? 'The list could not be read, so nothing was removed. Try again.' : 'This could not be read. Try again.' }, 500)
  }
}
export const POST = withBusinessContext('customers/privacy', _POST)
