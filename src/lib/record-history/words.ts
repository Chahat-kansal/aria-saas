/**
 * MS-NOTICE (M53) — what happened to a product, customer, supplier or order, in plain words. Pure: rows in, lines out.
 *
 * Nothing here is worked out or guessed. A line exists because a row exists; where a row does not say who did it, neither does the line.
 * `needs` says what a person must be allowed to see before the line is shown to them (access.ts). Undo is offered only where
 * lib/undo wrote down how to put it back and the hour has not passed.
 */
import { inWords, readParts, UNDO_MS, type UndoPart, type UndoRow } from '@/lib/undo/undo'

export const RECORD_TYPES = ['product', 'customer', 'crm_customer', 'supplier', 'sale', 'purchase_order', 'online_order'] as const
export type RecordType = (typeof RECORD_TYPES)[number]
export type Kind = 'price' | 'cost' | 'stock' | 'sale' | 'order' | 'message' | 'approval' | 'money' | 'change'
export type Need = 'cost' | 'sales' | 'contact' | 'owner'
export interface Line {
  id: string; at: string; kind: Kind; what: string
  /** null = the record does not say. Left out = it was nobody in particular (a day of sales). */
  who?: string | null
  /** Why Aria suggested it, and how it turned out. */
  why?: string; turned_out?: string
  undo_id?: string; undo_says?: string; undone?: boolean
  needs?: Need[]
}
type Row = Record<string, unknown>

export const aud = (v: unknown) => 'A$' + (Number(v) || 0).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const num = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const count = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en-AU')} ${n === 1 ? one : many}`
const signed = (n: number) => (n > 0 ? '+' : '') + n.toLocaleString('en-AU', { maximumFractionDigits: 3 })
const COST = /cost|margin/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Turns an id or a stored name into a person. The people were read from this business only. */
export type Who = (v: unknown) => string | null
export function whoFrom(names: Map<string, string>): Who {
  return v => { const t = s(v); if (!t) return null; if (UUID.test(t)) return names.get(t) ?? null; return t === 'user' || t === 'Unknown' ? null : t }
}

const split = (r: UndoRow, cost: boolean): UndoRow | null => {
  if (!r.was || !r.now) return cost ? null : r
  const keys = Object.keys(r.now).filter(k => COST.test(k) === cost)
  return keys.length ? { ...r, was: Object.fromEntries(keys.map(k => [k, r.was![k]])), now: Object.fromEntries(keys.map(k => [k, r.now![k]])) } : null
}
/** aria_action_log: a saved change, by a person on a screen or by Aria after a yes. Only what it did to THIS record. */
export function changeLines(r: Row, id: string, who: Who, now = Date.now()): Line[] {
  const after = (r.after_state ?? {}) as Row, before = (r.before_state ?? {}) as Row, type = s(r.action_type), at = String(r.executed_at ?? '')
  if (after.outcome && !before.undo) return [] // refused or failed: nothing happened to the record
  const by = who(r.user_id), name = s(r.triggered_by) === 'ask_aria' ? (by ? `${by}, through Aria` : 'Aria') : by
  const fresh = !r.rolled_back_at && Date.parse(at) > now - UNDO_MS, many = Array.isArray(r.entity_ids) ? r.entity_ids.length : 1
  const base = (kind: Kind, what: string, can: boolean, needs?: Need[]): Line => ({
    id: String(r.id), at, kind, what, who: name, ...(needs ? { needs } : {}), ...(r.rolled_back_at ? { undone: true } : {}),
    ...(can && fresh ? { undo_id: String(r.id), undo_says: many > 1 ? `Undo (puts back all ${many} items)` : 'Undo' } : {}),
  })
  const parts = readParts(before)
  if (parts) {
    const mine = (cost: boolean): UndoPart[] => parts.map(p => ({ ...p, rows: p.rows.filter(x => x.key === id).flatMap(x => split(x, cost) ?? []) })).filter(p => p.rows.length)
    const open = mine(false), dear = mine(true), says = (p: UndoPart[]) => inWords(p).map(t => t.replace(/^.*?: (?=\S)/, '')).join('. ')
    const cols = open.flatMap(p => p.rows.flatMap(x => Object.keys(x.now ?? {})))
    return [
      ...(open.length ? [base(cols.includes('price') ? 'price' : 'change', cap(says(open)), true)] : []),
      ...(dear.length ? [{ ...base('cost', cap(says(dear)), !open.length, ['cost']), id: r.id + ':cost' }] : []),
    ]
  }
  const told = Array.isArray(after.changes) ? after.changes.map(String) : []
  if (type === 'cost_changed') return [base('cost', told[0] ?? 'Cost changed', false, ['cost'])]
  if (type === 'price_changed') return [base('price', told[0] ?? 'Price changed', false)]
  const move = Array.isArray(after.moves) ? (after.moves as Row[]).find(m => m.product_id === id) : undefined
  if (type === 'adjust_stock' && move) return [base('stock', `Stock ${num(move.from) ?? 'unknown'} → ${num(move.to) ?? 'unknown'}`, true)]
  const old = Array.isArray(before.products) ? (before.products as Array<Row | string>).find((p): p is Row => typeof p === 'object' && p?.id === id) : undefined
  if (old && num(old.price) !== null) return [base('price', `Price changed in a bulk change. It was ${aud(old.price)}`, false)]
  return [base('change', cap(type.replace(/_/g, ' ')) || 'Changed', false)]
}
const cap = (t: string) => (t ? t[0].toUpperCase() + t.slice(1) : t)

