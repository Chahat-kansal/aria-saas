import { mutateDoc } from '@/lib/inbox/store'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { printOf } from './exact'

/**
 * M11P2 — TWO JOBS THAT WOULD CHANGE THE SAME THING.
 *
 * Before an approved card writes a price, an order line or a roster week, it claims that thing by name. If another card has done it since this one
 * was made, nothing is written: the owner is told what the first one did, and asked. Pressing again after reading that goes ahead.
 *
 * The claim and the check are one compare-and-swap on one document, so two presses in the same second cannot both find it free.
 */
export const DOC = 'write_claims' as const
const KEEP_DAYS = 14
/** An order already agreed to this recently is said even to a card made after it: the stock has not arrived, so the card may not know. */
const ORDER_HOURS = 48

export interface Write { key: string; about: string; says: string }
export interface Claim extends Write { ref: string; who: string; at: string }
interface Doc { claims: Claim[] }
export interface Card { ref: string; who: string; made_at: string | null; writes: Write[] }
export type Asked = { ok: true } | { ok: false; says: string; even: string; first: Array<{ about: string; first: string; who: string; at: string; now: string }> }

type Row = Record<string, unknown>
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const num = (v: unknown) => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null)
const normalise = (raw: unknown): Doc => ({ claims: Array.isArray((raw as Doc | null)?.claims) ? (raw as Doc).claims : [] })

/** What a card would change, from its own data: order lines, one price, one roster week. Anything else claims nothing. */
export function writesOf(data: unknown): Write[] {
  const d = (data && typeof data === 'object' ? data : {}) as Row, out: Write[] = []
  for (const l of [d.lines, d.items].flatMap(x => (Array.isArray(x) ? x as Row[] : []))) {
    const id = str(l?.product_id), qty = num(l?.manual_qty ?? l?.qty ?? l?.suggested_qty ?? l?.quantity)
    if (id && qty && qty > 0) out.push({ key: 'order:' + id, about: 'ordering ' + (str(l.product_name) ?? str(l.name) ?? 'this item'), says: `order ${qty}` })
  }
  const price = num(d.suggested_price ?? d.new_price), pid = str(d.product_id)
  if (pid && price !== null && price > 0) out.push({ key: 'price:' + pid, about: 'the price of ' + (str(d.product_name) ?? 'this item'), says: '$' + price.toFixed(2) })
  const week = str(d.week_start)
  if (week && /^\d{4}-\d{2}-\d{2}/.test(week)) out.push({ key: `roster:${str(d.outlet_id) ?? ''}:${week.slice(0, 10)}`, about: `the roster for the week of ${Number(week.slice(8, 10))}/${Number(week.slice(5, 7))}`, says: 'publish the roster on this card' })
  return out.filter((w, i) => out.findIndex(x => x.key === w.key) === i)
}

/** Pure: who got there first. */
export function inTheWay(claims: Claim[], card: Card, now: Date): Claim[] {
  const made = card.made_at ? Date.parse(card.made_at) : 0
  return card.writes.flatMap(w => {
    const mine = claims.find(x => x.key === w.key && x.ref === card.ref) // already told about what came before it
    const from = mine ? Date.parse(mine.at) : w.key.startsWith('order:') ? Math.min(made, now.getTime() - ORDER_HOURS * 3_600_000) : made
    const c = claims.filter(x => x.key === w.key && x.ref !== card.ref && Date.parse(x.at) > from).sort((a, b) => b.at.localeCompare(a.at))[0]
    return c ? [c] : []
  })
}
const day = (iso: string) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'numeric', timeZone: 'Australia/Melbourne' })
function ask(found: Claim[], card: Card): Asked {
  const first = found.map(c => ({ about: c.about, first: c.says, who: c.who, at: c.at, now: card.writes.find(w => w.key === c.key)!.says }))
  const lines = first.slice(0, 4).map(f => `You already said yes to ${f.about} on ${day(f.at)}: ${f.first} (${f.who}). This one says: ${f.now}.`)
  return { ok: false, first, even: printOf(found.map(c => [c.key, c.ref, c.says])), says: [...lines, ...(first.length > 4 ? [`And ${first.length - 4} more.`] : []), 'Nothing was done. Approve again to do this one as well.'].join('\n') }
}

/** Claim what this card is about to change, or be told what was done first. `even` is what the owner was shown when they pressed again: if more has happened since, they are asked again. */
export async function claimWrites(businessId: string, card: Card, even?: string | null, now = new Date()): Promise<Asked> {
  if (!card.writes.length) return { ok: true }
  const { result } = await mutateDoc<Doc, Asked>(businessId, DOC, normalise, doc => {
    const found = inTheWay(doc.claims, card, now), asked = found.length ? ask(found, card) : null
    if (asked && !asked.ok && asked.even !== even) return { doc, result: asked }
    const kept = doc.claims.filter(c => Date.parse(c.at) > now.getTime() - KEEP_DAYS * 86_400_000 && !(c.ref === card.ref && card.writes.some(w => w.key === c.key)))
    return { doc: { claims: [...card.writes.map(w => ({ ...w, ref: card.ref, who: card.who, at: now.toISOString() })), ...kept].slice(0, 600) }, result: { ok: true } }
  })
  return result ?? { ok: true }
}

/** It was claimed and then did not go through: it is not in anyone's way. */
export async function releaseWrites(businessId: string, ref: string): Promise<void> {
  await mutateDoc<Doc>(businessId, DOC, normalise, doc => ({ doc: { claims: doc.claims.filter(c => c.ref !== ref) } })).catch((e: Error) => console.error('[write-claims] not released:', e.message))
}

/** The price a card was made against, beside the price now. A price the owner changed by hand since is a change too. */
export async function priceMoved(businessId: string, data: unknown): Promise<string | null> {
  const d = (data && typeof data === 'object' ? data : {}) as Row, pid = str(d.product_id), then = num(d.current_price), next = num(d.suggested_price ?? d.new_price)
  if (!pid || then === null || next === null) return null
  const { data: p, error } = await supabaseAdmin.from('pos_products').select('name, price').eq('id', pid).eq('business_id', businessId).maybeSingle()
  if (error) throw new Error('the price now could not be read: ' + error.message)
  const is = num(p?.price)
  return p && is !== null && Math.abs(is - then) >= 0.005 ? `${p.name} was $${then.toFixed(2)} when this was suggested and is $${is.toFixed(2)} now. This one says: $${next.toFixed(2)}.\nNothing was done. Approve again to do it anyway.` : null
}

/** Both checks, for a card Aria carries out. */
export async function mayWrite(businessId: string, card: Card, data: unknown, even?: string | null): Promise<{ ok: true } | { ok: false; says: string; even: string }> {
  const moved = await priceMoved(businessId, data), seen = (even ?? '').split('+')
  if (moved && seen[0] !== printOf(moved)) return { ok: false, says: moved, even: printOf(moved) }
  const c = await claimWrites(businessId, card, moved ? seen[1] : even)
  return c.ok ? c : { ok: false, says: c.says, even: moved ? printOf(moved) + '+' + c.even : c.even }
}
