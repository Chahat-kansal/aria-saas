/**
 * TEAM-3 — onboarding, stored. One document per business (agent_settings 'team_onboarding', the shared compare-and-swap
 * writer). A signed document is written once to the private bucket and never changed; its fingerprint is kept here, so a
 * copy that was altered is caught when it is opened. Server only.
 */
import { createHash, randomUUID } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { addDaysYmd, formatAuDate } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { publicOrigin } from '@/lib/public/site-url'
import { venueToday } from './schedule-week'
import { staffAccountNumber } from './payroll'
import { readHr } from './person-hr'
import { BUCKET } from './staff-docs'
import { makeLink, readLink } from './private-link'
import { AGREE_WORDS, fillTemplate, LINK_DAYS, linkOpen, normaliseOnboarding, starterSteps, TAG_WORDS, type OnboardingDoc, type Pack, type StatementId } from './onboarding'

export const sha256 = (s: string | Uint8Array) => createHash('sha256').update(s).digest('hex')
export const loadOnboarding = async (bid: string): Promise<OnboardingDoc> => normaliseOnboarding((await loadDoc(bid, 'team_onboarding')).config)
export const todayFor = async (bid: string) => venueToday(await resolveBusinessTimezone(bid))
export const joinUrl = (bid: string, p: Pick<Pack, 'id' | 'v'>) => publicOrigin() + '/join/' + makeLink('join', bid, p.id, p.v)

export interface Starter { id: string; first_name: string; last_name: string; preferred_name: string | null; position: string; employment_type: string | null; status: string | null; start_date: string | null; end_date: string | null; pay_rate_cents: number | null; mobile: string | null; personal_email: string | null; bank_bsb: string | null; bank_account_number: string | null; bank_account: string | null; right_to_work_verified: boolean | null; right_to_work_verified_date: string | null; custom_fields: unknown }
const STARTER = 'id,first_name,last_name,preferred_name,position,employment_type,status,start_date,end_date,pay_rate_cents,mobile,personal_email,bank_bsb,bank_account_number,bank_account,right_to_work_verified,right_to_work_verified_date,custom_fields'
export async function loadStarters(bid: string): Promise<Starter[]> {
  const { data, error } = await supabaseAdmin.from('staff_members').select(STARTER).eq('business_id', bid).neq('status', 'terminated').order('first_name')
  if (error) throw new Error('staff_members read failed: ' + error.message)
  return ((data ?? []) as unknown as Starter[]).filter(s => !s.end_date)
}
export async function loadBusiness(bid: string): Promise<{ name: string; legal: string; abn: string | null; logo_url: string | null; slug: string | null }> {
  const { data, error } = await supabaseAdmin.from('businesses').select('name,trading_name,legal_name,abn,logo_url,slug').eq('id', bid).limit(1).maybeSingle()
  if (error) throw new Error('businesses read failed: ' + error.message)
  const b = (data ?? {}) as Record<string, string | null>
  return { name: b.trading_name || b.name || 'Your employer', legal: b.legal_name || b.trading_name || b.name || '', abn: b.abn ?? null, logo_url: b.logo_url ?? null, slug: b.slug ?? null }
}
const TYPES: Record<string, string> = { full_time: 'full-time', part_time: 'part-time', casual: 'casual' }

export type Fail = { error: string; status: number }
/** Changes one pack, or says why not. `change` returns a sentence to refuse. */
export async function changePack(bid: string, packId: string, change: (p: Pack, d: OnboardingDoc) => Pack | string): Promise<{ pack: Pack } | Fail> {
  const { result } = await mutateDoc<OnboardingDoc, Pack | string>(bid, 'team_onboarding', normaliseOnboarding, d => {
    const cur = d.packs[packId]
    if (!cur) return { doc: d, result: 'That paperwork was not found.' }
    const next = change(cur, d)
    if (typeof next === 'string') return { doc: d, result: next }
    if (!next.finished_at && starterSteps(next).every(s => s.done)) next.finished_at = new Date().toISOString()
    return { doc: { ...d, packs: { ...d.packs, [packId]: next } }, result: next }
  })
  return typeof result === 'string' || !result ? { error: result || 'That paperwork was not found.', status: 409 } : { pack: result }
}

