import { supabaseAdmin } from '@/lib/supabase-admin'
import { loadChatMarks } from './chat-marks'

/**
 * PARITY-FEAT-1 P2 — is this thread a private (incognito) chat?
 *
 * ⚠️ FAILS PRIVATE. If the row cannot be read, the turn is treated as private: the cost of that
 * mistake is one ordinary chat that writes no memory and logs no summary; the cost of the opposite
 * mistake is a private chat's words in memory. No thread id (a brand-new chat) is not incognito —
 * a private chat is always created first, by POST /api/aria/ask/private, with its id.
 */
export async function isIncognitoThread(businessId: string, conversationId: string | null | undefined): Promise<boolean> {
  return (await threadPrivacy(businessId, conversationId)).incognito
}

/**
 * PARITY-FEAT-1 P3 — the same read, also returning the thread's purge date, so a private chat's
 * files go when the chat goes. On a failed read: private, and the purge date is unknown (null) —
 * the caller then uses the 30-day ceiling from now.
 */
export async function threadPrivacy(
  businessId: string, conversationId: string | null | undefined,
): Promise<{ incognito: boolean; purgeAfter: string | null; goalId?: string | null }> {
  if (!conversationId) return { incognito: false, purgeAfter: null }
  try {
    const { data, error } = await supabaseAdmin
      .from('aria_conversations')
      .select('is_incognito, purge_after, goal_id')
      .eq('id', conversationId)
      .eq('business_id', businessId)
      .maybeSingle()
    if (error) {
      console.error('[incognito] thread read failed; treating the turn as private:', error.message)
      return { incognito: true, purgeAfter: null }
    }
    const row = data as { is_incognito?: boolean; purge_after?: string | null; goal_id?: string | null } | null
    // P4 — the thread's goal comes back on the same read, so a chat inside a goal costs no extra query.
    return { incognito: row?.is_incognito === true, purgeAfter: row?.is_incognito ? (row.purge_after ?? null) : null, goalId: row?.goal_id ?? null }
  } catch (e) {
    console.error('[incognito] thread read failed; treating the turn as private:', (e as Error).message)
    return { incognito: true, purgeAfter: null }
  }
}

/** FEAT-186 (A15) — has the owner switched memory off for this chat? Fails OFF, for the same reason as above. */
export async function chatMemoryOff(businessId: string, conversationId: string | null | undefined): Promise<boolean> {
  if (!conversationId) return false
  try { return (await loadChatMarks(businessId)).off.includes(conversationId) } catch (e) {
    console.error('[chat-marks] read failed; memory stays out of this turn:', (e as Error).message)
    return true
  }
}
