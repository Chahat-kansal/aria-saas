import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { decryptCustomerPII } from '@/lib/aria/customer-pii'
import { toE164AU } from '@/lib/phone'
import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { balanceOf, money } from '@/lib/accounts/rules'
import { entries } from '@/lib/accounts/ledger'
import { loadDeposits } from '@/lib/bookings/deposit-store'
import { toSendBack } from '@/lib/bookings/deposit-rules'
import { loadWait } from '@/lib/bookings/waitlist'
import { isLive, normaliseWait, type WaitDoc } from '@/lib/bookings/waitlist-rules'
import { mutateDoc } from '@/lib/inbox/store'
import { ARIA_GROUP, NOT_REACHED, PARTS, RECORDS, TEXTS, type Key, type Part } from './person-parts'

/**
 * M92 — one customer of one shop: found, shown, exported, removed. Server only; the routes check that it is the owner.
 *
 * look() only reads. remove() reads the same list again, does exactly what it says, and does the customer record last, so a removal that stopped
 * half-way can be pressed again. It is OFF until ARIA_PERSON_REMOVAL=on is set; look() and the export work without it.
 *
 * GUIDANCE READ (2 Jan 2027, listed in docs/aria/RUN-MS-SOLID.md): OAIC APP guidelines chapters 11 and 12; ATO record keeping.
 */
type Row = Record<string, unknown>
const db = () => supabaseAdmin as unknown as SupabaseClient
export const removalOn = (env: Record<string, string | undefined> = process.env): boolean => env.ARIA_PERSON_REMOVAL === 'on'
/** What the owner types. */
export const WORD = 'REMOVE'

export type Who = { kind: 'customer' | 'crm'; id: string } | { kind: 'contact'; contact: string }
export interface Found { who: Who; name: string; phone: string | null; email: string | null; from: string }
export interface Line { group: string; label: string; count: number; what: 'removed' | 'name taken off' | 'stays'; why: string | null }
export interface Look {
  name: string; phone: string | null; email: string | null
  lines: Line[]; holds: string[]; notes: string[]; not_reached: string[]
  /** Changes when anything on the list does. remove() refuses a list the owner has not seen. */
  seen: string
}
export class PersonError extends Error { constructor(message: string, readonly status = 400) { super(message) } }

const must = <T,>(what: string, r: { data: T | null; error: { message: string } | null }): T => { if (r.error) throw new Error(`${what} could not be read: ${r.error.message}`); return r.data as T }
const like = (v: string) => v.replace(/[\\%_]/g, x => '\\' + x)
const uuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
/** One number, the ways it may have been written down. */
export function waysToWrite(phone: string): string[] {
  const e = toE164AU(phone), out = new Set([phone.trim()])
  if (e) { const d = e.replace(/^\+61/, ''); for (const x of [e, e.slice(1), '0' + d]) out.add(x); if (d.length === 9) { const z = '0' + d; out.add(z.startsWith('04') ? `${z.slice(0, 4)} ${z.slice(4, 7)} ${z.slice(7)}` : `${z.slice(0, 2)} ${z.slice(2, 6)} ${z.slice(6)}`); if (z.startsWith('04')) out.add(`+61 ${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`) } }
  return [...out].filter(Boolean)
}

const CUSTOMER = 'id, name, phone, email, name_enc, phone_enc, email_enc, notes_enc, loyalty_identity_id, merged_into, deleted_at, created_at, current_balance_cents'
const person = (r: Row, bid: string) => { const p = decryptCustomerPII(r, bid); return { name: p.name ?? '', phone: p.phone, email: p.email } }

