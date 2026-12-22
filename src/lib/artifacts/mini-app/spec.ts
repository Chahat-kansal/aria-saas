// PARITY-8 P5 (C13, C14) — the AI mini-app: what the model writes, re-read into a closed shape.
//
// The model never writes code. It writes this declarative spec (fields, formulas in the expr.ts
// language, warning rules, an optional saved log); a fixed runtime (runtime.ts) draws it inside an
// opaque-origin, no-network sandbox. Every formula is parsed HERE with the same parser the page runs
// and must refer only to declared keys. Prices come only from the owner's products (a `product`
// field reads pos_products.price through price()); typed money in labels/help text is scrubbed like
// every other artifact; dietary/allergen wording from the model is removed (ALLERGEN HARD RULE).

import { ariaExpr } from './expr'
import { cleanModelText } from '../guards'
import type { ArtifactCheckIssue } from '../types'
import type { DecisionPart } from './decision-types'

export const FIELD_TYPES = ['number', 'money', 'temperature', 'text', 'select', 'date', 'time', 'checkbox', 'product', 'staff', 'percent'] as const
export type FieldType = typeof FIELD_TYPES[number]
export const OUTPUT_UNITS = ['AUD', 'number', 'percent', 'hours', 'temperature', 'text'] as const
export type OutputUnit = typeof OUTPUT_UNITS[number]

export interface AppField {
  key: string; label: string; type: FieldType; options?: string[]; required?: boolean; min?: number; max?: number; help?: string
  /** SIM-1 — decision tools only (decision.ts). `start` is a ledger value, or a what-if the model may choose. */
  role?: 'lever' | 'record' | 'assumption'
  start?: number | boolean
  step?: number
  /** Blank counts as nothing (an extra cost the owner may not have). */
  optional?: boolean
  /** The ledger key asked for, kept so a refresh reads it again (even when it was blank). */
  from?: string
  source?: { key: string; label: string; name: string; as_of: string | null; estimated?: boolean }
  /** Why a business fact is blank: shown so the owner knows it was looked for. */
  missing?: string
}
export interface AppOutput { key: string; label: string; formula: string; unit: OutputUnit; dp?: number }
export interface AppRule { when: string; message: string; tone: 'warn' | 'bad' | 'good' }
/** A repeating group (e.g. staff on shift): rows of fields, plus per-row outputs. */
export interface AppGroup { key: string; label: string; fields: AppField[]; outputs: AppOutput[]; min_rows?: number }
export interface AppLog { enabled: boolean; entry_label: string; columns: string[]; summaries: { label: string; agg: 'count' | 'sum' | 'avg' | 'min' | 'max'; key?: string; unit: OutputUnit }[] }

export interface ToolAppSpec {
  version: 1
  title: string
  purpose: string
  fields: AppField[]
  groups: AppGroup[]
  outputs: AppOutput[]
  rules: AppRule[]
  log: AppLog
  /** What the app could not do honestly (shown under it). */
  gaps: string[]
  /** SIM-1 — present on a decision tool (scenarios, verdict, charts, layout). */
  decision?: DecisionPart
}

const KEY_RE = /^[a-z][a-z0-9_]{0,39}$/
const RESERVED = new Set(['pow', 'constructor', 'prototype', 'tostring', 'valueof', 'hasownproperty', '__proto__', 'if', 'round', 'floor', 'ceil', 'abs', 'min', 'max', 'sum', 'avg', 'count', 'price', 'now', 'today', 'id', 'at', 'by'])

export function str(v: unknown, max: number): string { return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '' }
export function oneOf<T extends string>(v: unknown, list: readonly T[], d: T): T { return typeof v === 'string' && (list as readonly string[]).includes(v) ? v as T : d }
export function key(v: unknown): string | null { const k = typeof v === 'string' ? v.trim().toLowerCase() : ''; return KEY_RE.test(k) && !RESERVED.has(k) ? k : null }
export function fin(v: unknown): number | undefined { const n = Number(v); return v !== null && v !== undefined && v !== '' && Number.isFinite(n) ? n : undefined }