export interface StartInput { staff_member_id: string; template_ids: string[]; fixed_term: boolean; first_shift: string }
export async function startPack(bid: string, i: StartInput): Promise<{ pack: Pack } | Fail> {
  const [people, biz, today, doc] = await Promise.all([loadStarters(bid), loadBusiness(bid), todayFor(bid), loadOnboarding(bid)])
  const s = people.find(p => p.id === i.staff_member_id)
  if (!s) return { error: 'That person is not on your team.', status: 404 }
  const hr = readHr(s.custom_fields), week = hr.week_hours ?? (s.employment_type === 'full_time' ? 38 : null)
  const vars = { business: biz.legal, abn: biz.abn, full_name: `${s.first_name} ${s.last_name}`.trim(), first_name: s.preferred_name || s.first_name, position: s.position, employment_type: TYPES[s.employment_type ?? ''] ?? null, start_date: s.start_date ? formatAuDate(s.start_date) : null, pay_rate: s.pay_rate_cents ? '$' + (s.pay_rate_cents / 100).toFixed(2) : null, week_hours: week ? String(week) : null }
  const picked = i.template_ids.map(id => doc.settings.templates.find(t => t.id === id))
  if (picked.some(t => !t)) return { error: 'One of those documents no longer exists. Reload the page.', status: 400 }
  const filled = picked.map(t => ({ t: t!, ...fillTemplate(t!.body, vars) }))
  const missing = [...new Set(filled.flatMap(f => f.missing))]
  if (missing.length) return { error: `Not sent: the ${missing.map(m => TAG_WORDS[m] ?? `“${m}”`).join(', ')} ${missing.length > 1 ? 'are' : 'is'} not filled in, and nobody should sign a document with a gap in it. Add ${missing.length > 1 ? 'them' : 'it'} on ${s.first_name}’s profile${missing.includes('abn') || missing.includes('business') ? ' or in your business details' : ''}, then try again.`, status: 400 }
  const onFile = staffAccountNumber(s)   // someone already paid keeps their account; that step is done
  const pack: Pack = {
    id: randomUUID(), v: 1, staff_member_id: s.id, created_at: new Date().toISOString(), expires_on: addDaysYmd(today, LINK_DAYS), closed_at: null, finished_at: null,
    employment_type: s.employment_type, fixed_term: i.fixed_term, first_shift: i.first_shift.trim().slice(0, 600),
    docs: filled.map(f => ({ id: randomUUID(), name: f.t.name, kind: f.t.kind, text: f.text, hash: sha256(f.text), signed: null })),
    details_at: null, bank_at: onFile ? new Date().toISOString() : null, bank_last3: onFile ? onFile.slice(-3) : null, tax: null, super: null, statements: {},
    work_rights_on: s.right_to_work_verified ? s.right_to_work_verified_date : null, tax_seen_on: null, checklist: doc.settings.checklist.map(text => ({ text, done_on: null })),
  }
  const { result } = await mutateDoc<OnboardingDoc, string>(bid, 'team_onboarding', normaliseOnboarding, d => {
    if (Object.values(d.packs).some(p => p.staff_member_id === s.id && linkOpen(p, today) && !p.finished_at)) return { doc: d, result: `${s.first_name} already has a link that works. Copy it, or stop it first.` }
    return { doc: { ...d, packs: { ...d.packs, [pack.id]: pack } }, result: '' }
  })
  return result ? { error: result, status: 409 } : { pack }
}

/** The pack behind a link. One answer for wrong, old, stopped and expired, so a link says nothing about who exists. */
export async function packFromToken(token: string): Promise<{ bid: string; pack: Pack; doc: OnboardingDoc; person: Starter; today: string } | null> {
  const t = readLink('join', token)
  if (!t) return null
  const [doc, today, people] = await Promise.all([loadOnboarding(t.businessId), todayFor(t.businessId), loadStarters(t.businessId)])
  const pack = doc.packs[t.id], person = people.find(p => p.id === pack?.staff_member_id)
  return pack && person && pack.v === t.version && linkOpen(pack, today) ? { bid: t.businessId, pack, doc, person, today } : null
}

export async function recordStatement(bid: string, staffId: string, id: StatementId, on: string): Promise<void> {
  await mutateDoc<OnboardingDoc>(bid, 'team_onboarding', normaliseOnboarding, d => {
    const had = d.given[staffId]?.[id] ?? []
    return { doc: had.includes(on) ? d : { ...d, given: { ...d.given, [staffId]: { ...d.given[staffId], [id]: [...had, on].sort() } } } }
  })
}

export interface SignedRecord { business: string; abn: string | null; person: string; document: string; text: string; text_sha256: string; agreed: string; signed_name: string; signed_at: string; signature_png: string | null; ip: string; device: string }
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47])
/** The drawn signature as real PNG bytes, or null when it is not one. */
export function signaturePng(dataUrl: string): Buffer | null {
  const m = dataUrl.match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/)
  if (!m || m[1].length > 280_000) return null
  const b = Buffer.from(m[1], 'base64')
  return b.length > 120 && b.subarray(0, 4).equals(PNG) ? b : null
}
const signedPath = (bid: string, packId: string, file: string) => `onboarding/${bid}/${packId}/${file}.json`

