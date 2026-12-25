// BRAIN-8 P1 — the artifact's DATA LEDGER: every figure an artifact may show, each with a source_id.
//
// Nothing here computes revenue a new way. The figures come from the helpers that already own them:
//   · the business snapshot (BRAIN-1: getBusinessSnapshot → takings, catalogue, staff, labour, loyalty)
//   · the deliverable dashboard reader (fetchDashboardData → 7/30-day revenue, prior periods, daily
//     series, top products; canonical getRevenueForRange underneath)
//   · pos_products.price — the ONLY source of a printed price (menus, price lists)
//   · the conversation's own evidence ledger rows (BRAIN-3) — figures the owner was already shown
// Each source is recorded in a TurnLedger and stored in aria_evidence_ledger under one turn id, which
// becomes aria_artifact_versions.evidence_turn_id — so "where did this number come from" opens the rows.
//
// UNKNOWN STAYS UNKNOWN: a snapshot fact that is null is a null figure (rendered "unknown"); a derived
// change against a zero/unknown baseline is null, never a made-up percentage.

import { randomUUID } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { TurnLedger, persistTurnLedger, type PersistOutcome } from '@/lib/aria/evidence/ledger'
import type { ArtifactLedger, FigureUnit, LedgerFigure, LedgerTable } from './types'

export interface LedgerSources {
  snapshot?: () => Promise<{ facts: Record<string, unknown>; computed_at: string; unknown_fields: readonly string[] } | null>
  dashboard?: () => Promise<{
    rev7: number; rev30: number; revPrev7: number; revPrev30: number; txCount7: number; lowStock: number
    daily: { date: string; revenue: number; tx: number }[]; topProducts: [string, number][]
  } | null>
  products?: () => Promise<{ id: string; name: string; price: number | null; category: string | null; allergens: string[] | null; description?: string | null; photo?: string | null }[] | null>
  /** SIM-1 — products, costs, weekly units and stock for a decision tool. Read only when one is being made. */
  decision?: () => Promise<import('./mini-app/decision-facts').DecisionSource | null>
  conversationEvidence?: () => Promise<{ source_id: string; tool_name: string; result: unknown; computed_at: string }[] | null>
}

