/**
 * BROKEN-WRITES-1 — "insert or update by our own key" for tables where Postgres cannot do it in one step.
 *
 * `.upsert(rows, { onConflict: 'business_id,square_item_id' })` needs a FULL unique index on exactly those
 * columns. The live indexes on pos_products, pos_customers and pos_sales are partial (WHERE … IS NOT NULL),
 * and several other tables have none, so Postgres answers 42P10 and not one row is written. This does the
 * same job in two plain steps: look up which keys exist, then insert the new rows and update the rest by id.
 *
 * It is not atomic. Where a partial unique index exists it still stops a duplicate insert, as an error.
 */
type Row = Record<string, unknown>

export interface UpsertResult {
  /** Rows written, with whatever `select` asked for. */
  data: Row[]
  inserted: number
  updated: number
  /** Rows another unique rule refused (e.g. a phone number a till customer already has). Reported, never silent. */
  skipped: number
  error: { message: string } | null
}

const CHUNK = 200

export async function upsertByKey(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: { from: (table: string) => any },
  table: string,
  rows: Row[],
  opts: {
    /** Columns that identify a row. The last one is looked up with IN, the others must be the same on every row. */
    key: string[]
    select?: string
    /** Leave rows that already exist alone. */
    ignoreExisting?: boolean
    /** Columns set on a NEW row but never overwritten on one that exists (consent, running totals, costs). */
    insertOnly?: string[]
  },
): Promise<UpsertResult> {
  const out: UpsertResult = { data: [], inserted: 0, updated: 0, skipped: 0, error: null }
  if (!rows.length) return out
  const vary = opts.key[opts.key.length - 1]
  const fixed = opts.key.slice(0, -1)
  for (const col of fixed) {
    if (rows.some(r => r[col] !== rows[0][col])) return { ...out, error: { message: `upsertByKey: ${col} differs between rows` } }
  }
  // The same key twice in one batch: the last one wins, as a second upsert would.
  const byKey = new Map<string, Row>()
  for (const r of rows) byKey.set(String(r[vary]), r)
  const unique = [...byKey.values()]
  const select = opts.select ?? 'id'

  for (let i = 0; i < unique.length; i += CHUNK) {
    const chunk = unique.slice(i, i + CHUNK)
    let q = db.from(table).select(`id, ${vary}`)
    for (const col of fixed) q = q.eq(col, rows[0][col])
    const { data: existing, error: readErr } = await q.in(vary, chunk.map(r => r[vary]))
    if (readErr) return { ...out, error: readErr }
    const idOf = new Map<string, unknown>(((existing ?? []) as Row[]).map(e => [String(e[vary]), e.id]))

    const fresh = chunk.filter(r => !idOf.has(String(r[vary])))
    const known = opts.ignoreExisting ? [] : chunk.filter(r => idOf.has(String(r[vary]))).map(r => {
      const row: Row = { ...r, id: idOf.get(String(r[vary])) }
      for (const col of opts.insertOnly ?? []) delete row[col]
      return row
    })
    if (fresh.length) {
      const { data, error } = await db.from(table).insert(fresh).select(select)
      if (error?.code === '23505') {
        // One row in the batch breaks another unique rule. Write the rest one by one rather than lose all of them.
        for (const row of fresh) {
          const one = await db.from(table).insert(row).select(select)
          if (one.error?.code === '23505') { out.skipped++; continue }
          if (one.error) return { ...out, error: one.error }
          out.inserted++
          out.data.push(...((one.data ?? []) as Row[]))
        }
      } else {
        if (error) return { ...out, error }
        out.inserted += fresh.length
        out.data.push(...((data ?? []) as Row[]))
      }
    }
    if (known.length) {
      const { data, error } = await db.from(table).upsert(known, { onConflict: 'id' }).select(select)
      if (error) return { ...out, error }
      out.updated += known.length
      out.data.push(...((data ?? []) as Row[]))
    }
  }
  return out
}
