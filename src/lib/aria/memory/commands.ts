import { supabaseAdmin } from '@/lib/supabase-admin'
import { classifySensitivity, memoryWriteGate } from '@/lib/aria/memory/write-gate'
import { embeddingColumns } from '@/lib/aria/memory/semantic'
import { turnGoal } from '@/lib/aria/privacy/turn-scope'
import { keywords } from '@/lib/aria/goals/goal-files'

/**
 * GAPS-1 (H4) — "REMEMBER THAT…" AND "FORGET THAT…", DONE IN CODE. No model decides whether it happened:
 * the reply is written from what the database did. Forgetting is the memory page's own soft delete, and it
 * acts only when exactly one memory matches; anything wider is shown, not guessed.
 */
export type MemoryCommand = { op: 'remember'; text: string } | { op: 'forget'; text: string } | { op: 'forget_all' } | { op: 'list' }
export const MEMORY_PAGE = '[What Aria remembers](/dashboard/aria/memory)'

export function parseMemoryCommand(message: string): MemoryCommand | null {
  const m = message.trim().replace(/\s+/g, ' ')
  if (!m || m.length > 600) return null
  const s = m.replace(/^(hey |hi |ok |okay )?(aria[,:]? )?(please |can you |could you |pls )*/i, '')
  if (/^what do you (remember|know) about (me|us|my (business|shop|cafe|café|store)|this (business|shop))\??$/i.test(s)) return { op: 'list' }
  if (/^forget (everything|all( of)? (it|that|this)|all (my |your )?memor(y|ies)|what you (know|remember))\b/i.test(s)) return { op: 'forget_all' }
  const f = /^(?:forget|stop remembering|don'?t remember)(?: that| about|:)? (.{3,})$/i.exec(s)
  // "forget it / that / the last one" is conversation, not an instruction about one stored memory.
  if (f && !/^(it|that|this|the last (one|message)|about it)[.!]?$/i.test(f[1])) return { op: 'forget', text: f[1].replace(/[.!]+$/, '') }
  const r = /^(?:remember|keep in mind|note|don'?t forget)(?: that|:|,)? (.{5,})$/i.exec(s)
  if (!r || /\?\s*$/.test(s)) return null
  // "remember to order milk" / "remind me" is a job for later, and "remember when…" is a question about the past.
  if (/^(to|when|the time|how|what|why|who|me to)\b/i.test(r[1])) return null
  if (/^note/i.test(s) && !/^note(?: that|:)/i.test(s)) return null
  return { op: 'remember', text: r[1] }
}

const TOPICS: Array<[RegExp, string]> = [
  [/\b(price|charge|cost|discount|margin)/i, 'pricing'], [/\b(staff|roster|shift|wage)/i, 'staff'], [/\b(supplier|deliver)/i, 'suppliers'],
  [/\b(stock|inventory|order)/i, 'inventory'], [/\b(open|close|hours|trading)/i, 'hours'], [/\b(customer|regular|loyalty)/i, 'customers'],
]
const kindOf = (t: string) => (/\b(prefer|like|don'?t want|never|always|hate)\b/i.test(t) ? 'preference' : /\b(decided|agreed)\b/i.test(t) ? 'decision' : 'fact')

export async function runMemoryCommand(cmd: MemoryCommand, bid: string, conversationId: string | null): Promise<string> {
  if (cmd.op === 'forget_all') return 'I keep that behind a button, so it can’t happen by accident. Open ' + MEMORY_PAGE + ' and choose “Forget everything”. Nothing has changed yet.'

  if (cmd.op === 'remember') {
    const gate = await memoryWriteGate(bid, conversationId)
    if (!gate.allowed) {
      return gate.reason === 'private_turn' || gate.reason === 'incognito_thread' ? 'This is a private chat, so I haven’t kept that. Ask me in an ordinary chat and I will.'
        : gate.reason === 'memory_off_chat' ? 'Memory is off for this chat, so I haven’t kept that. Turn it back on from the ＋ menu, or tell me in another chat.'
        : gate.reason === 'memory_paused' ? 'Memory is switched off, so I haven’t kept that. You can turn it back on in ' + MEMORY_PAGE + '.'
        : 'I couldn’t save that just now. Please try again.'
    }
    const text = cmd.text.trim().replace(/^./, c => c.toUpperCase()).slice(0, 500)
    const goal = turnGoal()
    const { data, error } = await supabaseAdmin.from('aria_business_memory').insert({
      business_id: bid, kind: kindOf(text), topic: TOPICS.find(([re]) => re.test(text))?.[1] ?? null, content: text,
      source_type: 'owner_stated', confidence: 1, importance: 8, is_active: true, sensitivity: classifySensitivity(text),
      ...(conversationId ? { source_conversation_id: conversationId } : {}), ...(goal ? { goal_id: goal.id } : {}),
      ...(await embeddingColumns(text, bid)),
    }).select('id').maybeSingle()
    if (error || !data) { console.error('[memory-command] not saved:', error?.message ?? 'no row'); return 'I couldn’t save that just now, so I won’t remember it. Please try again.' }
    const quiet = classifySensitivity(text) === 'sensitive' && !gate.settings?.sensitiveOptIn
    return 'I’ll remember: “' + text + '”' + (goal ? ' (in this goal only)' : '') + '.'
      + (quiet ? ' It looks personal, and sensitive topics are switched off, so I won’t use it until you turn them on.' : '') + ' You can edit or remove it in ' + MEMORY_PAGE + '.'
  }

  const { data, error } = await supabaseAdmin.from('aria_business_memory').select('id, content, kind')
    .eq('business_id', bid).eq('is_active', true).is('deleted_at', null).neq('kind', 'house_rule').order('importance', { ascending: false }).limit(500)
  if (error) { console.error('[memory-command] read failed:', error.message); return 'I couldn’t read what I remember just now. Nothing has changed.' }
  const rows = (data ?? []) as Array<{ id: string; content: string }>
  if (cmd.op === 'list') {
    if (rows.length === 0) return 'I haven’t kept anything about your business yet. Say “remember that …” and I will.'
    return 'I remember ' + rows.length + ' thing' + (rows.length === 1 ? '' : 's') + (rows.length > 8 ? '. The main ones:' : ':') + '\n\n' + rows.slice(0, 8).map(r => '- ' + r.content).join('\n') + '\n\nEdit or remove any of them in ' + MEMORY_PAGE + '.'
  }
  const hit = matchMemories(rows, cmd.text)
  if (hit.length === 0) return 'I don’t have a memory that matches “' + cmd.text + '”, so there was nothing to forget. Everything I keep is in ' + MEMORY_PAGE + '.'
  if (hit.length > 1) return 'More than one memory matches, so I haven’t removed any:\n\n' + hit.slice(0, 5).map(r => '- ' + r.content).join('\n') + '\n\nTell me which, or remove them in ' + MEMORY_PAGE + '.'
  const { data: gone, error: delErr } = await supabaseAdmin.from('aria_business_memory')
    .update({ deleted_at: new Date().toISOString(), deleted_reason: 'owner_asked_in_chat', is_active: false })
    .eq('id', hit[0].id).eq('business_id', bid).is('deleted_at', null).select('id')
  if (delErr || !gone?.length) { console.error('[memory-command] forget failed:', delErr?.message ?? 'no row'); return 'I couldn’t forget that just now. Nothing has changed.' }
  return 'Forgotten: “' + hit[0].content + '”.'
}

/** Every word of the request must be in the memory: "forget the milk supplier" never removes one that only says milk. */
export function matchMemories<T extends { content: string }>(rows: T[], text: string): T[] {
  const words = keywords(text)
  if (words.length === 0) return []
  return rows.filter(r => { const c = r.content.toLowerCase(); return words.every(w => c.includes(w) || (w.length > 4 && c.includes(w.replace(/(es|s|ing|ed)$/, '')))) })
}
