/**
 * FIX-ROUND-3B Phase 1 — normalise the /api/integrations/status payload for /pos/import.
 *
 * The route returns `{ square, shopify, lightspeed_x, kounta, csv }` (see
 * src/app/api/integrations/status/route.ts). /pos/import read `status.lightspeed.connected`,
 * a key the route has never returned, so the page threw ~2 s after every load (phone audit
 * second pass, N1). The route's shape is kept as-is — /dashboard/integrations and
 * /dashboard/system-health read it, and installed clients may hold an old bundle — and the
 * consumer is made to read the real shape defensively instead.
 *
 * Every field is tolerated missing: an error body (`{ error }`), a non-object, or a partial
 * payload all normalise to "not connected" rather than throwing during render.
 */

export interface ImportIntegrationStatus {
  connected: boolean
  sync_status?: string
  last_synced_at?: string | null
  product_count?: number
  shop_name?: string
  store_url?: string
  /** Lightspeed X-Series store identifier (the route's `domain_prefix`). */
  account_id?: string
}

export interface ImportStatus {
  square: ImportIntegrationStatus
  shopify: ImportIntegrationStatus
  lightspeed: ImportIntegrationStatus
  /** FIX-ROUND-8 P1 (audit 6 W1) — can Shopfront connect on this deployment? null = the route didn't say
   *  (older server, error body): the card then makes no "one click" claim either way. */
  shopfrontAvailable: boolean | null
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined
}

function one(raw: unknown, accountKey?: string): ImportIntegrationStatus {
  const r = asRecord(raw)
  if (!r || r.connected !== true) return { connected: false }
  const count = typeof r.product_count === 'number' && Number.isFinite(r.product_count) ? r.product_count : undefined
  return {
    connected: true,
    sync_status: str(r.sync_status),
    last_synced_at: str(r.last_synced_at) ?? null,
    product_count: count,
    shop_name: str(r.shop_name),
    store_url: str(r.store_url),
    account_id: accountKey ? (str(r[accountKey]) ?? str(r.account_id)) : str(r.account_id),
  }
}

function shopfrontFlag(raw: unknown): boolean | null {
  const r = asRecord(raw)
  return r && typeof r.available === 'boolean' ? r.available : null
}

export function normalizeImportStatus(raw: unknown): ImportStatus {
  const r = asRecord(raw) ?? {}
  return {
    square: one(r.square),
    shopify: one(r.shopify),
    // The route names it `lightspeed_x`; accept a legacy `lightspeed` key too.
    lightspeed: one(r.lightspeed_x ?? r.lightspeed, 'domain_prefix'),
    shopfrontAvailable: shopfrontFlag(r.shopfront),
  }
}
