/**
 * INBOX-1 P3 — PIPELINES. Kanban deals for the money that arrives through conversations: catering,
 * events, large orders, wholesale. Linked to the conversation and the customer record; every stage
 * change is logged (who, from, to, when). Values are the owner's own figure or UNKNOWN — a deal with no
 * value is never counted as $0 in a stage total (GROUNDING-TEETH).
 *
 * Stored as the `inbox_deals` agent_settings document (no new schema — ddl-pack 15 has the tables).
 */
import { randomUUID } from 'node:crypto'
import { AGENT_TYPES } from './types'
import { mutateDoc, loadDoc } from './store'

export const STAGES = ['new', 'quoted', 'confirmed', 'won', 'lost'] as const
export type Stage = (typeof STAGES)[number]
export const KINDS = ['catering', 'event', 'large_order', 'wholesale', 'other'] as const
export type DealKind = (typeof KINDS)[number]
export type Actor = 'owner' | 'staff' | 'flow'

export interface DealEvent { at: string; from: Stage | null; to: Stage; actor: Actor }
export interface Deal {
  id: string; title: string; kind: DealKind; stage: Stage
  value_cents: number | null
  customer_id: string | null; thread_id: string | null
  due_date: string | null; notes: string | null
  created_at: string; updated_at: string
  history: DealEvent[]
}
export interface DealsDoc { v: 1; deals: Deal[] }

export const MAX_DEALS = 500

export function normaliseDeals(raw: unknown): DealsDoc {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { deals?: unknown }
  const deals = Array.isArray(r.deals) ? (r.deals as Deal[]).filter(d => d && typeof d.id === 'string' && (STAGES as readonly string[]).includes(d.stage)) : []
  return { v: 1, deals }
}

export function newDeal(input: { title: string; kind: DealKind; value_cents?: number | null; customer_id?: string | null; thread_id?: string | null; due_date?: string | null; notes?: string | null; actor: Actor }, now = new Date()): Deal {
  const at = now.toISOString()
  return {
    id: randomUUID(), title: input.title.trim().slice(0, 200), kind: input.kind, stage: 'new',
    value_cents: input.value_cents ?? null, customer_id: input.customer_id ?? null, thread_id: input.thread_id ?? null,
    due_date: input.due_date ?? null, notes: input.notes ?? null, created_at: at, updated_at: at,
    history: [{ at, from: null, to: 'new', actor: input.actor }],
  }
}

/** Move a deal; logs the change. Same stage → unchanged (no event). */
export function moveDeal(d: Deal, to: Stage, actor: Actor, now = new Date()): Deal {
  if (d.stage === to) return d
  const at = now.toISOString()
  return { ...d, stage: to, updated_at: at, history: [...d.history, { at, from: d.stage, to, actor }].slice(-100) }
}

/** Per-stage count and value. `unknown` counts deals with no value — never folded in as $0. */
export function stageTotals(deals: Deal[]): Record<Stage, { count: number; value_cents: number; unknown: number }> {
  const out = Object.fromEntries(STAGES.map(s => [s, { count: 0, value_cents: 0, unknown: 0 }])) as Record<Stage, { count: number; value_cents: number; unknown: number }>
  for (const d of deals) {
    const t = out[d.stage]
    t.count++
    if (d.value_cents == null) t.unknown++
    else t.value_cents += d.value_cents
  }
  return out
}

/** Over the cap, the oldest closed (won/lost) deals leave first; open deals are never dropped. */
export function capDeals(deals: Deal[]): Deal[] {
  if (deals.length <= MAX_DEALS) return deals
  const closed = deals.filter(d => d.stage === 'won' || d.stage === 'lost').sort((a, b) => Date.parse(a.updated_at) - Date.parse(b.updated_at))
  const drop = new Set(closed.slice(0, deals.length - MAX_DEALS).map(d => d.id))
  return deals.filter(d => !drop.has(d.id))
}

export async function listDeals(businessId: string): Promise<Deal[]> {
  return normaliseDeals((await loadDoc(businessId, AGENT_TYPES.deals)).config).deals
}

export async function createDeal(businessId: string, input: Parameters<typeof newDeal>[0]): Promise<Deal> {
  const d = newDeal(input)
  await mutateDoc(businessId, AGENT_TYPES.deals, normaliseDeals, doc => ({ doc: { ...doc, deals: capDeals([d, ...doc.deals]) } }))
  return d
}

export async function updateDeal(businessId: string, id: string, patch: { stage?: Stage; title?: string; value_cents?: number | null; notes?: string | null; due_date?: string | null; kind?: DealKind }, actor: Actor): Promise<Deal | null> {
  const { result } = await mutateDoc<DealsDoc, Deal | null>(businessId, AGENT_TYPES.deals, normaliseDeals, doc => {
    let found: Deal | null = null
    const deals = doc.deals.map(d => {
      if (d.id !== id) return d
      let n: Deal = { ...d }
      if (patch.title !== undefined) n.title = patch.title.trim().slice(0, 200)
      if (patch.kind !== undefined) n.kind = patch.kind
      if (patch.value_cents !== undefined) n.value_cents = patch.value_cents
      if (patch.notes !== undefined) n.notes = patch.notes
      if (patch.due_date !== undefined) n.due_date = patch.due_date
      if (patch.stage) n = moveDeal(n, patch.stage, actor)
      n.updated_at = new Date().toISOString()
      found = n
      return n
    })
    return { doc: { ...doc, deals }, result: found }
  })
  return result ?? null
}
