import { supabaseAdmin } from '@/lib/supabase-admin'

/**
 * PARITY-FEAT-1 P2 — is this thread a private (incognito) chat?
 *
 * ⚠️ FAILS PRIVATE. If the row cannot be read, the turn is treated as private: the cost of that
 * mistake is one ordinary chat that writes no memory and logs no summary; the cost of the opposite
 * mistake is a private chat's words in memory. No thread id (a brand-new chat) is not incognito —
 * a private chat is always created first, by POST /api/aria/ask/private, with its id.
 */
export async function isIncognitoThread(businessId: string, conversationId: string | null | undefined): Promise<boolean> {
  if (!conversationId) return false
  try {
    const { data, error } = await supabaseAdmin
      .from('aria_conversations')
      .select('is_incognito')
      .eq('id', conversationId)
      .eq('business_id', businessId)
      .maybeSingle()
    if (error) {
      console.error('[incognito] thread read failed; treating the turn as private:', error.message)
      return true
    }
    return (data as { is_incognito?: boolean } | null)?.is_incognito === true
  } catch (e) {
    console.error('[incognito] thread read failed; treating the turn as private:', (e as Error).message)
    return true
  }
}
