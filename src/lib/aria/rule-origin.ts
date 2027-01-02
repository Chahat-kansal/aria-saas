import { supabaseAdmin } from '@/lib/supabase-admin'

/** S1-2 — where a house rule came from. Only what the record says: a rule with no chat on it is never given one. */
export interface RuleOrigin { kind: 'chat' | 'typed' | 'setup' | 'noticed' | /** S8a — not a rule: seen in the shop's records. */ 'records' | /** How something turned out. */ 'result'; /** ISO. */ at: string; conversation_id: string | null; title: string | null; /** Somebody else's chat: the owner's, when a manager is looking. Never named. */ other?: boolean }

export async function originsOf(businessId: string, memoryIds: readonly string[], viewerId?: string): Promise<Record<string, RuleOrigin>> {
  const ids = [...new Set(memoryIds)].slice(0, 300), out: Record<string, RuleOrigin> = {}
  if (!ids.length) return out
  const { data, error } = await supabaseAdmin.from('aria_business_memory').select('id, kind, source_type, source_conversation_id, created_at').eq('business_id', businessId).in('id', ids)
  if (error) throw new Error('where the rules came from was not read: ' + error.message)
  const chats = [...new Set((data ?? []).map(r => r.source_conversation_id as string | null).filter((x): x is string => !!x))]
  const title = new Map<string, string | null>(), others = new Set<string>()
  if (chats.length) {
    // A chat that was deleted is not linked to: the rule then says it came from a chat, and no more.
    const { data: c, error: cErr } = await supabaseAdmin.from('aria_conversations').select('id, title, user_id').eq('business_id', businessId).is('deleted_at', null).in('id', chats)
    if (cErr) throw new Error('the chats were not read: ' + cErr.message)
    for (const x of c ?? []) if (viewerId && x.user_id && x.user_id !== viewerId) others.add(x.id as string); else title.set(x.id as string, (x.title as string | null) ?? null)
  }
  for (const r of data ?? []) {
    const chat = r.source_conversation_id as string | null, type = r.source_type as string
    out[r.id as string] = { at: String(r.created_at), conversation_id: chat && title.has(chat) ? chat : null, title: chat ? title.get(chat) ?? null : null, kind: chat || type === 'conversation' ? 'chat' : type === 'onboarding' ? 'setup' : type === 'action_outcome' ? 'result' : type === 'signal' && r.kind !== 'house_rule' ? 'records' : type === 'signal' ? 'noticed' : 'typed', ...(chat && others.has(chat) ? { other: true } : {}) }
  }
  return out
}
