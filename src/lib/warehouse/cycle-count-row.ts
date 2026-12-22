/**
 * BROKEN-WRITES-1 — warehouse_cycle_counts is a row per count SESSION (scheduled_date, item_ids[], counts jsonb).
 * The two routes and the screen work with a row per ITEM. One item per session gives both: these two
 * functions are the only place that knows how it is stored.
 */
export interface CountItem {
  id: string; item_id: string; item_name: string; expected_qty: number; counted_qty: number | null; variance: number | null; status: string; counted_at: string
}
interface Stored { id?: unknown; item_ids?: unknown; counts?: unknown; status?: unknown; scheduled_date?: unknown; completed_at?: unknown }

export function toCountItem(row: Stored): CountItem {
  const c = (Array.isArray(row.counts) ? row.counts[0] : null) as Partial<CountItem> | null
  return {
    id: String(row.id),
    item_id: String((Array.isArray(row.item_ids) ? row.item_ids[0] : null) ?? ''),
    item_name: String(c?.item_name ?? 'Item'),
    expected_qty: Number(c?.expected_qty ?? 0),
    counted_qty: c?.counted_qty ?? null,
    variance: c?.variance ?? null,
    status: row.status === 'completed' ? 'completed' : 'pending',
    counted_at: String(row.completed_at ?? row.scheduled_date ?? ''),
  }
}

export function newCountRow(businessId: string, item: { id: string; name: string; expected: number }, date: string) {
  return {
    business_id: businessId, scheduled_date: date, item_ids: [item.id], status: 'scheduled',
    counts: [{ item_name: item.name, expected_qty: item.expected, counted_qty: null, variance: null }],
  }
}

export function countedUpdate(item: CountItem, counted: number, at: Date = new Date()) {
  const variance = counted - item.expected_qty
  return {
    variance,
    update: { status: 'completed', completed_at: at.toISOString(), counts: [{ item_name: item.item_name, expected_qty: item.expected_qty, counted_qty: counted, variance }] },
  }
}