/** Pure: build the ledger from whatever the sources returned. A source that failed is listed in `failed`. */
export function assembleLedger(input: {
  businessId: string
  businessName: string | null
  now: Date
  snapshot: Awaited<ReturnType<NonNullable<LedgerSources['snapshot']>>> | undefined
  dashboard: Awaited<ReturnType<NonNullable<LedgerSources['dashboard']>>> | undefined
  products: Awaited<ReturnType<NonNullable<LedgerSources['products']>>> | undefined
  evidence: Awaited<ReturnType<NonNullable<LedgerSources['conversationEvidence']>>> | undefined
  failed: string[]
}, turn: TurnLedger): ArtifactLedger {
  const figures: Record<string, LedgerFigure> = {}
  const tables: Record<string, LedgerTable> = {}
  const unknown: string[] = [...input.failed.map(f => f + ' could not be read')]
  const at = input.now.toISOString()

  const fig = (key: string, label: string, value: unknown, unit: FigureUnit, source_id: string, as_of: string | null) => {
    const v = typeof value === 'number' ? (Number.isFinite(value) ? value : null) : typeof value === 'string' ? value : null
    figures[key] = { key, label, value: v, unit, source_id, as_of }
    if (v === null) unknown.push(label)
  }

  if (input.snapshot) {
    const s = input.snapshot
    const f = s.facts as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
    const sid = turn.record({ sourceId: 'snapshot', toolName: 'getBusinessSnapshot', result: s.facts, computedAt: s.computed_at })
    const t = f.takings ?? {}
    const tk = (k: string, label: string) => {
      fig('takings_' + k, 'Takings — ' + label, t[k]?.revenue ?? null, 'AUD', sid, s.computed_at)
      fig('sales_count_' + k, 'Sales — ' + label, t[k]?.transaction_count ?? null, 'count', sid, s.computed_at)
    }
    tk('today', 'today'); tk('week_to_date', 'week to date'); tk('last_7d', 'last 7 days'); tk('last_28d', 'last 28 days'); tk('month_to_date', 'month to date')
    fig('active_products', 'Active products', f.catalogue?.active_products ?? null, 'count', sid, s.computed_at)
    fig('low_stock_lines', 'Lines at or below reorder level', f.catalogue?.low_stock_lines ?? null, 'count', sid, s.computed_at)
    fig('staff_count', 'Active staff', f.staff?.count ?? null, 'count', sid, s.computed_at)
    fig('labour_hours_7d', 'Labour hours — last 7 days', f.labour_7d?.hours ?? null, 'hours', sid, s.computed_at)
    fig('labour_cost_7d', 'Labour cost — last 7 days', f.labour_7d?.cost ?? null, 'AUD', sid, s.computed_at)
    fig('cost_known_share', 'Products with a recorded cost', f.costs?.known_share_pct ?? null, 'percent', sid, s.computed_at)
    fig('loyalty_members', 'Loyalty members', f.loyalty?.enrolled_members ?? null, 'count', sid, s.computed_at)
    for (const u of s.unknown_fields ?? []) if (!unknown.includes(u)) unknown.push(String(u))
  }

  if (input.dashboard) {
    const d = input.dashboard
    const sid = turn.record({ sourceId: 'dashboard', toolName: 'fetchDashboardData', result: d, computedAt: at })
    fig('revenue_7d', 'Revenue — last 7 days', d.rev7, 'AUD', sid, at)
    fig('revenue_30d', 'Revenue — last 30 days', d.rev30, 'AUD', sid, at)
    fig('revenue_prev_7d', 'Revenue — the 7 days before', d.revPrev7, 'AUD', sid, at)
    fig('revenue_prev_30d', 'Revenue — the 30 days before', d.revPrev30, 'AUD', sid, at)
    fig('transactions_7d', 'Transactions — last 7 days', d.txCount7, 'count', sid, at)
    // Derived in code, from two ledger figures; unknown against a zero baseline (never a made-up %).
    const pct = (a: number, b: number) => (b > 0 ? Math.round(((a - b) / b) * 1000) / 10 : null)
    const did = turn.record({ sourceId: 'derived:revenue_change', toolName: 'derived', params: { from: ['revenue_7d', 'revenue_prev_7d', 'revenue_30d', 'revenue_prev_30d'] }, result: { revenue_change_7d_pct: pct(d.rev7, d.revPrev7), revenue_change_30d_pct: pct(d.rev30, d.revPrev30) }, computedAt: at })
    fig('revenue_change_7d_pct', 'Revenue change vs the 7 days before', pct(d.rev7, d.revPrev7), 'percent', did, at)
    fig('revenue_change_30d_pct', 'Revenue change vs the 30 days before', pct(d.rev30, d.revPrev30), 'percent', did, at)
    tables.daily_revenue_7d = {
      key: 'daily_revenue_7d', label: 'Revenue by day — last 7 days', source_id: sid, as_of: at,
      columns: [{ key: 'date', label: 'Day', unit: 'date' }, { key: 'revenue', label: 'Revenue', unit: 'AUD' }, { key: 'sales', label: 'Sales', unit: 'count' }],
      rows: d.daily.map(p => ({ date: p.date, revenue: Math.round(p.revenue * 100) / 100, sales: p.tx })),
    }
    tables.top_products_7d = {
      key: 'top_products_7d', label: 'Top products — last 7 days', source_id: sid, as_of: at,
      columns: [{ key: 'product', label: 'Product', unit: 'text' }, { key: 'revenue', label: 'Revenue', unit: 'AUD' }],
      rows: d.topProducts.map(([name, rev]) => ({ product: name, revenue: Math.round(rev * 100) / 100 })),
    }
  }

  if (input.products) {
    const sid = turn.record({ sourceId: 'pos_products', toolName: 'pos_products.price', queryText: 'select id,name,price,category,allergens,description,image_url from pos_products where business_id=$1 and is_active and deleted_at is null', result: input.products, rowCount: input.products.length, computedAt: at })
    tables.price_list = {
      key: 'price_list', label: 'Price list (from your products)', source_id: sid, as_of: at,
      columns: [{ key: 'product', label: 'Item', unit: 'text' }, { key: 'category', label: 'Category', unit: 'text' }, { key: 'price', label: 'Price', unit: 'AUD' }, { key: 'allergens', label: 'Allergens (owner-entered)', unit: 'text' },
        ...(input.products.some(p => p.description) ? [{ key: 'description', label: 'Description', unit: 'text' as const }] : [])],
      rows: input.products.map(p => ({
        product: p.name,
        category: p.category ?? null,
        price: typeof p.price === 'number' && Number.isFinite(p.price) ? p.price : null,
        // Structured owner field only — never model text (ALLERGEN HARD RULE).
        allergens: Array.isArray(p.allergens) && p.allergens.length ? p.allergens.join(', ') : null,
        ...(p.description ? { description: p.description } : {}),
        // FREE-DESIGN-1 — for the page designer only; not a column, so no table or spreadsheet prints a web address.
        ...(p.photo ? { photo: p.photo } : {}),
      })),
    }
  }

  if (input.evidence && input.evidence.length) {
    // Figures the owner was already shown in this conversation: top-level scalar numbers of each row.
    let n = 0
    for (const e of input.evidence) {
      if (!e.result || typeof e.result !== 'object' || Array.isArray(e.result)) continue
      for (const [k, v] of Object.entries(e.result as Record<string, unknown>)) {
        if (typeof v !== 'number' || !Number.isFinite(v) || n >= 40) continue
        const key = ('ev_' + e.source_id + '_' + k).toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/_+/g, '_').slice(0, 64)
        if (!/^[a-z]/.test(key) || figures[key]) continue
        const unit: FigureUnit = /revenue|amount|total|cost|price|spend|takings|sales_value|aud|dollars/i.test(k) ? 'AUD' : /pct|percent|rate|share/i.test(k) ? 'percent' : 'count'
        figures[key] = { key, label: k.replace(/_/g, ' ') + ' (' + e.tool_name + ')', value: v, unit, source_id: e.source_id, as_of: e.computed_at }
        n++
      }
    }
  }

  const biz = (input.snapshot?.facts as { business?: { name?: string | null; timezone?: string | null } } | undefined)?.business
  return {
    business_id: input.businessId, business_name: input.businessName ?? biz?.name ?? null, tz: biz?.timezone ?? null,
    generated_at: at, figures, tables, unknown: [...new Set(unknown)],
  }
}