/** By name, phone or email, in the customer list, the older list, bookings and the waitlist. */
export async function find(bid: string, text: string): Promise<Found[]> {
  const t = text.trim(); if (t.length < 3) throw new PersonError('Type at least three letters or numbers.')
  const phones = /^[\d\s+()-]{6,}$/.test(t) ? waysToWrite(t) : [], q = `%${like(t)}%`
  const ask = async (table: string, cols: string, name: string, phone: string, email: string, extra: (x: any) => any = x => x): Promise<Row[]> => {
    const base = () => extra(db().from(table).select(cols).eq('business_id', bid))
    const got = await Promise.all(phones.length ? [base().in(phone, phones).limit(50)] : [base().ilike(name, q).limit(50), base().ilike(email, q).limit(50)])
    return got.flatMap(r => must<Row[]>(table, r) ?? [])
  }
  const [pos, crm, books, guests, wait] = await Promise.all([
    ask('pos_customers', CUSTOMER, 'name', 'phone', 'email', x => x.is('deleted_at', null)), ask('customers', 'id, name, phone, email', 'name', 'phone', 'email'),
    ask('bookings', 'id, customer_name, customer_phone, customer_email', 'customer_name', 'customer_phone', 'customer_email'), ask('bookings', 'id, visitor_name, visitor_phone, visitor_email', 'visitor_name', 'visitor_phone', 'visitor_email'), loadWait(bid),
  ])
  const out: Found[] = [], known = new Set<string>()
  const add = (f: Found) => {
    const marks = [f.phone && (toE164AU(f.phone) ?? f.phone), f.email?.toLowerCase()].filter(Boolean) as string[]
    if (f.who.kind !== 'customer' && marks.some(m => known.has(m))) return
    if (out.some(o => JSON.stringify(o.who) === JSON.stringify(f.who))) return
    marks.forEach(m => known.add(m)); out.push(f)
  }
  for (const r of pos) add({ who: { kind: 'customer', id: String(r.id) }, ...person(r, bid), from: 'Customer' })
  for (const r of crm) if (r.name !== 'Removed customer') add({ who: { kind: 'crm', id: String(r.id) }, name: String(r.name ?? ''), phone: r.phone as string | null, email: r.email as string | null, from: 'Customer list' })
  const contact = (name: unknown, phone: unknown, email: unknown, from: string) => { const c = String(phone || email || ''); if (c) add({ who: { kind: 'contact', contact: c }, name: String(name ?? ''), phone: (phone as string | null) ?? null, email: (email as string | null) ?? null, from }) }
  for (const r of books) contact(r.customer_name, r.customer_phone, r.customer_email, 'Booking')
  for (const r of guests) contact(r.visitor_name, r.visitor_phone, r.visitor_email, 'Booking')
  for (const w of wait.list) if (w.phone && (phones.includes(w.phone) || w.name.toLowerCase().includes(t.toLowerCase()))) contact(w.name, w.phone, null, 'Waitlist')
  // A number or address nobody is filed under can still have been texted or emailed.
  if (out.length === 0 && (phones.length || /^\S+@\S+\.\S+$/.test(t))) add({ who: { kind: 'contact', contact: t }, name: '', phone: phones.length ? t : null, email: phones.length ? null : t, from: 'Only this number or address' })
  return out.slice(0, 20)
}