export async function signDoc(a: { bid: string; pack: Pack; person: Starter }, i: { doc_id: string; hash: string; name: string; signature: string | null; ip: string; device: string }): Promise<{ pack: Pack } | Fail> {
  const d = a.pack.docs.find(x => x.id === i.doc_id)
  if (!d) return { error: 'That document was not found.', status: 404 }
  if (d.signed) return { error: 'You have already signed this one.', status: 409 }
  if (d.hash !== i.hash || sha256(d.text) !== d.hash) return { error: 'This document has changed since you opened it. Reload the page and read it again.', status: 409 }
  const png = i.signature ? signaturePng(i.signature) : null
  if (i.signature && !png) return { error: 'Your signature could not be read. Clear it and draw it again.', status: 400 }
  const biz = await loadBusiness(a.bid), at = new Date().toISOString(), file = randomUUID()
  const record: SignedRecord = { business: biz.legal, abn: biz.abn, person: `${a.person.first_name} ${a.person.last_name}`.trim(), document: d.name, text: d.text, text_sha256: d.hash, agreed: AGREE_WORDS, signed_name: i.name.trim(), signed_at: at, signature_png: png ? png.toString('base64') : null, ip: i.ip, device: i.device.slice(0, 200) }
  const body = JSON.stringify(record)
  const { error } = await supabaseAdmin.storage.from(BUCKET).upload(signedPath(a.bid, a.pack.id, file), new TextEncoder().encode(body), { contentType: 'application/json', upsert: false })
  if (error) return { error: 'Your signature could not be saved. Nothing was signed. Please try again.', status: 500 }
  return changePack(a.bid, a.pack.id, p => {
    const cur = p.docs.find(x => x.id === d.id)
    if (!cur || cur.signed) return 'You have already signed this one.'
    return { ...p, docs: p.docs.map(x => (x.id === d.id ? { ...x, text: '', signed: { at, name: i.name.trim(), drawn: !!png, file, record_hash: sha256(body) } } : x)) }
  })
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
/** The signed copy as a page to read or print. Refuses to show a file whose fingerprint no longer matches. */
export async function signedPage(bid: string, pack: Pack, docId: string, timezone: string): Promise<{ html: string } | Fail> {
  const d = pack.docs.find(x => x.id === docId)
  if (!d?.signed) return { error: 'That document has not been signed.', status: 404 }
  const { data, error } = await supabaseAdmin.storage.from(BUCKET).download(signedPath(bid, pack.id, d.signed.file))
  if (error || !data) return { error: 'The signed copy could not be opened.', status: 404 }
  const body = await data.text()
  if (sha256(body) !== d.signed.record_hash) return { error: 'This copy does not match what was signed, so it is not shown. Contact support.', status: 409 }
  const r = JSON.parse(body) as SignedRecord
  const when = new Intl.DateTimeFormat('en-AU', { dateStyle: 'full', timeStyle: 'long', timeZone: timezone }).format(new Date(r.signed_at))
  return { html: `<!doctype html><html lang="en-AU"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(r.document)}, signed by ${esc(r.signed_name)}</title><style>body{font:16px/1.6 Arial,sans-serif;max-width:720px;margin:0 auto;padding:24px 16px;color:#111;background:#fff}pre{white-space:pre-wrap;font:inherit;overflow-wrap:anywhere}hr{border:0;border-top:1px solid #bbb;margin:24px 0}small{color:#444;overflow-wrap:anywhere}img{max-width:320px;width:100%;border-bottom:1px solid #111}</style><h1 style="font-size:22px">${esc(r.document)}</h1><pre>${esc(r.text)}</pre><hr><p>${esc(r.agreed)}</p>${r.signature_png ? `<img alt="Signature" src="data:image/png;base64,${r.signature_png}">` : '<p>Signed by typing their name.</p>'}<p><b>${esc(r.signed_name)}</b><br>${esc(when)}</p><p>For ${esc(r.business)}${r.abn ? ', ABN ' + esc(r.abn) : ''}. Sent to ${esc(r.person)} on a private link.</p><small>Document fingerprint (SHA-256): ${r.text_sha256}<br>Record fingerprint: ${d.signed.record_hash}<br>Signed from ${esc(r.ip)}, ${esc(r.device)}</small></html>` }
}
export const PAGE_HEADERS = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store', 'content-security-policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'", 'x-robots-tag': 'noindex' }
