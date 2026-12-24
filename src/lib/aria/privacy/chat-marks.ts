/**
 * FEAT-186 (A15, A18) — WHAT THE OWNER MARKED ON A CHAT: memory off, and their own tags.
 *
 * One agent_settings document per business ('chat_marks'), through the shared compare-and-swap writer, so no
 * column is needed on aria_conversations (ddl-pack 17 is not needed). `off` is a promise ("don't remember this
 * chat"), so an old entry is never dropped to make room: when the list is full, saving is refused and said.
 */
import { loadDoc, mutateDoc } from '@/lib/inbox/store'

export const MAX_OFF = 2000
export const MAX_TAGGED = 1000
export const MAX_TAGS = 5
export const MAX_TAG = 24
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface ChatMarks { off: string[]; tags: Record<string, string[]> }

/** "#Catering , catering, Christmas " → ['catering', 'christmas']. Pure. */
export function cleanTags(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : []
  const out: string[] = []
  for (const t of list) {
    const s = String(t ?? '').replace(/[#\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, MAX_TAG).trim()
    if (s && !out.includes(s)) out.push(s)
  }
  return out.slice(0, MAX_TAGS)
}

export function normaliseMarks(raw: unknown): ChatMarks {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { off?: unknown; tags?: unknown }
  const tags: Record<string, string[]> = {}
  if (r.tags && typeof r.tags === 'object') {
    for (const [id, t] of Object.entries(r.tags as Record<string, unknown>)) { const c = cleanTags(t); if (UUID.test(id) && c.length) tags[id] = c }
  }
  return { off: Array.isArray(r.off) ? [...new Set(r.off.filter((x): x is string => typeof x === 'string' && UUID.test(x)))] : [], tags }
}

/** Throws when it cannot be read: a caller about to remember something must then not. */
export async function loadChatMarks(businessId: string): Promise<ChatMarks> {
  return normaliseMarks((await loadDoc(businessId, 'chat_marks')).config)
}

export type MarkResult = { ok: true; tags: string[]; memory_off: boolean } | { ok: false; reason: string }

/** The caller has already checked the chat belongs to this business. */
export async function markChat(businessId: string, chatId: string, patch: { memoryOff?: boolean; tags?: unknown }): Promise<MarkResult> {
  const { result } = await mutateDoc<ChatMarks, MarkResult>(businessId, 'chat_marks', normaliseMarks, d => {
    let off = d.off
    const tags = { ...d.tags }
    if (patch.memoryOff === true && !off.includes(chatId)) {
      if (off.length >= MAX_OFF) return { doc: d, result: { ok: false, reason: 'Memory is already off for ' + MAX_OFF + ' chats, which is as many as I can keep. Use a private chat instead.' } }
      off = [...off, chatId]
    } else if (patch.memoryOff === false) off = off.filter(x => x !== chatId)
    if (patch.tags !== undefined) {
      const next = cleanTags(patch.tags)
      if (next.length && !tags[chatId] && Object.keys(tags).length >= MAX_TAGGED) return { doc: d, result: { ok: false, reason: MAX_TAGGED + ' chats already have tags. Take the tags off an old one first.' } }
      if (next.length) tags[chatId] = next; else delete tags[chatId]
    }
    return { doc: { off, tags }, result: { ok: true, tags: tags[chatId] ?? [], memory_off: off.includes(chatId) } }
  })
  return result ?? { ok: false, reason: 'That was not saved. Please try again.' }
}