const WHY_MOVED: Array<[RegExp, string]> = [
  [/^stocktake/, 'counted'], [/^recipe_depletion/, 'used in something sold'], [/^receive$/, 'delivery received'], [/^transfer_out$/, 'sent to another shop'], [/^transfer_in$/, 'came from another shop'],
  [/^waste$/, 'thrown out'], [/^recall_disposal$/, 'thrown out, recalled'], [/^recall_return$/, 'sent back, recalled'], [/^undo$/, 'put back by Undo'],
]
export const movedBecause = (reason: unknown) => { const t = s(reason); return WHY_MOVED.find(([re]) => re.test(t))?.[1] ?? (t ? t.replace(/_/g, ' ') : 'no reason given') }
export const adjustLine = (r: Row, who: Who): Line => ({ id: String(r.id), at: String(r.created_at), kind: 'stock', what: `Stock ${signed(num(r.adjustment_qty) ?? 0)}: ${movedBecause(r.reason)}`, who: who(r.adjusted_by) ?? who(r.staff_id) })
const MOVES: Record<string, string> = { receive: 'delivery received', receipt_scan: 'added from a scanned receipt', grn_receipt: 'delivery received', manual_adjustment: 'changed by hand', production: 'made here', transfer: 'moved', cycle_count: 'counted', recall: 'recalled', lot_adjustment: 'batch changed' }
/** Sales are shown a day at a time, so their own stock rows are left out. */
export const SALE_MOVES = ['sale', 'void', 'refund', 'return']
export const moveLine = (r: Row): Line => ({ id: String(r.id), at: String(r.scanned_at ?? r.created_at), kind: 'stock', what: `Stock ${signed(num(r.quantity_added) ?? 0)}: ${MOVES[s(r.movement_type)] ?? s(r.movement_type).replace(/_/g, ' ')}`, who: null })
/** Two tables can hold the same movement (a scan, waste). The one that says who wins. */
export function oncePerMove(named: Line[], other: Line[]): Line[] {
  const size = (l: Line) => l.what.match(/^Stock (\S+?):/)?.[1]
  return [...named, ...other.filter(o => !named.some(n => size(n) === size(o) && Math.abs(Date.parse(n.at) - Date.parse(o.at)) < 10_000))]
}
export const wasteLine = (r: Row, who: Who): Line => ({ id: String(r.id), at: String(r.recorded_at), kind: 'stock', what: `Stock ${signed(-(num(r.quantity) ?? 0))}: thrown out${s(r.reason) ? ', ' + movedBecause(r.reason) : ''}`, who: who(r.recorded_by) ?? who(r.staff_id) })