/** The real sources. Each one's failure is caught here and NAMED (RULE 7) — never a silent empty. */
export function defaultLedgerSources(businessId: string, conversationId: string | null): LedgerSources {
  return {
    snapshot: async () => {
      const { getBusinessSnapshot } = await import('@/lib/aria/snapshot/business-snapshot')
      const r = await getBusinessSnapshot(businessId)
      return { facts: r.snapshot.facts as unknown as Record<string, unknown>, computed_at: r.snapshot.computed_at, unknown_fields: r.snapshot.unknown_fields }
    },
    dashboard: async () => {
      const { fetchDashboardData } = await import('@/lib/aria/deliverables')
      return fetchDashboardData(businessId)
    },
    products: async () => {
      const { data, error } = await supabaseAdmin.from('pos_products')
        // The category lives on pos_categories (category_id); the text column beside it is empty on real shops.
        .select('id, name, price, category, allergens, description, image_url, pos_categories(name)')
        .eq('business_id', businessId).eq('is_active', true).is('deleted_at', null)
        .order('category', { ascending: true }).order('name', { ascending: true }).limit(300)
      if (error) throw new Error('pos_products read failed: ' + error.message)
      const cat = (r: Record<string, unknown>) => { const c = r.pos_categories as { name?: string } | { name?: string }[] | null; return ((Array.isArray(c) ? c[0]?.name : c?.name) ?? (r.category as string | null) ?? null) || null }
      return ((data ?? []) as Record<string, unknown>[]).map(r => ({ id: String(r.id), name: String(r.name ?? ''), price: r.price === null || r.price === undefined ? null : Number(r.price), category: cat(r), allergens: (r.allergens as string[] | null) ?? null, description: (r.description as string | null)?.trim() || null, photo: (r.image_url as string | null) || null }))
        .sort((a, b) => (a.category ?? '\uffff').localeCompare(b.category ?? '\uffff') || a.name.localeCompare(b.name))
    },
    conversationEvidence: conversationId ? async () => {
      const { data, error } = await supabaseAdmin.from('aria_evidence_ledger')
        .select('source_id, tool_name, result, computed_at')
        .eq('business_id', businessId).eq('conversation_id', conversationId)
        .order('created_at', { ascending: false }).limit(12)
      if (error) throw new Error('evidence ledger read failed: ' + error.message)
      return (data ?? []) as { source_id: string; tool_name: string; result: unknown; computed_at: string }[]
    } : undefined,
  }
}