interface Keys { name: string; phone: string | null; email: string | null; customer: string[]; crm: string[]; phoneKeys: string[]; emailKeys: string[]; member: string[]; identity: string[]; records: Row[]; notes: string[]; words: string[] }
async function keysOf(bid: string, who: Who): Promise<Keys> {
  const notes: string[] = []
  let records: Row[] = [], crm: Row[] = [], name = '', phone: string | null = null, email: string | null = null
  if (who.kind === 'contact') { if (/@/.test(who.contact)) email = who.contact.trim(); else phone = who.contact.trim() }
  else {
    if (!uuid(who.id)) throw new PersonError('This customer was not found.', 404)
    const r = must<Row | null>('the customer', await db().from(who.kind === 'customer' ? 'pos_customers' : 'customers').select(who.kind === 'customer' ? CUSTOMER : 'id, name, phone, email').eq('id', who.id).eq('business_id', bid).maybeSingle() as never)
    if (!r) throw new PersonError('This customer was not found.', 404)
    ;({ name, phone, email } = who.kind === 'customer' ? person(r, bid) : { name: String(r.name ?? ''), phone: (r.phone as string | null) ?? null, email: (r.email as string | null) ?? null })
    if (who.kind === 'customer') records = [r, ...(must<Row[]>('joined records', await allRows<Row>(db().from('pos_customers').select(CUSTOMER).eq('business_id', bid).eq('merged_into', who.id).order('id') as never)) ?? [])]
    else crm = [r]
  }
  let phoneKeys = [...new Set([phone, ...records.map(r => person(r, bid).phone)].flatMap(x => x ? waysToWrite(x) : []))], emailKeys = [...new Set([email, ...records.map(r => person(r, bid).email)].flatMap(x => x ? [x.trim(), x.trim().toLowerCase()] : []))]
  // A family can share one number. What is only tied to the number then might be somebody else's, so it is left alone, and the owner is told.
  const mine = new Set([...records, ...crm].map(r => r.id)), same = async (table: string, col: string, keys: string[]) => keys.length ? (must<Row[]>(table, await db().from(table).select(table === 'customers' ? 'id, name' : 'id, name, merged_into, deleted_at').eq('business_id', bid).in(col, keys) as never) ?? []).filter(r => !mine.has(r.id) && !r.deleted_at && !mine.has(r.merged_into)) : []
  for (const [what, col] of [['phone number', 'phone'], ['email address', 'email']] as const) {
    const keys = col === 'phone' ? phoneKeys : emailKeys, [others, list] = await Promise.all([same('pos_customers', col, keys), same('customers', col, keys)])
    const strangers = who.kind === 'contact' ? others.length > 1 : others.length > 0
    if (who.kind === 'contact' && others.length === 1 && records.length === 0) return keysOf(bid, { kind: 'customer', id: String(others[0].id) })
    if (strangers) { notes.push(`Another customer has the same ${what}. Anything tied only to that ${what} is left alone, because it may be theirs. Look at the other customer too.`); if (col === 'phone') phoneKeys = []; else emailKeys = [] }
    else for (const r of list) if (!crm.some(x => x.id === r.id)) { crm.push(r); mine.add(r.id) }
  }
  const customer = records.map(r => String(r.id)), identity = [...new Set(records.map(r => r.loyalty_identity_id).filter(Boolean))] as string[]
  const links = customer.length ? must<Row[]>('community links', await allRowsFor<Row>(customer, some => db().from('community_member_loyalty_links').select('id, member_id').eq('business_id', bid).in('customer_id', some).order('id') as never)) ?? [] : []
  const full = name.trim().split(/\s+/).length > 1 && name.trim().length >= 5 ? name.trim() : null
  const namesakes = full ? (must<Row[]>('names', await allRows<Row>(db().from('pos_customers').select('id, name, deleted_at').eq('business_id', bid).ilike('name', like(full)).order('id') as never)) ?? []).filter(r => !mine.has(r.id) && !r.deleted_at && String(r.name).toLowerCase() === full.toLowerCase()).length : 0
  if (name && !full) notes.push(`“${name}” is one short name, so what Aria wrote is searched for the phone number and email only.`)
  if (namesakes) notes.push(`Another customer is also called ${full}, so what Aria wrote is searched for the phone number and email only.`)
  return { name, phone, email, customer, crm: crm.map(r => String(r.id)), phoneKeys, emailKeys, member: [...new Set(links.map(l => String(l.member_id)))], identity, records, notes, words: [...(full && !namesakes ? [full] : []), ...phoneKeys.filter(x => x.replace(/\D/g, '').length >= 8), ...emailKeys] }
}

/** The rows of one part, each once. */
async function rowsOf(bid: string, k: Keys, part: Part, cols: string): Promise<Row[]> {
  const ids: Record<Key, string[]> = { customer: k.customer, crm: k.crm, phone: k.phoneKeys, email: k.emailKeys, member: k.member, identity: k.identity }, out = new Map<unknown, Row>()
  const shop = part.shop === undefined ? 'business_id' : part.shop
  for (const [col, key] of part.by) {
    if (!ids[key].length) continue
    const got = must<Row[]>(part.label, key === 'email'
      ? await allRows<Row>((q => (shop ? q.eq(shop, bid) : q).ilike(col, like(k.emailKeys[k.emailKeys.length - 1])).order('id'))(db().from(part.table).select(cols)) as never)
      : await allRowsFor<Row>(ids[key], some => (q => (shop ? q.eq(shop, bid) : q).in(col, some).order('id'))(db().from(part.table).select(cols)) as never)) ?? []
    for (const r of got) out.set(r.id, r)
  }
  let rows = [...out.values()]
  if (part.through && rows.length) {
    const [col, table, owner] = part.through, ours = new Set((must<Row[]>(part.label, await allRowsFor<Row>(rows.map(r => r[col]), some => db().from(table).select('id').eq(owner, bid).in('id', some).order('id') as never)) ?? []).map(r => r.id))
    rows = rows.filter(r => ours.has(r[col]))
  }
  return rows
}

