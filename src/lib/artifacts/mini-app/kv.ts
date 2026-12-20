// PARITY-8 P5 (C14) — per-app saved data. Stored on the app's OWN artifact head
// (aria_task_outputs.data_snapshot.kv) — no new table (DDL-PACK file 14 holds the dedicated-table
// version for when an app outgrows the caps below). Every write is a compare-and-swap on
// data_snapshot.kv_rev, so two phones saving at once never overwrite each other's entry.
//
// Scope: the caller has resolved the signed-in owner's business server-side; every read and write is
// `.eq('business_id', bid).eq('id', appId)` AND the head must be a tool_app — another business's app,
// or any other artifact, is a 404. Entries are APPEND-ONLY through this API (no delete operation).

import { supabaseAdmin } from '@/lib/supabase-admin'
import type { ToolAppSpec } from './spec'

export const KV_MAX_ENTRIES = 1000
export const KV_MAX_VALUE_BYTES = 8 * 1024
export const KV_MAX_TOTAL_BYTES = 600 * 1024
export const KV_KEY_RE = /^(log:[a-z0-9]{4,40}|state)$/

export interface KvEntry { key: string; value: Record<string, unknown>; at: string }
export interface KvState { entries: KvEntry[]; rev: number }

/** Pure: read the kv out of a head's data_snapshot. */
export function kvFromSnapshot(snap: Record<string, unknown> | null): KvState {
  const kv = snap && typeof snap.kv === 'object' && snap.kv ? snap.kv as { entries?: unknown } : null
  const entries = Array.isArray(kv?.entries) ? (kv!.entries as KvEntry[]).filter(e => e && typeof e.key === 'string' && e.value && typeof e.value === 'object') : []
  const rev = Number(snap?.kv_rev ?? 0)
  return { entries, rev: Number.isInteger(rev) && rev >= 0 ? rev : 0 }
}

/** Pure: a value the app may store — a flat object of primitives, within the size cap. */
export function checkValue(v: unknown): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { ok: false, error: 'an entry must be a set of named values' }
  const out: Record<string, unknown> = {}
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(k)) return { ok: false, error: 'bad field name' }
    if (x === null || typeof x === 'boolean' || (typeof x === 'number' && Number.isFinite(x))) out[k] = x
    else if (typeof x === 'string') out[k] = x.slice(0, 500)
    else return { ok: false, error: 'values must be numbers, text or yes/no' }
  }
  if (Buffer.byteLength(JSON.stringify(out)) > KV_MAX_VALUE_BYTES) return { ok: false, error: 'entry too large' }
  return { ok: true, value: out }
}

/** Pure: apply a put. `log:` keys append (a duplicate key is refused); `state` is replaced. */
export function applyPut(state: KvState, key: string, value: Record<string, unknown>, at: string): { ok: true; next: KvState; entry: KvEntry } | { ok: false; status: 400 | 409 | 413; error: string } {
  if (!KV_KEY_RE.test(key)) return { ok: false, status: 400, error: 'bad key' }
  const entry: KvEntry = { key, value, at }
  if (key.startsWith('log:')) {
    if (state.entries.some(e => e.key === key)) return { ok: false, status: 409, error: 'that entry already exists' }
    if (state.entries.filter(e => e.key.startsWith('log:')).length >= KV_MAX_ENTRIES) return { ok: false, status: 413, error: 'this app has reached ' + KV_MAX_ENTRIES + ' saved entries — download them as CSV and ask Aria to start a new log' }
  }
  const entries = key === 'state' ? [...state.entries.filter(e => e.key !== 'state'), entry] : [...state.entries, entry]
  if (Buffer.byteLength(JSON.stringify(entries)) > KV_MAX_TOTAL_BYTES) return { ok: false, status: 413, error: 'this app\'s saved data is full — download it as CSV and ask Aria to start a new log' }
  return { ok: true, next: { entries, rev: state.rev + 1 }, entry }
}

/** Pure: the log as CSV (labels from the app). Cells starting with = + - @ are quoted with a ' (CSV injection). */
export function entriesCsv(app: ToolAppSpec, entries: KvEntry[], productNames: Record<string, string> = {}): string {
  const cols = app.log.columns
  const label = (k: string) => app.fields.find(f => f.key === k)?.label ?? app.outputs.find(o => o.key === k)?.label ?? k
  const isProduct = (k: string) => app.fields.some(f => f.key === k && f.type === 'product')
  const cell = (v: unknown) => {
    let s = v === null || v === undefined ? '' : String(v)
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
  }
  const rows = entries.filter(e => e.key.startsWith('log:')).map(e => [e.at, ...cols.map(c => isProduct(c) && typeof e.value[c] === 'string' ? (productNames[e.value[c] as string] ?? e.value[c]) : e.value[c])])
  return [['Saved at', ...cols.map(label)], ...rows].map(r => r.map(cell).join(',')).join('\n') + '\n'
}

/* ── database ─────────────────────────────────────────────────────────────────────────────────── */

export interface AppHead { id: string; title: string; snapshot: Record<string, unknown> }

export async function readAppHead(businessId: string, appId: string): Promise<AppHead | null> {
  if (!/^[0-9a-f-]{36}$/i.test(appId)) return null
  const { data, error } = await supabaseAdmin.from('aria_task_outputs').select('id, title, data_snapshot')
    .eq('business_id', businessId).eq('id', appId).maybeSingle()
  if (error) throw new Error('Could not read the app: ' + error.message)
  const snap = (data?.data_snapshot ?? null) as Record<string, unknown> | null
  if (!data || snap?.engine !== 'tool_app') return null
  return { id: String(data.id), title: String(data.title ?? ''), snapshot: snap }
}

/** Compare-and-swap put; retries on a concurrent write. */
export async function putEntry(businessId: string, appId: string, key: string, value: Record<string, unknown>): Promise<{ ok: true; entry: KvEntry } | { ok: false; status: 400 | 404 | 409 | 413; error: string }> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const head = await readAppHead(businessId, appId)
    if (!head) return { ok: false, status: 404, error: 'Not found' }
    const state = kvFromSnapshot(head.snapshot)
    const r = applyPut(state, key, value, new Date().toISOString())
    if (!r.ok) return r
    const next = { ...head.snapshot, kv: { entries: r.next.entries }, kv_rev: r.next.rev }
    let q = supabaseAdmin.from('aria_task_outputs').update({ data_snapshot: next }).eq('business_id', businessId).eq('id', appId)
    q = state.rev === 0 && head.snapshot.kv_rev === undefined ? q.is('data_snapshot->kv_rev', null) : q.eq('data_snapshot->>kv_rev', String(state.rev))
    const { data, error } = await q.select('id')
    if (error) throw new Error('Could not save the entry: ' + error.message)
    if (data && data.length === 1) return { ok: true, entry: r.entry }
    // 0 rows: someone else wrote first — re-read and try again.
  }
  return { ok: false, status: 409, error: 'Another device was saving at the same moment — try again.' }
}