export function plannedPrice(r: Row, ymd: (iso: string) => string): Line {
  const from = num(r.original_price), said = `${from === null ? '' : aud(from) + ' → '}${aud(r.new_price)}`
  return { id: String(r.id), at: String(r.applied_at ?? r.created_at), kind: 'price', what: r.applied ? `Planned price started: ${said}` : `Price planned for ${ymd(String(r.effective_date))}: ${said}`, who: null }
}
export const plannedCost = (r: Row, ymd: (iso: string) => string): Line => ({ id: String(r.id), at: String(r.created_at), kind: 'cost', what: `Cost ${r.applied ? 'changed' : 'planned for ' + ymd(String(r.effective_date))}: ${aud(r.new_cost)}`, who: null, needs: ['cost'] })

/** One line a day: how many, in how many sales. Only sales that were completed; a practice sale never counts. */
export function soldByDay(items: Row[], sales: Map<string, Row>, day: (iso: string) => string): Line[] {
  const by = new Map<string, { at: string; qty: number; total: number; sales: Set<string> }>()
  for (const i of items) {
    const sale = sales.get(String(i.sale_id)); if (!sale || sale.status !== 'completed' || sale.is_training) continue
    const at = String(sale.created_at ?? i.created_at), k = day(at), d = by.get(k) ?? { at, qty: 0, total: 0, sales: new Set<string>() }
    d.qty += num(i.quantity) ?? 0; d.total += num(i.line_total) ?? 0; d.sales.add(String(i.sale_id)); if (at > d.at) d.at = at; by.set(k, d)
  }
  return [...by].map(([k, d]) => ({ id: 'sold:' + k, at: d.at, kind: 'sale' as const, what: `Sold ${d.qty.toLocaleString('en-AU', { maximumFractionDigits: 3 })} in ${count(d.sales.size, 'sale')}, ${aud(d.total)}`, needs: ['sales' as const] }))
}
export function saleLine(r: Row, what = 'Bought'): Line | null {
  if (r.is_training || r.status === 'draft') return null
  const n = s(r.sale_number), total = num(r.total_amount) ?? 0, no = n ? `, sale ${n}` : ''
  const said = total < 0 || r.original_sale_id ? `Given back ${aud(Math.abs(total))}${no}` : r.status === 'voided' ? `Sale cancelled, ${aud(total)}${no}` : `${what} ${aud(total)}${no}`
  return { id: String(r.id), at: String(r.created_at), kind: 'sale', what: said, ...(s(r.served_by) ? { who: s(r.served_by) } : {}), needs: ['sales'] }
}

