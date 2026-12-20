import { supabaseAdmin } from '@/lib/supabase-admin'
import { embedText } from '@/lib/aria/providers/openai'

/**
 * PARITY-FEAT-1 P4 (H2–H8, decision D9) — MEMORY THAT IS RECALLED BY MEANING.
 *
 * Provider: OpenAI `text-embedding-3-small` (1536 dimensions — the width of
 * aria_business_memory.embedding), through the EXISTING `embedText` in providers/openai.ts. It reads
 * OPENAI_API_KEY; with no key it returns null without a request.
 *
 * ⚠️ NEVER FAILS A TURN OR A WRITE. No key, a timeout, a bad vector → the memory is stored WITHOUT an
 * embedding (the CHECK requires embedding and embedding_model together, so both stay null) and recall
 * falls back to the existing keyword/importance path. Semantic recall is an upgrade, never a dependency.
 *
 * Recall goes through `aria_memory_recall()` (service role only), which itself enforces: this business
 * only, active + not deleted, memory switched on, sensitive rows only when the owner opted in.
 *
 * RULE 11: ~30 input tokens per memory written and per question recalled, at $0.02 / M tokens —
 * entry `memory_embedding` in scripts/ai-cost-model.json.
 */
export const EMBEDDING_MODEL = 'text-embedding-3-small'
export const EMBEDDING_DIMS = 1536
export const RECALL_TIMEOUT_MS = 1_500
/** Below this cosine similarity a memory is not "about" the question. */
export const MIN_SIMILARITY = 0.35

export function isEmbeddingConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return !!(env.OPENAI_API_KEY ?? '').trim()
}

/** pgvector's text form. PostgREST passes it straight to the vector column / parameter. */
export function toPgVector(v: number[]): string {
  return '[' + v.join(',') + ']'
}

export function validVector(v: unknown): v is number[] {
  return Array.isArray(v) && v.length === EMBEDDING_DIMS && v.every(x => typeof x === 'number' && Number.isFinite(x))
}

/** The two columns to spread into a memory row: both set, or neither (the CHECK). */
export async function embeddingColumns(text: string, businessId: string): Promise<{ embedding?: string; embedding_model?: string }> {
  if (!isEmbeddingConfigured()) return {}
  try {
    const v = await embedText(text, businessId, 'memory_embedding')
    if (!validVector(v)) return {}
    return { embedding: toPgVector(v), embedding_model: EMBEDDING_MODEL }
  } catch (e) {
    console.warn('[memory/semantic] embedding failed; stored without one:', (e as Error).message)
    return {}
  }
}

export interface SemanticMemory { id: string; kind: string; topic: string | null; content: string; importance: number; similarity: number }

/** Memories about this question, by meaning. [] when not configured or on any failure (logged). */
export async function semanticRecall(businessId: string, question: string, k = 6): Promise<SemanticMemory[]> {
  if (!isEmbeddingConfigured() || !question.trim()) return []
  try {
    const v = await Promise.race([
      embedText(question, businessId, 'memory_embedding'),
      new Promise<null>(res => setTimeout(() => res(null), RECALL_TIMEOUT_MS)),
    ])
    if (!validVector(v)) return []
    const { data, error } = await supabaseAdmin.rpc('aria_memory_recall', { p_business_id: businessId, p_query: toPgVector(v), p_k: k })
    if (error) { console.error('[memory/semantic] recall failed; keyword recall only:', error.message); return [] }
    return ((data ?? []) as SemanticMemory[]).filter(m => Number(m.similarity) >= MIN_SIMILARITY)
  } catch (e) {
    console.error('[memory/semantic] recall failed; keyword recall only:', (e as Error).message)
    return []
  }
}

/** Put meaning-matched memories first, then the importance list, no duplicates, capped. Pure. */
export function mergeRecall<T extends { id?: string; content: string }>(semantic: T[], rest: T[], cap: number): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const m of [...semantic, ...rest]) {
    const key = m.id ?? m.content
    if (seen.has(key)) continue
    seen.add(key)
    out.push(m)
    if (out.length >= cap) break
  }
  return out
}