/** Money either way, or something not finished: the record stays until it is. */
async function holdsOf(bid: string, k: Keys): Promise<string[]> {
  if (!k.customer.length) return []
  const holds: string[] = [], of = async (table: string, cols: string) => must<Row[]>(table, await allRowsFor<Row>(k.customer, some => db().from(table).select(cols).eq('business_id', bid).in('customer_id', some).order('id') as never)) ?? []
  const [lines, notes, loaded, laybys] = await Promise.all([Promise.all(k.customer.map(id => entries(bid, id))), of('pos_store_credits', 'id, balance, is_active'), of('loyalty_preload_accounts', 'id, balance'), of('pos_laybys', 'id, status')])
  const owes = balanceOf(lines.flat()); let copy = 0; for (const r of k.records) copy += Number(r.current_balance_cents) || 0
  if (owes > 0) holds.push(`They owe you ${money(owes)} on their account.`)
  else if (owes < 0) holds.push(`You owe them ${money(-owes)} on their account.`)
  else if (lines.flat().length === 0 && copy !== 0) holds.push(`Their record shows ${money(Math.abs(copy))} on account, with no lines behind it. Put that right first.`)
  let credit = 0; for (const r of notes) if (r.is_active !== false) credit += Number(r.balance) || 0
  for (const r of loaded) credit += Number(r.balance) || 0
  if (credit > 0.005) holds.push(`You hold ${money(Math.round(credit * 100))} of store credit for them.`)
  const open = laybys.filter(l => !['completed', 'cancelled', 'voided'].includes(String(l.status))).length
  if (open) holds.push(open === 1 ? 'A layby is not finished.' : `${open} laybys are not finished.`)
  return holds
}

interface Step { part: Part; go: unknown[]; stay: Map<string, number>; rows: Row[] }
interface TextHit { at: number; id: unknown; patch: Row | null }
interface Plan { k: Keys; holds: string[]; steps: Step[]; records: Step[]; texts: TextHit[]; waiting: string[]; seated: string[] }

const escaped = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Exported for its test: the words out of a value of any shape, the shape unchanged. */
export function without(value: unknown, words: string[]): unknown {
  if (!words.length) return value
  const re = new RegExp([...words].sort((a, b) => b.length - a.length).map(w => (/^\w/.test(w) ? '(?<![\\w@.])' : '') + escaped(w) + (/\w$/.test(w) ? '(?![\\w])' : '')).join('|'), 'gi')
  const go = (v: unknown): unknown => typeof v === 'string' ? v.replace(re, '[removed]') : Array.isArray(v) ? v.map(go) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([a, b]) => [String(go(a)), go(b)])) : v
  return go(value)
}
async function textHits(bid: string, words: string[]): Promise<TextHit[]> {
  const hits: TextHit[] = []
  if (!words.length) return hits
  for (let at = 0; at < TEXTS.length; at++) {
    const t = TEXTS[at]
    // A page at a time, and only the hits are held: a shop's chats can be long.
    for (let from = 0; ; from += 200) {
      const page = must<Row[]>(t.label, await db().from(t.table).select(['id', ...t.cols].join(', ')).eq('business_id', bid).order('id').range(from, from + 199) as never) ?? []
      for (const r of page) {
        const patch = Object.fromEntries(t.cols.map(c => [c, without(r[c], words)] as const).filter(([c, v]) => JSON.stringify(v) !== JSON.stringify(r[c])))
        if (Object.keys(patch).length) hits.push({ at, id: r.id, patch: t.do === 'scrub' ? patch : null })
      }
      if (page.length < 200) break
    }
  }
  return hits
}

async function plan(bid: string, who: Who, now: number): Promise<Plan> {
  const k = await keysOf(bid, who), holds = await holdsOf(bid, k), deposits = (await loadDeposits(bid)).deposits
  const back = new Set(Object.entries(deposits).filter(([, d]) => toSendBack(d) > 0).map(([id]) => id))
  const step = async (part: Part, whole: string | null): Promise<Step> => {
    const cols = ['id', ...new Set([...(part.only ? part.by.map(b => b[0]) : []), ...(part.through ? [part.through[0]] : []), ...(part.cols ?? [])])].join(', ')
    const rows = await rowsOf(bid, k, part, cols), stay = new Map<string, number>(), go: unknown[] = []
    for (const r of rows) {
      const why = whole ?? (part.do === 'keep' ? part.why! : part.stays?.(r, now, back) ?? (holds.length && part.table === 'pos_sales' && ['account', 'preload'].includes(String(r.payment_subtype)) ? 'Part of what is still owed.' : null))
      if (why) stay.set(why, (stay.get(why) ?? 0) + 1); else go.push(r.id)
    }
    return { part, go, stay, rows }
  }
  const steps: Step[] = []
  for (const part of PARTS) steps.push(await step(part, null))
  // The name also stays where it is needed for an unpaid invoice of theirs or a booking still to come: those rows carry their own copy.
  const records = await Promise.all(RECORDS.map(part => step(part, holds.length ? 'Stays until this is settled: ' + holds.join(' ') : null)))
  const wait = (await loadWait(bid)).list.filter(w => w.phone && k.phoneKeys.includes(w.phone))
  return { k, holds, steps, records, texts: await textHits(bid, k.words), waiting: wait.filter(w => !(isLive(w) && w.offer?.booking_id)).map(w => w.id), seated: wait.filter(w => isLive(w) && w.offer?.booking_id).map(w => w.id) }
}

