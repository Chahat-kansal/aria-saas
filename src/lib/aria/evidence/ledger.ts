/**
 * BRAIN-3 P2 — THE PER-TURN EVIDENCE LEDGER.
 *
 * Every figure-bearing lane records what its tools and queries RETURNED, one entry per result, under a
 * `source_id`. After the answer is written, the one number-matcher (`./number-matcher.ts`) maps each
 * figure in it to the entries that back it; the turn's response carries that map (additively, inside
 * `provenance.evidence`), and the rows are stored in `public.aria_evidence_ledger` (DDL-PACK-PARITY 06,
 * applied and verified live 20 Dec 2026) so "show where this came from" can show the actual rows.
 *
 * ⚠️ A LEDGER WRITE NEVER BLOCKS OR FAILS THE ANSWER. `persistTurnLedger` never throws; the route calls
 * it from `waitUntil` after the response is rendered. Every failure is logged with its reason (RULE 7).
 *
 * Bounds (the table's CHECKs, enforced here so a write is never rejected for size):
 *   source_id `^[A-Za-z0-9_.:-]{1,64}$` · tool_name 1–80 · params ≤ 16 KB · query_text ≤ 8000 ·
 *   result ≤ 256 KB. An oversized result is stored as `{ _truncated, bytes, numbers }` — every number it
 *   held is kept, so a receipt still matches — and `result_sha256` is the hash of the FULL original.
 *
 * Ownership: `businessId` comes from the turn envelope, which the route resolved through
 * `withBusinessContext` (the user owns it). `conversationId` is checked against that business before it
 * is written; a conversation that is not this business's is stored as NULL, never trusted.
 */
import { createHash } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { numbersInData } from '../ask/pipeline/verify'
import type { EvidenceNumbers } from './number-matcher'

export const SOURCE_ID_RE = /^[A-Za-z0-9_.:-]{1,64}$/
export const MAX_RESULT_BYTES = 262_144
export const MAX_PARAMS_BYTES = 16_384
export const MAX_QUERY_TEXT = 8000
/** Numbers kept from a truncated result. */
const MAX_KEPT_NUMBERS = 20_000

export interface LedgerEntry {
  readonly sourceId: string
  readonly toolName: string
  readonly params: Record<string, unknown>
  readonly queryText: string | null
  readonly result: unknown
  readonly rowCount: number | null
  readonly computedAt: string
  /** Every finite number in `result` — what the matcher compares against. */
  readonly numbers: readonly number[]
}

/** A safe source id: allowed characters only, ≤ 64. */
export function sanitiseSourceId(raw: string): string {
  const cleaned = String(raw ?? '').replace(/[^A-Za-z0-9_.:-]+/g, '_').replace(/^_+|_+$/g, '')
  return (cleaned || 'source').slice(0, 64)
}

function bytes(v: unknown): number {
  try { return Buffer.byteLength(JSON.stringify(v) ?? 'null', 'utf8') } catch { return Infinity }
}

/** JSON-safe copy (undefined → dropped, BigInt / cycles → string). */
function jsonSafe(v: unknown): unknown {
  try {
    const seen = new WeakSet<object>()
    return JSON.parse(JSON.stringify(v ?? null, (_k, x) => {
      if (typeof x === 'bigint') return x.toString()
      if (x && typeof x === 'object') { if (seen.has(x)) return '[cycle]'; seen.add(x) }
      return x
    }))
  } catch { return String(v) }
}

export class TurnLedger {
  readonly turnId: string
  private readonly items: LedgerEntry[] = []
  private readonly ids = new Set<string>()

  constructor(turnId: string) { this.turnId = turnId }