const ORDER_BY: Record<string, string> = { agent: 'Aria', aria: 'Aria', auto: 'Aria', 'Aria Agent': 'Aria' }
/** A supplier order: written, and received. `line` is this product's own line, when the history is a product's. */
export function purchaseLines(o: Row, who: Who, line?: Row): Line[] {
  const no = s(o.order_number), name = no ? `Order ${no}` : 'Supplier order', cases = num(line?.quantity_cases), units = num(line?.quantity_items), q = num(line?.quantity)
  const much = line ? (cases ? ` for ${count(cases, 'case')}` : units || q ? ` for ${count((units || q)!, 'item')}` : '') : ''
  const by = ORDER_BY[s(o.created_by)] ?? ORDER_BY[s(o.source)] ?? who(o.created_by), price = num(line?.confirmed_price ?? line?.unit_cost ?? line?.suggested_price), total = num(o.total)
  const out: Line[] = [{ id: o.id + ':made', at: String(o.created_at), kind: 'order', what: `${name} written${much}`, who: by }]
  if (o.received_at) out.push({ id: o.id + ':in', at: String(o.received_at), kind: 'order', what: `${name} received${s(o.receive_notes) ? ': ' + s(o.receive_notes).slice(0, 120) : ''}`, who: who(o.received_by) })
  if (line && price !== null) out.push({ id: o.id + ':cost', at: String(o.created_at), kind: 'cost', what: `${name}: ${aud(price)} a ${cases ? 'case' : 'unit'}`, who: by, needs: ['cost'] })
  if (!line && total) out.push({ id: o.id + ':total', at: String(o.created_at), kind: 'money', what: `${name} came to ${aud(total)}`, who: by, needs: ['cost'] })
  return out
}
export const billLine = (r: Row): Line => ({ id: String(r.id), at: String(r.created_at), kind: 'money', what: `Bill ${s(r.invoice_number) || 'with no number'}${num(r.total ?? r.amount) === null ? '' : ', ' + aud(r.total ?? r.amount)}${s(r.status) ? ', ' + s(r.status).replace(/_/g, ' ') : ''}`, needs: ['cost'] })
export const dearerLine = (r: Row): Line => ({ id: String(r.id), at: String(r.detected_at ?? r.created_at), kind: 'cost', what: `${s(r.product_name) || 'An item'} charged ${aud(r.charged_price)}${num(r.expected_price) === null ? '' : `, expected ${aud(r.expected_price)}`}`, needs: ['cost'] })

const STEPS: Array<[string, string]> = [['created_at', 'Order placed'], ['paid_at', 'Paid'], ['accepted_at', 'Accepted'], ['rejected_at', 'Turned down'], ['ready_at', 'Ready'], ['picked_up_at', 'Handed over']]
export const onlineLines = (o: Row): Line[] => STEPS.filter(([c]) => o[c]).map(([c, w]) => ({ id: o.id + ':' + c, at: String(o[c]), kind: 'order', what: c === 'created_at' ? `${w}, ${aud(o.total)}` : c === 'rejected_at' && s(o.rejection_reason) ? `${w}: ${s(o.rejection_reason).slice(0, 120)}` : w, who: c === 'created_at' || c === 'paid_at' ? s(o.customer_name) || 'The customer' : null }))

const TILL: Record<string, string> = { void: 'Sale cancelled', refund: 'Refunded', return: 'Returned', reprint: 'Receipt printed again', price_override: 'Price changed at the till', discount: 'Discount given', price_differs: 'Charged a price that differs from the list', age_checked: 'ID checked', age_refused: 'Refused, 18+' }
export function tillLine(r: Row, who: Who): Line {
  const a = s(r.action), amt = num(r.amount), m = (r.metadata ?? {}) as Row
  const ok = who(r.manager_approved_by), by = who(r.pos_user_id) ?? (s(m.by) || null) ?? who(r.performed_by)
  return { id: String(r.id), at: String(r.created_at), kind: amt ? 'money' : 'change', what: `${TILL[a] ?? cap(a.replace(/_/g, ' '))}${amt ? ' ' + aud(Math.abs(amt)) : ''}${ok ? `, allowed by ${ok}` : ''}`, who: by, needs: ['sales'] }
}