export interface BuiltLedger {
  ledger: ArtifactLedger
  turnId: string
  turn: TurnLedger
}

/** Read every source (in parallel), assemble, and return the ledger + the turn it is recorded under. */
export async function buildArtifactLedger(
  businessId: string,
  opts: { businessName?: string | null; conversationId?: string | null; sources?: LedgerSources; now?: Date } = {},
): Promise<BuiltLedger> {
  const sources = opts.sources ?? defaultLedgerSources(businessId, opts.conversationId ?? null)
  const failed: string[] = []
  const run = async <T>(name: string, fn: (() => Promise<T>) | undefined): Promise<T | undefined> => {
    if (!fn) return undefined
    try { return await fn() } catch (e) { console.error('[artifacts/ledger] ' + name + ':', (e as Error).message); failed.push(name); return undefined }
  }
  const [snapshot, dashboard, products, evidence] = await Promise.all([
    run('snapshot', sources.snapshot), run('dashboard', sources.dashboard), run('products', sources.products), run('conversation evidence', sources.conversationEvidence),
  ])
  const turnId = randomUUID()
  const turn = new TurnLedger(turnId)
  const ledger = assembleLedger({
    businessId, businessName: opts.businessName ?? null, now: opts.now ?? new Date(),
    snapshot: snapshot ?? undefined, dashboard: dashboard ?? undefined, products: products ?? undefined, evidence: evidence ?? undefined, failed,
  }, turn)
  return { ledger, turnId, turn }
}

/** Store the sources in aria_evidence_ledger. Never throws (persistTurnLedger's contract). */
export function persistArtifactLedger(b: BuiltLedger, businessId: string, conversationId: string | null): Promise<PersistOutcome> {
  return persistTurnLedger(b.turn, businessId, conversationId)
}

/** What the writer model is shown: keys, labels, units and current display values; tables as a catalogue. */
export function ledgerCatalogue(ledger: ArtifactLedger, formatter: (f: LedgerFigure) => string): string {
  const lines: string[] = ['FIGURES (reference as {{fig:key}} in text, or by key in kpis/chart blocks):']
  for (const f of Object.values(ledger.figures)) lines.push('- ' + f.key + ' — ' + f.label + ' = ' + formatter(f))
  lines.push('', 'TABLES (reference by key in table/chart/menu_section blocks):')
  for (const t of Object.values(ledger.tables)) {
    lines.push('- ' + t.key + ' — ' + t.label + ' · ' + t.rows.length + ' rows · columns: ' + t.columns.map(c => c.key).join(', '))
    if (t.key === 'price_list') {
      const cats = [...new Set(t.rows.map(r => r.category).filter(Boolean))].slice(0, 30)
      if (cats.length) lines.push('  categories: ' + cats.join(', '))
    }
    for (const r of t.rows.slice(0, 3)) lines.push('  e.g. ' + JSON.stringify({ ...r, photo: undefined }))
    const shots = t.rows.filter(r => r.photo).length
    if (shots) lines.push('  photos: ' + shots + ' of ' + t.rows.length + ' rows have one (page designer only)')
    if (t.key === 'price_list') { const n: Record<string, number> = {}; for (const r of t.rows) n[String(r.category ?? '(none)')] = (n[String(r.category ?? '(none)')] ?? 0) + 1; lines.push('  rows per category: ' + Object.entries(n).map(([k, v]) => k + ' ' + v).join(', ')) }
  }
  if (ledger.unknown.length) lines.push('', 'UNKNOWN (no verified figure exists — say so, never estimate): ' + ledger.unknown.join('; '))
  return lines.join('\n')
}
