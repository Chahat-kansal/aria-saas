// PARITY-8 P4 (C8) — LIVE NUMBERS: a dashboard of certified figures, re-read every time it is opened.
//
// "Certified" means each tile is one named figure from the artifact data ledger, which is filled ONLY
// by the canonical helpers (getBusinessSnapshot → takings via getRevenueSnapshot/ForRange; the
// deliverable dashboard reader → getRevenueForRange). Nothing here computes a number. Each tile carries
// its source (which helper, when) and the evidence id it was recorded under. A figure with no verified
// value is shown as "unknown" — never 0 (GROUNDING-TEETH). Choosing tiles is code, not a model.

import { formatFigure } from '../design/format'
import type { ArtifactLedger } from '../types'
import type { TurnLedger } from '@/lib/aria/evidence/ledger'

export interface LiveTile {
  key: string
  label: string
  value: number | string | null
  display: string
  unit: string
  unknown: boolean
  source: { id: string; name: string; as_of: string | null }
}

/** Plain-English names for the helpers a figure can come from. */
export const SOURCE_NAMES: Record<string, string> = {
  getBusinessSnapshot: 'Business snapshot (your sales, staff and stock records)',
  fetchDashboardData: 'Sales ledger (completed sales, by AEST day)',
  derived: 'Worked out from the two sales-ledger figures',
  'pos_products.price': 'Your product list',
  decisionRates: 'Worked out from your sales, staff and stock records',
  computeVelocity: 'Your products, completed sales and stock',
}

export const DEFAULT_TILES = ['takings_today', 'sales_count_today', 'takings_week_to_date', 'takings_last_7d', 'revenue_change_7d_pct', 'takings_month_to_date', 'labour_cost_7d', 'low_stock_lines']

const TOPIC_TILES: Array<{ re: RegExp; keys: string[] }> = [
  { re: /\b(sales|takings|revenue|money|trading)\b/i, keys: ['takings_today', 'sales_count_today', 'takings_week_to_date', 'takings_last_7d', 'revenue_change_7d_pct', 'takings_month_to_date', 'revenue_30d', 'revenue_change_30d_pct'] },
  { re: /\b(staff|labour|labor|wages?|roster|hours)\b/i, keys: ['labour_cost_7d', 'labour_hours_7d', 'staff_count', 'takings_last_7d'] },
  { re: /\b(stock|inventory|products?|reorder)\b/i, keys: ['low_stock_lines', 'active_products', 'cost_known_share'] },
  { re: /\b(loyalty|members?|customers?)\b/i, keys: ['loyalty_members', 'sales_count_last_7d'] },
]

/** Pure: which figures a request asks for. Only keys that exist in the ledger are kept. */
export function pickTiles(request: string, available: string[]): string[] {
  const have = new Set(available)
  const want: string[] = []
  for (const t of TOPIC_TILES) if (t.re.test(request)) for (const k of t.keys) if (!want.includes(k)) want.push(k)
  const keys = (want.length ? want : DEFAULT_TILES).filter(k => have.has(k))
  return keys.slice(0, 12)
}

/** Pure: tiles from a ledger. A key the ledger no longer has is an unknown tile, named — not dropped. */
export function liveTiles(ledger: ArtifactLedger, keys: string[], toolBySource: Record<string, string>): LiveTile[] {
  return keys.map(k => {
    const f = ledger.figures[k]
    if (!f) return { key: k, label: k.replace(/_/g, ' '), value: null, display: 'unknown', unit: 'text', unknown: true, source: { id: '', name: 'No longer available from your records', as_of: null } }
    const tool = toolBySource[f.source_id] ?? f.source_id.replace(/:\d+$/, '')
    return {
      key: k, label: f.label, value: f.value, display: formatFigure(f), unit: f.unit, unknown: f.value === null,
      source: { id: f.source_id, name: SOURCE_NAMES[tool] ?? tool, as_of: f.as_of },
    }
  })
}

export function toolNamesFromTurn(turn: Pick<TurnLedger, 'entries'>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const e of turn.entries()) out[e.sourceId] = e.toolName
  return out
}

/** Pure: keep only valid figure keys the owner picked (order kept, no duplicates, max 12). */
export function cleanTileKeys(v: unknown): string[] {
  const out: string[] = []
  for (const k of Array.isArray(v) ? v : []) if (typeof k === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(k) && !out.includes(k)) out.push(k)
  return out.slice(0, 12)
}

/** Live-numbers asks: "live dashboard", "live numbers", "numbers board". */
export const LIVE_RE = /\b(live (dashboard|numbers|figures|scoreboard|tiles)|numbers board|certified (numbers|figures|dashboard))\b/i