function shown(p: Plan): Look {
  const lines: Line[] = []
  const say = (s: Step) => {
    if (s.go.length) lines.push({ group: s.part.group, label: s.part.label, count: s.go.length, what: s.part.do === 'delete' || RECORDS.includes(s.part) ? 'removed' : 'name taken off', why: s.part.table === 'pos_sales' ? 'The sale itself stays, for tax.' : null })
    s.stay.forEach((count, why) => lines.push({ group: s.part.group, label: s.part.label, count, what: 'stays', why }))
  }
  p.records.forEach(say); p.steps.forEach(say)
  if (p.waiting.length) lines.push({ group: 'Bookings', label: 'Waitlist', count: p.waiting.length, what: 'removed', why: null })
  if (p.seated.length) lines.push({ group: 'Bookings', label: 'Waitlist', count: p.seated.length, what: 'stays', why: 'They are being offered a table now.' })
  const texts = new Map<string, Line>()
  for (const h of p.texts) { const t = TEXTS[h.at], key = t.label + t.do, had = texts.get(key); if (had) had.count++; else texts.set(key, { group: ARIA_GROUP, label: t.label, count: 1, what: t.do === 'delete' ? 'removed' : 'name taken off', why: null }) }
  lines.push(...texts.values())
  const seen = createHash('sha256').update(JSON.stringify([lines, p.holds])).digest('hex').slice(0, 32)
  return { name: p.k.name, phone: p.k.phone, email: p.k.email, lines, holds: p.holds, notes: p.k.notes, not_reached: NOT_REACHED, seen }
}

/** The list. Reads only. */
export const look = async (bid: string, who: Who, now = Date.now()): Promise<Look> => shown(await plan(bid, who, now))

const SECRET = /(_enc|_hash|_token|^embedding|^search_tsv|p256dh|^auth)$|token_hash|push_token/
/** Everything kept about them, in full, for the person who asked. Codes and sign-in secrets are left out. */
export async function exportPerson(bid: string, who: Who, now = Date.now()): Promise<{ file: Row; rows: number }> {
  const k = await keysOf(bid, who), sections: Row = {}; let n = 0
  for (const part of [...RECORDS, ...PARTS]) {
    const rows = await rowsOf(bid, k, part, '*'); if (!rows.length) continue
    n += rows.length
    sections[part.table] = { what: part.label, rows: rows.map(r => Object.fromEntries(Object.entries({ ...r, ...(part.table === 'pos_customers' ? decryptCustomerPII(r, bid) : {}) }).filter(([c]) => !SECRET.test(c)))) }
  }
  const wait = (await loadWait(bid)).list.filter(w => w.phone && k.phoneKeys.includes(w.phone)); if (wait.length) { n += wait.length; sections.waitlist = { what: 'Waitlist', rows: wait.map(w => ({ name: w.name, phone: w.phone, people: w.party, date: w.date, time: w.time, joined_at: w.joined_at, state: w.state })) } }
  const counts = new Map<string, number>(); for (const h of await textHits(bid, k.words)) counts.set(TEXTS[h.at].label, (counts.get(TEXTS[h.at].label) ?? 0) + 1)
  return { rows: n, file: { made_at: new Date(now).toISOString(), person: { name: k.name, phone: k.phone, email: k.email }, kept: sections, mentioned_in: Object.fromEntries(counts), notes: [...k.notes, 'Aria’s own notes and your chats that mention them are counted above, not copied here: they can hold other people’s details.'] } }
}

