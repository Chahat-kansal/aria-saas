// READS of aria_business_memory MUST filter both is_active=true AND deleted_at IS NULL.
// See PUSHBACK-FIX-1 + RECALL-PARITY-1 for the filter-asymmetry RCA.
import { supabaseAdmin } from '@/lib/supabase-admin'
import { embeddingColumns } from '@/lib/aria/memory/semantic'
import { memoryWriteGate, sensitivityFor } from '@/lib/aria/memory/write-gate'

// FIX-SAFETY-1 P6 — every write from this file had been failing silently, for two reasons, both read
// live from production on 20 Dec 2026:
//   1. The insert named a `source` column. aria_business_memory has no such column (its provenance
//      columns are source_type + source_id), so PostgREST rejected the whole row.
//   2. aria_business_memory_kind_check allows ONLY:
//        preference | fact | tried | decision | concern | goal | pattern
//      Four of the seven triggers used 'business_fact' or 'intent', which the CHECK also rejects.
// The insert was `void`-ed, so neither error was ever seen. Kinds below are mapped onto the allowed
// set; the topic still carries the finer meaning ('upcoming_plans' stays distinguishable from
// 'business_goals' even though both are kind 'goal').
export type MemoryKind = 'preference' | 'fact' | 'tried' | 'decision' | 'concern' | 'goal' | 'pattern'

export const MEMORY_TRIGGERS: Array<{ pattern: RegExp; kind: MemoryKind; topic: string }> = [
  { pattern: /we (open|close|operate|trade) (at|from|until|between)/i, kind: 'fact', topic: 'hours' },
  { pattern: /our (best|busiest|quietest) (day|time|period)/i, kind: 'pattern', topic: 'trading_patterns' },
  { pattern: /our (main|primary|biggest) (supplier|customer|product)/i, kind: 'fact', topic: 'key_relationships' },
  { pattern: /we (charge|price|sell) .* for \$[\d.]+/i, kind: 'fact', topic: 'pricing' },
  { pattern: /(don't|do not|never) (want|like|need)/i, kind: 'preference', topic: 'owner_preferences' },
  // 'intent' → 'goal' (a stated plan is something the owner is aiming at). 'decision' was the other
  // candidate; rejected because "we're thinking of…" is not yet decided. Topic keeps it distinct.
  { pattern: /we're (planning|going to|about to|thinking of)/i, kind: 'goal', topic: 'upcoming_plans' },
  { pattern: /our target|we want to|our goal/i, kind: 'goal', topic: 'business_goals' },
]

export async function maybeWriteMemory(
  businessId: string,
  userMessage: string,
  _assistantResponse: string,
  /** PARITY-FEAT-1 P2 — the thread, so an incognito one is never remembered. Optional: additive. */
  conversationId?: string | null,
): Promise<void> {
  if (!MEMORY_TRIGGERS.some(t => t.pattern.test(userMessage))) return
  const gate = await memoryWriteGate(businessId, conversationId ?? null)
  if (!gate.allowed) return
  for (const trigger of MEMORY_TRIGGERS) {
    if (!trigger.pattern.test(userMessage)) continue

    const sentences = userMessage.split(/[.!?]/).filter(s => trigger.pattern.test(s))
    if (sentences.length === 0) continue
    const content = sentences[0].trim()
    if (content.length < 10) continue
    const sensitivity = sensitivityFor(content, gate.settings)
    if (sensitivity === null) continue   // sensitive, owner not opted in

    // .limit(1): .maybeSingle() ERRORS on more than one match (RULE 7 incident record) — and an
    // errored dedupe read used to look like "no existing memory", so it wrote a duplicate.
    const { data: existing, error: readErr } = await supabaseAdmin
      .from('aria_business_memory')
      .select('id')
      .eq('business_id', businessId)
      .eq('kind', trigger.kind)
      .eq('topic', trigger.topic)
      .eq('is_active', true)
      .is('deleted_at', null)
      .ilike('content', '%' + content.slice(0, 30) + '%')
      .limit(1)
      .maybeSingle()
    if (readErr) {
      // Cannot tell whether it is a duplicate — skip rather than risk writing one.
      console.error('[memory-writer] dedupe read failed; memory not written:', readErr.message)
      continue
    }

    if (!existing) {
      const { error: writeErr } = await supabaseAdmin.from('aria_business_memory').insert({
        business_id: businessId,
        kind: trigger.kind,
        topic: trigger.topic,
        content,
        importance: 7,
        confidence: 0.70,
        source_type: 'conversation',
        is_active: true,
        sensitivity,
        ...(conversationId ? { source_conversation_id: conversationId } : {}),
        ...(gate.goalId ? { goal_id: gate.goalId } : {}), // GAPS-1 (G5)
        ...(await embeddingColumns(content, businessId)),   // P4 — none without a key
      })
      if (writeErr) console.error('[memory-writer] memory NOT written (' + trigger.kind + '/' + trigger.topic + '):', writeErr.message)
    }
  }
}
