/**
 * INBOX-1 P5 — THE KNOWLEDGE BASE the copilot quotes: the owner's FAQs and policies, pasted in.
 *
 * Retrieval is the LEXICAL half of hybrid search, done in code (BM25 over title + body, title weighted
 * double, light English stemming, stop-words removed). It also reads the FAQs the owner already wrote in
 * Website chat settings (widget_configs.faqs) — one set of answers, not two to keep in sync.
 *
 * The VECTOR half is PARKED: pgvector is live, but no inbox table can hold an embedding without DDL —
 * docs/aria/ddl-pack/15_inbox1.sql (aria_inbox_kb + aria_inbox_kb_search, reciprocal-rank fusion).
 *
 * The KB is owner text: the copilot may quote it, and guardPublicReply treats its figures as the owner's
 * own (a delivery fee typed here can be quoted back). It never overrides the live catalogue for prices,
 * stock or allergens — those are rendered from structured fields only.
 */
import { randomUUID } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { AGENT_TYPES } from './types'
import { loadDoc, mutateDoc } from './store'

export interface KbEntry { id: string; title: string; body: string; updated_at: string }
export interface KbDoc { v: 1; entries: KbEntry[] }
export const MAX_KB = 200
export const MAX_BODY = 8_000

export function normaliseKb(raw: unknown): KbDoc {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { entries?: unknown }
  return { v: 1, entries: Array.isArray(r.entries) ? (r.entries as KbEntry[]).filter(e => e && typeof e.id === 'string' && typeof e.body === 'string') : [] }
}

const STOP = new Set('a an the and or but if of to in on at for from by with is are was were be been am do does did can could would should will shall may might i you we they he she it my your our their me us them this that these those there here what when where which who whom why how have has had not no yes please thanks thank hi hello hey just any some get got'.split(' '))

export function stem(w: string): string {
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3)
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y'
  if (w.length > 4 && w.endsWith('es') && /(sh|ch|x|ss|z)es$/.test(w)) return w.slice(0, -2)
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2)
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1)
  return w
}

export function tokens(text: string): string[] {
  return String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(w => w.length > 1 && !STOP.has(w)).map(stem)
}

export interface KbHit { id: string; title: string; body: string; score: number; source: 'kb' | 'faq' }

/** BM25 (k1 1.2, b 0.75) over the entries; title tokens count twice. Pure. */
export function searchEntries(entries: Array<{ id: string; title: string; body: string; source?: 'kb' | 'faq' }>, query: string, k = 4): KbHit[] {
  const q = [...new Set(tokens(query))]
  if (!q.length || !entries.length) return []
  const docs = entries.map(e => { const t = tokens(e.title); return { e, toks: [...t, ...t, ...tokens(e.body)] } })
  const N = docs.length
  const avg = docs.reduce((s, d) => s + d.toks.length, 0) / N || 1
  const df = new Map<string, number>()
  for (const d of docs) for (const w of new Set(d.toks)) df.set(w, (df.get(w) ?? 0) + 1)
  const hits: KbHit[] = []
  for (const d of docs) {
    const tf = new Map<string, number>()
    for (const w of d.toks) tf.set(w, (tf.get(w) ?? 0) + 1)
    let score = 0
    let matched = 0
    for (const w of q) {
      const f = tf.get(w) ?? 0
      if (!f) continue
      matched++
      const idf = Math.log(1 + (N - (df.get(w) ?? 0) + 0.5) / ((df.get(w) ?? 0) + 0.5))
      score += idf * (f * 2.2) / (f + 1.2 * (1 - 0.75 + 0.75 * d.toks.length / avg))
    }
    if (matched) hits.push({ id: d.e.id, title: d.e.title, body: d.e.body, score: Math.round(score * 1000) / 1000, source: d.e.source ?? 'kb' })
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, k)
}

export async function listKb(businessId: string): Promise<KbEntry[]> {
  return normaliseKb((await loadDoc(businessId, AGENT_TYPES.kb)).config).entries
}

export async function saveKbEntry(businessId: string, input: { id?: string | null; title: string; body: string }): Promise<KbEntry> {
  const entry: KbEntry = { id: input.id || randomUUID(), title: input.title.trim().slice(0, 200), body: input.body.trim().slice(0, MAX_BODY), updated_at: new Date().toISOString() }
  const { result } = await mutateDoc<KbDoc, KbEntry>(businessId, AGENT_TYPES.kb, normaliseKb, doc => {
    const exists = doc.entries.some(e => e.id === entry.id)
    if (!exists && doc.entries.length >= MAX_KB) throw new Error('The knowledge base holds ' + MAX_KB + ' entries — remove one first.')
    return { doc: { ...doc, entries: exists ? doc.entries.map(e => (e.id === entry.id ? entry : e)) : [entry, ...doc.entries] }, result: entry }
  })
  return result as KbEntry
}

export async function deleteKbEntry(businessId: string, id: string): Promise<void> {
  await mutateDoc(businessId, AGENT_TYPES.kb, normaliseKb, doc => ({ doc: { ...doc, entries: doc.entries.filter(e => e.id !== id) } }))
}

/** The owner's KB + the Website chat FAQs, searched together. Throws on a DB error (caller decides). */
export async function searchKb(businessId: string, question: string, k = 4): Promise<KbHit[]> {
  // Sequential on purpose: with Promise.all a failure in the first read left the second one's rejection
  // unhandled (found by the full vitest run).
  const entries = await listKb(businessId)
  const { data: cfg, error } = await supabaseAdmin.from('widget_configs').select('faqs').eq('business_id', businessId).limit(1).maybeSingle()
  if (error) throw new Error('faq read failed: ' + error.message)
  const faqs = (Array.isArray(cfg?.faqs) ? (cfg.faqs as Array<{ q?: string; a?: string }>) : [])
    .filter(f => f?.q && f?.a).map((f, i) => ({ id: 'faq-' + i, title: String(f.q), body: String(f.a), source: 'faq' as const }))
  return searchEntries([...entries.map(e => ({ ...e, source: 'kb' as const })), ...faqs], question, k)
}