export interface Removed { done: boolean; removed: number; cleaned: number; failed: string | null; left: Look }
/**
 * The real thing. Cannot be undone. `seen` is the list the owner was shown: if it is not the list now, nothing happens.
 * Written down twice in deletion_audit_log, before the first change and after the last, with counts and no personal data.
 */
export async function removePerson(bid: string, userId: string, who: Who, given: { word: string; seen: string }, now = Date.now()): Promise<Removed> {
  if (!removalOn()) throw new PersonError('Removing is not switched on yet. Nothing was changed.', 409)
  if (given.word.trim() !== WORD) throw new PersonError(`Type ${WORD} to go on.`)
  const p = await plan(bid, who, now), list = shown(p)
  if (list.seen !== given.seen) throw new PersonError('Something changed since you opened this list. Nothing was removed. Look at the new list first.', 409)
  const counts = Object.fromEntries([...p.steps, ...p.records].filter(s => s.go.length).map(s => [s.part.table, s.go.length])), stays = Object.fromEntries([...p.steps, ...p.records].filter(s => s.stay.size).map(s => [s.part.table, [...s.stay.values()].reduce((a, b) => a + b, 0)]))
  const note = (action: string, more: Row) => db().from('deletion_audit_log').insert({ table_name: 'one_customer', row_id: p.k.customer[0] ?? p.k.crm[0] ?? null, action, old_data: { planned: counts, stays, held_for_money: p.holds.length > 0, ...more }, performed_by: userId, performed_at: new Date().toISOString(), business_id: bid, reason: 'customer_data_removal' })
  const first = await note('person_removal_started', {}); if (first.error) throw new PersonError('This could not be written in the log, so nothing was removed. Try again.', 500)

  let removed = 0, cleaned = 0, failed: string | null = null
  const inParts = async (ids: unknown[], run: (some: unknown[]) => PromiseLike<{ error: { message: string } | null }>, label: string) => {
    for (let i = 0; i < ids.length; i += 100) { const { error } = await run(ids.slice(i, i + 100)); if (error) { console.error('[person] not removed:', label, error.message); throw new Error(label) } }
  }
  const at = (part: Part, q: any) => { const shop = part.shop === undefined ? 'business_id' : part.shop; return shop ? q.eq(shop, bid) : q }
  const doStep = async (s: Step) => {
    if (!s.go.length) return
    const t = s.part.table
    if (s.part.do === 'delete') { await inParts(s.go, some => at(s.part, db().from(t).delete().in('id', some)), s.part.label); removed += s.go.length; return }
    if (s.part.only) for (const [col, key] of s.part.by) { const ids = new Set(key === 'customer' ? p.k.customer : p.k.crm), rows = s.rows.filter(r => s.go.includes(r.id) && ids.has(String(r[col]))).map(r => r.id); await inParts(rows, some => at(s.part, db().from(t).update({ [col]: null }).in('id', some)), s.part.label) }
    else await inParts(s.go, some => at(s.part, db().from(t).update({ ...s.part.set, ...(t === 'pos_customers' ? { deleted_at: new Date().toISOString() } : {}) }).in('id', some)), s.part.label)
    cleaned += s.go.length
  }
  try {
    for (const h of p.texts) {
      const t = TEXTS[h.at], { error } = h.patch ? await db().from(t.table).update(h.patch).eq('id', h.id as string).eq('business_id', bid) : await db().from(t.table).delete().eq('id', h.id as string).eq('business_id', bid)
      if (error) { console.error('[person] not removed:', t.label, error.message); throw new Error(t.label) }
      if (h.patch) cleaned++; else removed++
    }
    if (p.waiting.length) { await mutateDoc<WaitDoc>(bid, 'booking_waitlist', normaliseWait, d => ({ doc: { ...d, list: d.list.filter(w => !p.waiting.includes(w.id)) } })); removed += p.waiting.length }
    // The link that leads to their community rows goes after those rows, and the record after everything.
    for (const s of p.steps) await doStep(s)
    for (const s of p.records) await doStep(s)
  } catch (e) { failed = (e as Error).message }
  const last = await note(failed ? 'person_removal_stopped' : 'person_removed', { removed, cleaned, ...(failed ? { stopped_at: failed } : {}) })
  if (last.error) console.error('[person] the end of a removal was not logged:', bid, last.error.message)
  return { done: !failed, removed, cleaned, failed, left: failed ? list : { ...list, name: '', phone: null, email: null, lines: list.lines.filter(l => l.what === 'stays') } }
}
