import { supabaseAdmin } from '@/lib/supabase-admin'
import { decryptCustomerPII } from '@/lib/aria/customer-pii'
import { buildZip, type ZipEntry } from './zip'

/**
 * PARITY-14+15 P2 (P6) — "DOWNLOAD EVERYTHING": one business's data as a zip of CSV + JSON, built in
 * the background and stored PRIVATELY.
 *
 *   · table aria_data_exports (ddl-pack 11, live): queued → building → ready | failed → expired
 *   · bucket aria-exports (private, 10 MB/object limit, live). Path `<business_id>/<export id>.zip`
 *     — the table's CHECK makes any other first segment impossible.
 *   · signed URL only (10 minutes), minted after the ownership check. The bundle expires in 7 days:
 *     the cron removes the file and marks the row expired.
 *
 * SCOPE IS ONE BUSINESS, ENFORCED TWICE: every read carries `.eq('business_id', id)` (built by
 * `tableQuery` — the only place a read is built), and every row is checked again before it is written
 * (`assertOneBusiness`) so a filter mistake fails the export instead of leaking another business's row.
 *
 * NEVER IN THE BUNDLE: credentials and secrets. Any column whose name looks like a token, secret,
 * password, PIN, hash, OTP, ciphertext or auth state is dropped (`redactRow`), and for
 * pos_customers the encrypted PII columns are replaced by their decrypted values (as the existing
 * /api/account/export does). Staff bank account numbers and tax file numbers are also dropped from the
 * zip: a file that sits in storage for a week is the wrong place for them (they stay in Aria).
 */

export const EXPORT_BUCKET = 'aria-exports'
export const EXPORT_MAX_BYTES = 10 * 1024 * 1024
export const EXPORT_PAGE = 1000
export const EXPORT_MAX_ROWS_PER_TABLE = 50_000
export const EXPORT_TTL_DAYS = 7
export const SIGNED_URL_SECONDS = 600

export const EXPORT_TABLES = [
  'pos_sales', 'pos_sale_items', 'pos_products', 'pos_categories', 'pos_customers', 'pos_suppliers',
  'pos_purchase_orders', 'pos_outlets', 'pos_outlet_inventory', 'pos_inventory_transfers', 'pos_stocktakes',
  'pos_cash_sessions', 'pos_gift_cards', 'pos_loyalty_transactions', 'pos_timesheets', 'pos_rosters',
  'staff_members', 'staff_shifts', 'bookings', 'business_expenses', 'google_reviews', 'profit_leaks',
  'pos_daily_briefings', 'aria_conversations', 'aria_goals', 'aria_business_memory', 'aria_autopilot_actions',
  'aria_action_log', 'aria_tenant_files', 'aria_shares', 'aria_ai_calls', 'audit_logs', 'pos_oauth_integrations',
] as const

/** Column names that never leave Aria in an export. */
export const REDACT_COLUMN = /(token|secret|password|passcode|^pin$|pin_hash|pin_lookup|_hash$|otp|_enc$|_encrypted$|auth_state|api_key|private_key|tax_file_number|bank_account_number|bank_bsb|^bank_account$)/i

export function redactRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(row)) if (!REDACT_COLUMN.test(k)) out[k] = v
  return out
}

/** Throws if any row belongs to another business. Belt and braces over the query's own filter. */
export function assertOneBusiness(table: string, businessId: string, rows: Array<Record<string, unknown>>): void {
  for (const r of rows) {
    if (String(r.business_id ?? '') !== businessId) throw new Error(`export scope violation in ${table}: a row for another business`)
  }
}

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return ''
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v)
  // Spreadsheet formula injection: a cell starting with = + - @ is prefixed so Excel shows it as text.
  const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s
  return /[",\r\n]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe
}

export function toCsv(rows: Array<Record<string, unknown>>): string {
  if (rows.length === 0) return ''
  const cols: string[] = []
  for (const r of rows) for (const k of Object.keys(r)) if (!cols.includes(k)) cols.push(k)
  return [cols.join(','), ...rows.map(r => cols.map(c => csvCell(r[c])).join(','))].join('\r\n') + '\r\n'
}

export function exportPath(businessId: string, exportId: string): string {
  return `${businessId}/${exportId}.zip`
}

type Db = typeof supabaseAdmin

/** The ONLY read builder: always scoped to the business, always ordered for stable paging. */
export function tableQuery(db: Db, table: string, businessId: string, from: number) {
  return db.from(table).select('*').eq('business_id', businessId).order('id', { ascending: true }).range(from, from + EXPORT_PAGE - 1)
}

export interface TableResult { table: string; rows: number; truncated: boolean; error?: string }

export async function readTable(db: Db, table: string, businessId: string): Promise<{ rows: Array<Record<string, unknown>>; truncated: boolean }> {
  const rows: Array<Record<string, unknown>> = []
  for (let from = 0; from < EXPORT_MAX_ROWS_PER_TABLE; from += EXPORT_PAGE) {
    const { data, error } = await tableQuery(db, table, businessId, from)
    if (error) throw new Error(table + ': ' + error.message)
    const page = (data ?? []) as Array<Record<string, unknown>>
    assertOneBusiness(table, businessId, page)
    rows.push(...page)
    if (page.length < EXPORT_PAGE) return { rows, truncated: false }
  }
  return { rows, truncated: true }
}