/** SIM-1 — the same rule without the function names: `price` is a natural input name, and without a bracket it can only be a key. */
export function plainKey(v: unknown): string | null { const k = typeof v === 'string' ? v.trim().toLowerCase() : ''; return KEY_RE.test(k) && !/^(constructor|prototype|tostring|valueof|hasownproperty|__proto__)$/.test(k) ? k : null }

/** Model prose → safe text: typed money/% become "unknown", dietary claims are removed. */
export function prose(v: unknown, max: number, issues: ArtifactCheckIssue[]): string { const t = str(v, max); return t ? cleanModelText(t, issues).trim() : '' }

function readField(raw: unknown, issues: ArtifactCheckIssue[], seen: Set<string>): AppField | null {
  const f = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const k = key(f.key)
  if (!k || seen.has(k)) return null
  const type = oneOf(f.type, FIELD_TYPES, 'text')
  const label = prose(f.label, 80, issues) || k.replace(/_/g, ' ')
  const options = type === 'select' && Array.isArray(f.options) ? f.options.map(o => prose(o, 60, issues)).filter(Boolean).slice(0, 20) : undefined
  if (type === 'select' && (!options || options.length < 2)) return null
  seen.add(k)
  return { key: k, label, type, options, required: f.required === true || undefined, min: fin(f.min), max: fin(f.max), help: prose(f.help, 160, issues) || undefined }
}

/** Parse + check a formula: every name must be a known key; every group a declared group. */
export function checkFormula(src: string, known: Set<string>, groups: Map<string, Set<string>>): string | null {
  try {
    const c = ariaExpr(src)
    for (const r of c.refs) if (!known.has(r)) return 'refers to "' + r + '", which is not a field'
    for (const g of c.groups) if (!groups.has(g)) return 'refers to group "' + g + '", which does not exist'
    // group.field references must name a field or output of that group
    for (const m of src.matchAll(/\b([a-z_][a-z0-9_]*)\.([a-z_][a-z0-9_]*)\b/g)) { const set = groups.get(m[1]!); if (!set || !set.has(m[2]!)) return 'refers to "' + m[0] + '", which does not exist' }
    return null
  } catch (e) { return (e as Error).message }
}

export function readOutputs(raw: unknown, known: Set<string>, groups: Map<string, Set<string>>, issues: ArtifactCheckIssue[], gaps: string[], seen: Set<string>, keyOf: (v: unknown) => string | null = key): AppOutput[] {
  const out: AppOutput[] = []
  for (const r of (Array.isArray(raw) ? raw : []).slice(0, 20)) {
    const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>
    const k = keyOf(o.key); const formula = str(o.formula, 400)
    if (!k || seen.has(k) || !formula) continue
    const label = prose(o.label, 80, issues) || k.replace(/_/g, ' ')
    const bad = checkFormula(formula, known, groups)
    if (bad) { gaps.push('"' + label + '" was left out: its formula ' + bad); continue }
    seen.add(k); known.add(k)
    const dp = fin(o.dp)
    out.push({ key: k, label, formula, unit: oneOf(o.unit, OUTPUT_UNITS, 'number'), dp: dp === undefined ? undefined : Math.max(0, Math.min(4, Math.floor(dp))) })
  }
  return out
}

