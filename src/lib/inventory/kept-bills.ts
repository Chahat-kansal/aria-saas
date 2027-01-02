/**
 * M122 — the lines of a supplier bill, kept once somebody has confirmed it. They live where the scan already put them (pos_receipt_scans.line_items),
 * each marked with what was done with it and which item it was, so a price can be followed from bill to bill. Pure. No table was added.
 */
export type Did = 'stock' | 'new' | 'left' | 'not_saved'
export interface KeptLine { description: string; quantity: number | null; unit: string | null; unit_price_aud: number | null; total_price_aud: number | null; kept: { did: Did; item_id: string | null; at: string } }
type Raw = Record<string, unknown>

/** Every line of the bill gets a mark: one nobody ticked is "left", not missing. Nothing read off the bill is changed. */
export function markLines(lines: unknown, did: Map<number, { did: Did; item_id: string | null }>, at: string): Raw[] | null {
  if (!Array.isArray(lines) || !lines.length) return null
  return lines.map((l, i) => ({ ...(l as Raw), kept: { ...(did.get(i) ?? { did: 'left', item_id: null }), at } }))
}

const num = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
export interface KeptBill { id: string; supplier: string | null; number: string | null; date: string | null; total: number | null; confirmed_at: string; lines: Array<KeptLine & { /** What the same item cost on the bill before this one. */ before: { price: number; on: string | null; supplier: string | null } | null }> }
export interface ScanRow { id: string; supplier_name: string | null; invoice_number: string | null; invoice_date: string | null; grand_total: number | string | null; created_at: string; line_items: unknown }

/** Confirmed bills, newest first. "Before" is only the same item, matched by a person, in the same unit: anything else is not the same thing. */
export function keptBills(rows: ScanRow[]): KeptBill[] {
  const seen = new Map<string, { price: number; on: string | null; supplier: string | null }>(), out: KeptBill[] = []
  const when = (r: ScanRow) => String(r.invoice_date ?? r.created_at).slice(0, 10)
  for (const r of [...rows].sort((a, b) => when(a).localeCompare(when(b)) || a.created_at.localeCompare(b.created_at))) {
    const lines = (Array.isArray(r.line_items) ? r.line_items as Raw[] : []).filter(l => l.kept)
    if (!lines.length) continue
    const on = when(r), its = lines.map(l => {
      const kept = l.kept as KeptLine['kept'], price = num(l.unit_price_aud), unit = typeof l.unit === 'string' ? l.unit : null, key = kept.item_id && kept.did !== 'left' ? kept.item_id + '|' + String(unit ?? '').toLowerCase() : null
      const before = key ? seen.get(key) ?? null : null
      return { line: { description: String(l.description ?? ''), quantity: num(l.quantity), unit, unit_price_aud: price, total_price_aud: num(l.total_price_aud), kept, before }, key, price }
    })
    for (const x of its) if (x.key && x.price !== null) seen.set(x.key, { price: x.price, on, supplier: r.supplier_name })
    out.push({ id: r.id, supplier: r.supplier_name, number: r.invoice_number, date: r.invoice_date ? String(r.invoice_date).slice(0, 10) : null, total: num(r.grand_total), confirmed_at: String((lines[0].kept as KeptLine['kept']).at), lines: its.map(x => x.line) })
  }
  return out.reverse()
}

interface ReviewLine { description: string; quantity: number; unit_price_aud: number | null; matched_item: { id: string } | null; match_confidence: string; suggested_new_stock: number }
/**
 * What the review screen sends. Each line keeps its own place on the bill. The place used to be counted after the unticked lines were dropped,
 * so with an unticked line above it an item was saved with the stock count typed for another line (found 2 Jan 2027).
 */
export function chosenLines(lines: ReviewLine[], pick: { checked: Record<number, boolean>; stocks: Record<number, number>; asNew: Record<number, boolean> }, supplier: string | null): Array<Record<string, unknown>> {
  const all = lines.map((line, i) => ({ line, i }))
  return [
    ...all.filter(({ line, i }) => pick.checked[i] && line.matched_item).map(({ line, i }) => ({ line: i, description: line.description, item_id: line.matched_item!.id, new_stock: pick.stocks[i] ?? line.suggested_new_stock, quantity_added: line.quantity, cost_price_aud: line.unit_price_aud ?? null })),
    ...all.filter(({ line, i }) => line.match_confidence === 'none' && pick.asNew[i]).map(({ line, i }) => ({ line: i, create_new: true, description: line.description, quantity: line.quantity, cost_price_aud: line.unit_price_aud ?? null, supplier_name: supplier })),
  ]
}
