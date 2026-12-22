import { supabaseAdmin } from '@/lib/supabase-admin'
import { upsertByKey } from '@/lib/db/upsert-by-key'

/**
 * BROKEN-WRITES-1 — writes rows imported from another till (Square, Shopify, Lightspeed, Kounta).
 *
 * The unique indexes on square_item_id, shopify_customer_id and the rest are partial, so the upserts these
 * syncs used were refused with 42P10 and nobody read the error: a sync said "success, 240 products" and
 * the product list stayed empty. A failure now throws, which each sync already records as a failed run.
 */
export async function saveImported(
  table: 'pos_products' | 'pos_customers' | 'pos_sales',
  rows: Array<Record<string, unknown>>,
  externalId: string,
  opts: { insertOnly?: string[]; ignoreExisting?: boolean } = {},
): Promise<void> {
  const res = await upsertByKey(supabaseAdmin, table, rows, { key: ['business_id', externalId], ...opts })
  if (res.error) throw new Error(`${table} were not saved: ${res.error.message}`)
  if (res.skipped) console.warn(`[integrations] ${res.skipped} ${table} rows skipped: they match a record that already exists`)
}

/** What a customer import may set on a new person but never change on someone already here. */
export const CUSTOMER_INSERT_ONLY = ['marketing_consent', 'total_spent', 'visit_count', 'last_visit_at']