  /**
   * Record one tool/query result. Returns the source id it was stored under (made unique within the
   * turn by suffixing `:2`, `:3`… — the table's UNIQUE (business_id, turn_id, source_id)).
   */
  record(e: {
    sourceId: string
    toolName: string
    params?: Record<string, unknown>
    queryText?: string | null
    result: unknown
    rowCount?: number | null
    computedAt?: string
  }): string {
    const base = sanitiseSourceId(e.sourceId)
    let id = base
    for (let n = 2; this.ids.has(id); n++) id = sanitiseSourceId(base.slice(0, 60) + ':' + n)
    this.ids.add(id)
    const result = jsonSafe(e.result)
    this.items.push({
      sourceId: id,
      toolName: String(e.toolName || 'unknown').slice(0, 80),
      params: (jsonSafe(e.params ?? {}) ?? {}) as Record<string, unknown>,
      queryText: e.queryText ? String(e.queryText).slice(0, MAX_QUERY_TEXT) : null,
      result,
      rowCount: typeof e.rowCount === 'number' && Number.isFinite(e.rowCount) && e.rowCount >= 0 ? Math.floor(e.rowCount) : null,
      computedAt: e.computedAt && Number.isFinite(new Date(e.computedAt).getTime()) ? e.computedAt : new Date().toISOString(),
      numbers: numbersInData(result),
    })
    return id
  }

  entries(): readonly LedgerEntry[] { return this.items }

  /** What the matcher needs. */
  numbers(): EvidenceNumbers[] { return this.items.map(i => ({ sourceId: i.sourceId, numbers: i.numbers })) }

  get size(): number { return this.items.length }
}

export interface LedgerRow {
  business_id: string
  conversation_id: string | null
  turn_id: string
  source_id: string
  tool_name: string
  params: Record<string, unknown>
  query_text: string | null
  result: unknown
  result_sha256: string
  row_count: number | null
  computed_at: string
}

/** Pure: the rows to insert, each inside the table's CHECK bounds. */
export function ledgerRows(ledger: TurnLedger, businessId: string, conversationId: string | null): LedgerRow[] {
  return ledger.entries().map(e => {
    const full = JSON.stringify(e.result ?? null)
    const sha = createHash('sha256').update(full, 'utf8').digest('hex')
    const result = bytes(e.result) <= MAX_RESULT_BYTES
      ? e.result
      : { _truncated: true, bytes: Buffer.byteLength(full, 'utf8'), numbers: e.numbers.slice(0, MAX_KEPT_NUMBERS) }
    const params = bytes(e.params) <= MAX_PARAMS_BYTES ? e.params : { _truncated: true, bytes: bytes(e.params) }
    return {
      business_id: businessId,
      conversation_id: conversationId,
      turn_id: ledger.turnId,
      source_id: SOURCE_ID_RE.test(e.sourceId) ? e.sourceId : sanitiseSourceId(e.sourceId),
      tool_name: e.toolName,
      params,
      query_text: e.queryText,
      result,
      result_sha256: sha,
      row_count: e.rowCount,
      computed_at: e.computedAt,
    }
  })
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type PersistOutcome = 'stored' | 'empty' | 'failed'

/**
 * Store the turn's ledger. NEVER throws. The conversation id is written only after it is proven to be
 * this business's thread.
 */
export async function persistTurnLedger(
  ledger: TurnLedger,
  businessId: string,
  conversationId: string | null,
  db: typeof supabaseAdmin = supabaseAdmin,
): Promise<PersistOutcome> {
  try {
    if (ledger.size === 0) return 'empty'
    let conv: string | null = null
    if (conversationId && UUID_RE.test(conversationId)) {
      const { data, error } = await db.from('aria_conversations').select('id').eq('id', conversationId).eq('business_id', businessId).limit(1).maybeSingle()
      if (error) console.error('[evidence-ledger] conversation ownership check failed; storing without it:', error.message)
      else if (data) conv = conversationId
      else console.warn('[evidence-ledger] conversation is not this business\'s; storing without it', businessId)
    }
    const { error } = await db.from('aria_evidence_ledger').insert(ledgerRows(ledger, businessId, conv))
    if (error) { console.error('[evidence-ledger] insert failed (answer unaffected):', error.message); return 'failed' }
    return 'stored'
  } catch (e) {
    console.error('[evidence-ledger] persist failed (answer unaffected):', (e as Error).message)
    return 'failed'
  }
}