/** Re-read whatever the model returned. Never throws; problems become `gaps` and issues. */
export function normaliseToolApp(raw: unknown, fallbackTitle: string, issues: ArtifactCheckIssue[] = []): ToolAppSpec {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const gaps: string[] = (Array.isArray(s.gaps) ? s.gaps : []).map(g => prose(g, 200, issues)).filter(Boolean).slice(0, 8)
  const seen = new Set<string>()
  const fields = (Array.isArray(s.fields) ? s.fields : []).slice(0, 24).map(f => readField(f, issues, seen)).filter((f): f is AppField => !!f)
  const groupDefs: AppGroup[] = []
  const groupKeys = new Map<string, Set<string>>()
  const rawGroupOutputs = new Map<string, unknown>()
  for (const gr of (Array.isArray(s.groups) ? s.groups : []).slice(0, 3)) {
    const g = (gr && typeof gr === 'object' ? gr : {}) as Record<string, unknown>
    const k = key(g.key)
    if (!k || seen.has(k)) continue
    const gSeen = new Set<string>()
    const gFields = (Array.isArray(g.fields) ? g.fields : []).slice(0, 8).map(f => readField(f, issues, gSeen)).filter((f): f is AppField => !!f)
    if (!gFields.length) continue
    seen.add(k)
    groupDefs.push({ key: k, label: prose(g.label, 60, issues) || k, fields: gFields, outputs: [], min_rows: Math.max(0, Math.min(20, Math.floor(fin(g.min_rows) ?? 1))) })
    groupKeys.set(k, new Set(gFields.map(f => f.key)))
    rawGroupOutputs.set(k, g.outputs)
  }
  const topKnown = new Set(fields.map(f => f.key))
  // Per-row outputs see the row's fields + the top-level fields + the group aggregates.
  for (const g of groupDefs) {
    const raw = rawGroupOutputs.get(g.key)
    const rowKnown = new Set([...topKnown, ...groupKeys.get(g.key)!])
    const rowSeen = new Set([...seen, ...groupKeys.get(g.key)!])
    g.outputs = readOutputs(raw, rowKnown, groupKeys, issues, gaps, rowSeen).slice(0, 4)
    for (const o of g.outputs) groupKeys.get(g.key)!.add(o.key)
  }
  const outputs = readOutputs(s.outputs, new Set(topKnown), groupKeys, issues, gaps, seen)
  const allKnown = new Set([...topKnown, ...outputs.map(o => o.key)])
  const rules: AppRule[] = []
  for (const r of (Array.isArray(s.rules) ? s.rules : []).slice(0, 12)) {
    const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>
    const when = str(o.when, 300); const message = prose(o.message, 200, issues)
    if (!when || !message) continue
    const bad = checkFormula(when, allKnown, groupKeys)
    if (bad) { gaps.push('a warning ("' + message.slice(0, 60) + '") was left out: its condition ' + bad); continue }
    rules.push({ when, message, tone: oneOf(o.tone, ['warn', 'bad', 'good'] as const, 'warn') })
  }
  const lg = (s.log && typeof s.log === 'object' ? s.log : {}) as Record<string, unknown>
  const loggable = new Set([...allKnown])
  const columns = (Array.isArray(lg.columns) ? lg.columns : []).map(key).filter((k): k is string => !!k && loggable.has(k)).slice(0, 12)
  const summaries: AppLog['summaries'] = []
  for (const sm of (Array.isArray(lg.summaries) ? lg.summaries : []).slice(0, 6)) {
    const o = (sm && typeof sm === 'object' ? sm : {}) as Record<string, unknown>
    const agg = oneOf(o.agg, ['count', 'sum', 'avg', 'min', 'max'] as const, 'count')
    const k = key(o.key)
    if (agg !== 'count' && (!k || !loggable.has(k))) continue
    summaries.push({ label: prose(o.label, 60, issues) || agg, agg, key: agg === 'count' ? undefined : k!, unit: oneOf(o.unit, OUTPUT_UNITS, 'number') })
  }
  const enabled = lg.enabled === true
  return {
    version: 1,
    title: prose(s.title, 80, issues) || fallbackTitle,
    purpose: prose(s.purpose, 300, issues),
    fields, groups: groupDefs, outputs, rules,
    log: { enabled, entry_label: prose(lg.entry_label, 40, issues) || 'Save entry', columns: enabled ? (columns.length ? columns : [...allKnown].slice(0, 8)) : [], summaries: enabled ? summaries : [] },
    gaps,
  }
}

/** True when the spec has something to show. */
export function isUsableApp(a: ToolAppSpec): boolean { return a.fields.length + a.groups.length > 0 }
