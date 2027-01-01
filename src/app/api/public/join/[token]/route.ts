export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/**
 * TEAM-3 — a new starter fills in their own paperwork from the private link the owner sent. It writes only to the person the
 * link was made for, never shows back what was typed (a forwarded link gives away nothing), and never overwrites a bank
 * account already on file. A tax file number is not asked for: the ATO's own form takes it.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { logAuditEvent } from '@/lib/audit'
import { clientIp, rateLimit, tooManyRequests } from '@/lib/security/rate-limit'
import { staffAccountNumber } from '@/lib/staff/payroll'
import { patchHr } from '@/lib/staff/person-hr'
import { changePack, loadBusiness, packFromToken, recordStatement, signDoc } from '@/lib/staff/onboarding-store'
import { STATEMENTS, starterSteps, statementsFor } from '@/lib/staff/onboarding'

type Ctx = { params: Promise<{ token: string }> | { token: string } }
const GONE = 'This link no longer works. Ask your employer for a new one.'
const BANK_ON_FILE = 'Your bank details are already on file. To change them, talk to your employer in person.'
const no = (error: string, status = 400) => NextResponse.json({ error }, { status, headers: { 'cache-control': 'no-store' } })

async function _GET(req: Request, { params }: Ctx) {
  const rl = await rateLimit('join:' + clientIp(req), 120, 900, { failClosed: false })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  const a = await packFromToken((await params).token)
  if (!a) return no(GONE, 404)
  const { pack: p, person, doc } = a, biz = await loadBusiness(a.bid)
  return NextResponse.json({
    business: biz.name, abn: biz.abn, logo_url: biz.logo_url, first_name: person.preferred_name || person.first_name, position: person.position, start_date: person.start_date, expires_on: p.expires_on, finished: !!p.finished_at,
    steps: starterSteps(p), first_shift: p.first_shift, bank_last3: p.bank_last3, bank_on_file: !!staffAccountNumber(person), tax: p.tax?.how ?? null, super: p.super?.choice ?? null, default_fund: doc.settings.default_fund, checklist: p.checklist.map(c => c.text),
    statements: statementsFor(p.employment_type, p.fixed_term).map(id => ({ id, ...STATEMENTS[id], opened: !!p.statements[id]?.opened_at, have_it: !!p.statements[id]?.have_it_at })),
    docs: p.docs.map(d => ({ id: d.id, name: d.name, kind: d.kind, text: d.text, hash: d.hash, signed_at: d.signed?.at ?? null })),
  }, { headers: { 'cache-control': 'no-store' } })
}

const t = (max: number) => z.string().trim().max(max)
const Step = z.discriminatedUnion('step', [
  z.object({ step: z.literal('details'), preferred_name: t(60).optional(), date_of_birth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), mobile: t(30).min(8), email: t(120).email(), emergency_name: t(80).min(2), emergency_phone: t(30).min(8), emergency_relationship: t(40).optional() }),
  z.object({ step: z.literal('bank'), account_name: t(80).min(2), bsb: z.string().transform(s => s.replace(/\D/g, '')).pipe(z.string().length(6)), account_number: z.string().transform(s => s.replace(/\D/g, '')).pipe(z.string().min(5).max(9)) }),
  z.object({ step: z.literal('tax'), how: z.enum(['online', 'paper']) }),
  z.object({ step: z.literal('super'), choice: z.enum(['own', 'default', 'unsure']), fund_name: t(100).optional(), usi: t(30).optional(), member_number: t(40).optional() }),
  z.object({ step: z.literal('statement'), id: z.enum(['fwis', 'ceis', 'ftcis']), have_it: z.boolean() }),
  z.object({ step: z.literal('sign'), doc_id: z.string(), hash: z.string().length(64), name: t(120).min(2), signature: z.string().max(300_000).nullable(), agreed: z.literal(true) }),
])
async function _POST(req: Request, { params }: Ctx) {
  const ip = clientIp(req), rl = await rateLimit('join-save:' + ip, 60, 900, { failClosed: true })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  const a = await packFromToken((await params).token)
  if (!a) return no(GONE, 404)
  const parsed = await validateBody(req, Step)
  if ('error' in parsed) return parsed.error
  const b = parsed.data, { bid, pack, person, today } = a, now = new Date().toISOString()
  const write = async (patch: Record<string, unknown>, onlyIfNoBank = false) => {
    let q = supabaseAdmin.from('staff_members').update({ ...patch, updated_at: now }).eq('id', person.id).eq('business_id', bid)
    // Still empty at the moment of writing, not only when the page was opened.
    if (onlyIfNoBank) q = person.bank_account_number == null ? q.is('bank_account_number', null) : q.eq('bank_account_number', person.bank_account_number)
    const { data, error } = await q.select('id')
    if (error) return 'That could not be saved. Please try again.'
    return (data ?? []).length ? null : BANK_ON_FILE
  }
  const save = async (change: Parameters<typeof changePack>[2]) => { const r = await changePack(bid, pack.id, change); return 'error' in r ? no(r.error, r.status) : NextResponse.json({ ok: true, steps: starterSteps(r.pack), finished: !!r.pack.finished_at }) }

  if (b.step === 'details') {
    const age = Number(today.slice(0, 4)) - Number(b.date_of_birth.slice(0, 4))
    if (b.date_of_birth >= today || age > 100 || age < 10) return no('Check your date of birth.')
    const err = await write({ ...(b.preferred_name ? { preferred_name: b.preferred_name } : {}), date_of_birth: b.date_of_birth, mobile: b.mobile, personal_email: b.email, emergency_contact_name: b.emergency_name, emergency_contact_phone: b.emergency_phone, emergency_contact_relationship: b.emergency_relationship || null })
    return err ? no(err, 500) : save(p => ({ ...p, details_at: now }))
  }
  if (b.step === 'bank') {
    if (staffAccountNumber(person)) return no(BANK_ON_FILE, 409)
    const err = await write({ bank_account_name: b.account_name, bank_bsb: b.bsb, bank_account_number: b.account_number }, true)
    return err ? no(err, 409) : save(p => ({ ...p, bank_at: now, bank_last3: b.account_number.slice(-3) }))
  }
  if (b.step === 'tax') return save(p => ({ ...p, tax: { how: b.how, at: now } }))
  if (b.step === 'super') {
    if (b.choice === 'own') {
      if (!b.fund_name || !b.member_number) return no('Your fund’s name and your member number are both needed. They are on your fund’s app or a letter from them.')
      const r = await patchHr(bid, person.id, { super_fund: { name: b.fund_name, usi: b.usi || null, member_number: b.member_number } })
      if ('error' in r) return no('That could not be saved. Please try again.', 500)
    }
    return save(p => ({ ...p, super: { choice: b.choice, at: now } }))
  }
  if (b.step === 'statement') {
    if (!statementsFor(pack.employment_type, pack.fixed_term).includes(b.id)) return no('That statement is not part of your paperwork.')
    if (b.have_it) await recordStatement(bid, person.id, b.id, today)
    return save(p => ({ ...p, statements: { ...p.statements, [b.id]: { opened_at: p.statements[b.id]?.opened_at ?? now, have_it_at: b.have_it ? p.statements[b.id]?.have_it_at ?? now : p.statements[b.id]?.have_it_at ?? null } } }))
  }
  const r = await signDoc({ bid, pack, person }, { doc_id: b.doc_id, hash: b.hash, name: b.name, signature: b.signature, ip, device: req.headers.get('user-agent') ?? 'unknown device' })
  if ('error' in r) return no(r.error, r.status)
  const signed = r.pack.docs.find(d => d.id === b.doc_id)!
  await logAuditEvent(supabaseAdmin, { businessId: bid, userId: null, action: 'team.document_signed', resourceType: 'staff_member', resourceId: person.id, request: req, metadata: { document: signed.name, text_sha256: signed.hash, record_sha256: signed.signed?.record_hash } })
  return NextResponse.json({ ok: true, steps: starterSteps(r.pack), finished: !!r.pack.finished_at })
}
export const GET = withErrorCapture('public/join', _GET)
export const POST = withErrorCapture('public/join', _POST)
