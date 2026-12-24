import { supabaseAdmin } from '@/lib/supabase-admin'
import { isPrivateTurn, turnGoal, turnMemoryOff } from '@/lib/aria/privacy/turn-scope'
import { readPrivacySettings, type PrivacySettings } from '@/lib/aria/privacy/settings'
import { loadChatMarks } from '@/lib/aria/privacy/chat-marks'

/**
 * PARITY-FEAT-1 P2/P4 — THE ONE GATE EVERY MEMORY WRITER PASSES.
 *
 * Before this there were eight writers of aria_business_memory and none of them knew about a private
 * chat, a paused memory, or a sensitive topic. Each writer now asks this gate first (failure pattern
 * #4: one rail, not eight copies of a check).
 *
 *   private turn (turn-scope)             → no write
 *   privacy settings could not be read    → no write (fail closed)
 *   memory paused (memory_enabled=false)  → no write
 *   memory is off for this chat (A15)     → no write (the turn's own flag, or the mark the owner saved)
 *   the source thread is incognito        → no write (crons have no turn scope; they check the row)
 *   sensitive content, owner not opted in → no write
 *   sensitive content, owner opted in     → write with sensitivity='sensitive'
 *
 * Owner-typed memories (the "Add memory" form, house rules the owner states) are the owner's own
 * explicit act, not Aria remembering on its own, and do not pass through here.
 */

/**
 * Sensitive = the categories the DDL names: health, family matters, money troubles, staff
 * performance/discipline. Deliberately conservative keyword patterns — a false "sensitive" costs one
 * memory not kept; a false "normal" keeps something the owner asked Aria not to.
 */
const SENSITIVE_PATTERNS: RegExp[] = [
  // health
  /\b(sick|illness|ill|cancer|surgery|hospital|diagnos\w*|medication|depress\w*|anxiety|mental health|pregnan\w*|miscarriage|chemo|therapy|therapist|disabilit\w*|injur\w*|doctor)\b/i,
  // family matters
  /\b(divorce|separat(ed|ion)|custody|funeral|passed away|died|grief|bereave\w*|my (wife|husband|partner|son|daughter|kids?|mum|dad|mother|father)\b)/i,
  // money troubles
  /\b(debt|bankrupt\w*|insolven\w*|can'?t (afford|pay)|behind on (rent|payments|the rent)|overdue rent|default(ed)? on|loan shark|ato debt|payment plan with the ato|liquidat\w*|repossess\w*)\b/i,
  // staff performance / discipline
  /\b(warning letter|written warning|disciplinar\w*|performance (issue|problem|review|improvement)|underperform\w*|fired|sacked|dismiss(ed|al)|terminat(ed|ion)|steal(ing)?|stole|theft by)\b/i,
]

export function classifySensitivity(text: string | null | undefined): 'normal' | 'sensitive' {
  const t = String(text ?? '')
  return SENSITIVE_PATTERNS.some(p => p.test(t)) ? 'sensitive' : 'normal'
}

export type GateReason = 'private_turn' | 'memory_off_chat' | 'settings_unreadable' | 'memory_paused' | 'incognito_thread' | 'thread_unreadable' | 'sensitive_not_opted_in'

export interface ThreadGate { allowed: boolean; reason?: GateReason; settings?: PrivacySettings; /** GAPS-1 (G5) — the goal the chat sits in: what is learned there stays there. */ goalId?: string | null }

/**
 * May anything from this business (and, if given, this thread) be remembered at all?
 * Checked once per write batch; `sensitivityFor` then decides per memory.
 */
export async function memoryWriteGate(businessId: string, conversationId?: string | null): Promise<ThreadGate> {
  if (isPrivateTurn()) return { allowed: false, reason: 'private_turn' }
  if (turnMemoryOff()) return { allowed: false, reason: 'memory_off_chat' }
  const settings = await readPrivacySettings(businessId)
  if (!settings.readable) return { allowed: false, reason: 'settings_unreadable' }
  if (!settings.memoryEnabled) return { allowed: false, reason: 'memory_paused', settings }
  let goalId = turnGoal()?.id ?? null
  if (conversationId) {
    const marksP = loadChatMarks(businessId).catch((e: Error) => { console.error('[memory-gate] chat marks not read; nothing remembered:', e.message); return null })
    const { data, error } = await supabaseAdmin
      .from('aria_conversations')
      .select('is_incognito, goal_id')
      .eq('id', conversationId)
      .eq('business_id', businessId)
      .maybeSingle()
    if (error) {
      console.error('[memory-gate] thread read failed; nothing remembered:', error.message)
      return { allowed: false, reason: 'thread_unreadable', settings }
    }
    if ((data as { is_incognito?: boolean } | null)?.is_incognito) return { allowed: false, reason: 'incognito_thread', settings }
    const marks = await marksP
    if (!marks) return { allowed: false, reason: 'thread_unreadable', settings }
    if (marks.off.includes(conversationId)) return { allowed: false, reason: 'memory_off_chat', settings }
    goalId = (data as { goal_id?: string | null } | null)?.goal_id ?? goalId
  }
  return { allowed: true, settings, goalId }
}

/** Per memory: its sensitivity, or null when it must not be kept (sensitive, not opted in). */
export function sensitivityFor(content: string, settings: PrivacySettings | undefined): 'normal' | 'sensitive' | null {
  const s = classifySensitivity(content)
  if (s === 'normal') return 'normal'
  return settings?.sensitiveOptIn ? 'sensitive' : null
}
