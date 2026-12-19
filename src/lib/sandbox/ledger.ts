// BRAIN-7 PHASE 3 — the data ledger written into the sandbox.
//
// Design (Aria brain architecture, "Data ledger"): typed tools compute every figure on the server;
// the server writes them into the VM as a READ-ONLY `ledger.json`; the VM never gets database
// credentials; model-written code may only reference ledger keys (e.g. `ledger.figures.rev_7d`),
// never literal business numbers.
//
// This module only BUILDS and VALIDATES the file. Computing the figures stays with the typed tools
// that already own them (getRevenueSnapshot etc.) — this is not a fourth revenue path.

import { isUuid } from './config'
import type { SandboxInputFile } from './runner'

export interface LedgerEntry {
  /** snake_case key the artifact code references, e.g. `rev_7d`. */
  key: string
  /** A verified figure. NaN/Infinity are refused; unknown is `null`, never a stand-in number. */
  value: number | string | boolean | null
  /** e.g. 'AUD', 'count', '%'. */
  unit?: string
  /** Which typed tool / table produced it, e.g. 'getRevenueSnapshot'. Required. */
  source: string
  /** ISO timestamp or date the figure is true as of. */
  asOf?: string
}

export interface Ledger {
  version: 1
  businessId: string
  generatedAt: string
  figures: Record<string, { value: LedgerEntry['value']; unit?: string; source: string; asOf?: string }>
}

export const LEDGER_FILE_NAME = 'ledger.json'
export const MAX_LEDGER_ENTRIES = 2000
export const MAX_LEDGER_BYTES = 2 * 1024 * 1024
const KEY_RE = /^[a-z][a-z0-9_]{0,63}$/
const MAX_STRING = 2000

export type LedgerBuild = { ok: true; ledger: Ledger; json: string } | { ok: false; error: string }

export function buildLedger(businessId: string, entries: LedgerEntry[], generatedAt: Date = new Date()): LedgerBuild {
  if (!isUuid(businessId)) return { ok: false, error: 'businessId must be a uuid' }
  if (!Array.isArray(entries)) return { ok: false, error: 'entries must be an array' }
  if (entries.length > MAX_LEDGER_ENTRIES) return { ok: false, error: 'too many ledger entries (max ' + MAX_LEDGER_ENTRIES + ')' }

  const figures: Ledger['figures'] = {}
  for (const e of entries) {
    if (!e || typeof e.key !== 'string' || !KEY_RE.test(e.key)) return { ok: false, error: 'invalid ledger key: ' + String(e?.key) }
    if (Object.prototype.hasOwnProperty.call(figures, e.key)) return { ok: false, error: 'duplicate ledger key: ' + e.key }
    if (typeof e.source !== 'string' || !e.source.trim()) return { ok: false, error: 'ledger entry ' + e.key + ' has no source' }
    const v = e.value
    if (v === undefined) return { ok: false, error: 'ledger entry ' + e.key + ' is undefined (use null for unknown)' }
    if (typeof v === 'number' && !Number.isFinite(v)) return { ok: false, error: 'ledger entry ' + e.key + ' is not a finite number' }
    if (typeof v === 'string' && v.length > MAX_STRING) return { ok: false, error: 'ledger entry ' + e.key + ' string too long' }
    if (v !== null && !['number', 'string', 'boolean'].includes(typeof v)) return { ok: false, error: 'ledger entry ' + e.key + ' has an unsupported type' }
    figures[e.key] = { value: v, source: e.source, ...(e.unit ? { unit: e.unit } : {}), ...(e.asOf ? { asOf: e.asOf } : {}) }
  }

  // Stable key order, so the same figures always produce the same bytes.
  const sorted: Ledger['figures'] = {}
  for (const k of Object.keys(figures).sort()) sorted[k] = figures[k]
  const ledger: Ledger = { version: 1, businessId, generatedAt: generatedAt.toISOString(), figures: sorted }
  const json = JSON.stringify(ledger, null, 2)
  if (Buffer.byteLength(json) > MAX_LEDGER_BYTES) return { ok: false, error: 'ledger exceeds ' + MAX_LEDGER_BYTES + ' bytes' }
  return { ok: true, ledger, json }
}

/** The ledger as a runner input: /vercel/sandbox/job/in/ledger.json, mode 0444. */
export function ledgerInputFile(json: string): SandboxInputFile {
  return { name: LEDGER_FILE_NAME, content: json, mode: 0o444 }
}