const SENT: Record<string, string> = { sent: 'Sent', delivered: 'Delivered', failed: 'Not sent', pending: 'Waiting to go' }
export const campaignLine = (r: Row, name: string | undefined): Line => ({ id: String(r.id), at: String(r.sent_at ?? r.created_at), kind: 'message', what: `${s(r.channel) === 'email' ? 'Email' : 'Text'} "${name ?? 'a campaign'}": ${(SENT[s(r.status)] ?? s(r.status)).toLowerCase()}${r.clicked_at ? ', opened the link' : r.opened_at ? ', opened' : ''}${r.visited_after ? ', came in after' : ''}` })
export const messageLine = (r: Row, how: 'Text' | 'Email'): Line => ({ id: String(r.id), at: String(r.created_at), kind: 'message', what: `${how}${s(r.category) ? ` (${s(r.category).replace(/_/g, ' ')})` : ''}: ${r.suppressed ? 'not sent, they said stop' : s(r.status) === 'failed' || s(r.error) ? 'not sent' : (SENT[s(r.status)] ?? s(r.status) ?? 'sent').toLowerCase()}`, needs: ['contact'] })
/** The message log has a campaign's texts too. */
export const notCampaign = (log: Line[], campaigns: Line[]) => log.filter(l => !campaigns.some(c => Math.abs(Date.parse(c.at) - Date.parse(l.at)) < 120_000))
export const pointsLine = (r: Row): Line | null => { const p = num(r.points_delta), st = num(r.stamps_delta); return p || st ? { id: String(r.id), at: String(r.created_at), kind: 'money', what: [p ? `Points ${signed(p)}` : '', st ? `Stamps ${signed(st)}` : '', s(r.reward_redeemed) ? `for ${s(r.reward_redeemed)}` : ''].filter(Boolean).join(', ') } : null }
const PAID_AHEAD: Record<string, string> = { load: 'Added to their prepaid balance', bonus: 'Bonus added to their prepaid balance', spend: 'Spent from their prepaid balance', refund: 'Prepaid money given back' }
export const prepaidLine = (r: Row): Line => ({ id: String(r.id), at: String(r.created_at), kind: 'money', what: `${PAID_AHEAD[s(r.entry_type)] ?? 'Prepaid balance changed'}: ${aud(Math.abs(num(r.amount) ?? 0))}. ${aud(r.balance_after)} left`, needs: ['sales'] })

const ANSWER: Record<string, string> = { approved: 'Yes', executed: 'Yes, and it was done', rejected: 'No', dismissed: 'Put away', expired: 'Nobody answered in time', superseded: 'Replaced by a newer one', pending: 'Waiting for an answer', failed: 'Yes, but it did not work' }
const VERDICT: Record<string, string> = { worked: 'It worked', backfired: 'It made things worse', no_effect: 'It made no difference', neutral: 'It made no difference', inconclusive: 'Too early or too little to tell' }
/** A suggestion: what Aria said, why, the answer and who gave it, and how it turned out. Money measured afterwards is shown only when it was measured. */
export function suggestionLine(r: Row, who: Who, found?: Row): Line {
  const d = (r.decision_data ?? r.action_data ?? {}) as Row, title = s(r.title) || s(d.title) || s(d.description) || `${cap(s(r.agent_type ?? r.kind ?? r.action_type).replace(/_/g, ' '))} suggestion`
  const status = s(r.status), by = who(r.resolved_by) ?? who(r.reviewed_by), note = s(r.outcome_note), cents = num(r.outcome_revenue_cents) ?? num(found?.outcome_30d_cents) ?? num(found?.outcome_7d_cents)
  const no = s((r.outcome as Row | null)?.reason), verdict = VERDICT[s(found?.outcome_verdict)]
  const end = [verdict, s(found?.notes).slice(0, 200), /^(Approved|Declined) /.test(note) ? '' : note.slice(0, 200), cents === null ? '' : `${aud(cents / 100)} measured after`, no ? `Reason given: ${no.slice(0, 160)}` : ''].filter(Boolean).join('. ')
  const money = s(r.domain) === 'money' || ['pricing', 'reorder'].includes(s(r.agent_type))
  return {
    id: String(r.id), at: String(r.created_at), kind: 'approval', what: `Aria suggested: ${title.slice(0, 160)}. ${ANSWER[status] ?? cap(status)}`, who: ['approved', 'executed', 'rejected', 'dismissed', 'failed'].includes(status) ? by : undefined,
    ...(s(r.reasoning) ? { why: s(r.reasoning).slice(0, 400) } : {}), ...(end ? { turned_out: end } : status === 'approved' || status === 'executed' ? { turned_out: 'How it turned out is not recorded.' } : {}),
    ...(money ? { needs: ['cost' as const] } : {}),
  }
}