export interface BuiltExport { zip: Buffer; tables: TableResult[] }

/**
 * BROKEN-WRITES-1 (B1) — the `aria-exports` bucket allows CSV, XLSX, PDF and octet-stream only (read
 * live from storage.buckets, 23 Dec 2026). 'application/zip' was refused on every run, so no export
 * ever finished. The bytes are a zip and the path ends in .zip, so the owner's download is unchanged.
 */
export const EXPORT_CONTENT_TYPE = 'application/octet-stream'

/**
 * Build the bundle. A table that fails to read is RECORDED in manifest.json as failed (never shipped
 * as an empty file that looks complete) — the owner sees which ones in the README.
 */
export async function buildBusinessExport(businessId: string, opts: { db?: Db; now?: Date; businessName?: string } = {}): Promise<BuiltExport> {
  const db = opts.db ?? supabaseAdmin
  const now = opts.now ?? new Date()
  const entries: ZipEntry[] = []
  const results: TableResult[] = []
  for (const table of EXPORT_TABLES) {
    try {
      const { rows, truncated } = await readTable(db, table, businessId)
      let clean = rows.map(redactRow)
      if (table === 'pos_customers') {
        clean = rows.map(r => ({ ...redactRow(r), ...decryptCustomerPII(r, businessId) }))
      }
      entries.push({ name: `csv/${table}.csv`, data: toCsv(clean) })
      entries.push({ name: `json/${table}.json`, data: JSON.stringify(clean, null, 1) })
      results.push({ table, rows: rows.length, truncated })
    } catch (e) {
      results.push({ table, rows: 0, truncated: false, error: (e as Error).message.slice(0, 200) })
    }
  }
  const failed = results.filter(r => r.error)
  const readme = [
    `Aria data export — ${opts.businessName ?? 'your business'}`,
    `Made ${now.toISOString()} (UTC). Business id ${businessId}.`,
    '',
    'Every table is here twice: csv/ opens in Excel or Numbers, json/ keeps exact values.',
    'Left out on purpose: passwords, PINs, sign-in tokens, connected-service keys, and staff bank and tax file numbers.',
    failed.length ? `NOT INCLUDED — these could not be read when the export ran: ${failed.map(f => f.table).join(', ')}. Run the export again.` : 'Every table was read in full.',
    ...results.filter(r => r.truncated).map(r => `${r.table}: only the first ${EXPORT_MAX_ROWS_PER_TABLE} rows are included.`),
  ].join('\r\n')
  entries.unshift({ name: 'README.txt', data: readme }, { name: 'manifest.json', data: JSON.stringify({ business_id: businessId, created_at: now.toISOString(), tables: results }, null, 1) })
  return { zip: buildZip(entries, now), tables: results }
}

/**
 * Run one queued export end to end: building → ready (file uploaded) | failed (reason). Claims the row
 * with a status guard so two runners never build the same export.
 */
export async function runExport(exportId: string, db: Db = supabaseAdmin): Promise<'ready' | 'failed' | 'skipped'> {
  const { data: claimed, error: cErr } = await db.from('aria_data_exports').update({ status: 'building' })
    .eq('id', exportId).in('status', ['queued', 'building']).select('id, business_id').maybeSingle()
  if (cErr) throw new Error('export claim failed: ' + cErr.message)
  if (!claimed) return 'skipped'
  const businessId = String((claimed as { business_id: string }).business_id)
  const fail = async (msg: string) => {
    const { error } = await db.from('aria_data_exports').update({ status: 'failed', error_message: msg.slice(0, 500), completed_at: new Date().toISOString() }).eq('id', exportId)
    if (error) console.error('[export] could not mark failed:', error.message)
    return 'failed' as const
  }
  try {
    const { data: biz, error: bErr } = await db.from('businesses').select('name').eq('id', businessId).maybeSingle()
    if (bErr) return fail('business read failed: ' + bErr.message)
    const built = await buildBusinessExport(businessId, { db, businessName: (biz as { name?: string } | null)?.name })
    if (built.zip.length > EXPORT_MAX_BYTES) {
      return fail(`The export is ${(built.zip.length / 1048576).toFixed(1)} MB, over the 10 MB storage limit. Ask for the export bucket limit to be raised.`)
    }
    const path = exportPath(businessId, exportId)
    const { error: upErr } = await db.storage.from(EXPORT_BUCKET).upload(path, built.zip, { contentType: EXPORT_CONTENT_TYPE, upsert: true })
    if (upErr) return fail('upload failed: ' + upErr.message)
    const { error: rErr } = await db.from('aria_data_exports').update({
      status: 'ready', storage_bucket: EXPORT_BUCKET, storage_path: path, size_bytes: built.zip.length,
      completed_at: new Date().toISOString(), error_message: built.tables.some(t => t.error) ? 'Some tables could not be read — see README.txt' : null,
    }).eq('id', exportId)
    if (rErr) return fail('could not mark ready: ' + rErr.message)
    return 'ready'
  } catch (e) {
    return fail((e as Error).message)
  }
}
