import { supabaseAdmin } from '@/lib/supabase-admin'
import { planJob } from '@/lib/aria/jobs/run-job'

/**
 * GAPS-1 (#43) — "YOU ASK THIS A LOT". The same question asked on three or more different days in the last five
 * weeks becomes one welcome suggestion: a standing job if it falls on the same weekday, else a small tool. Found in
 * code from the owner's own chats (never private ones). It is only an offer: tapping it asks Aria, who then asks.
 */
export interface AskedAt { text: string; at: string }
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\b(please|can you|could you|aria|hey|hi|today|yesterday|the|my|me|a|for)\b/g, ' ').replace(/\s+/g, ' ').trim()
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** Pure: the same question, however it was worded around the edges, with the days it was asked on. */
export function groupAsked(asked: Array<{ text: string; day: string }>): Array<{ text: string; days: Set<string> }> {
  const by = new Map<string, { text: string; days: Set<string> }>()
  for (const a of asked) {
    const k = norm(a.text)
    if (k.split(' ').length < 3 || k.length > 140 || /^\[/.test(a.text) || a.text.length < 12) continue
    const g = by.get(k) ?? { text: a.text.trim().replace(/[?.!]+$/, ''), days: new Set<string>() }
    g.days.add(a.day); by.set(k, g)
  }
  return [...by.values()]
}

/** Pure. Dates are the venue's own calendar days (YYYY-MM-DD). */
export function repeatedRoutine(asked: Array<{ text: string; day: string }>): string | null {
  const best = groupAsked(asked).filter(g => g.days.size >= 3).sort((a, b) => b.days.size - a.days.size)[0]
  if (!best) return null
  const dow = [...best.days].map(d => new Date(d + 'T00:00:00Z').getUTCDay())
  const same = dow.filter(d => d === dow[0]).length >= Math.max(3, dow.length * 0.75)
  const ask = best.text.charAt(0).toLowerCase() + best.text.slice(1)
  if (same) return 'Every ' + DAYS[dow[0]] + ' at 7am, ' + ask
  return planJob(best.text).maker === 'skills' ? null : 'Make me a little tool for this, I ask it a lot: ' + ask
}

export async function repeatedRoutineSuggestion(businessId: string, tz: string): Promise<string | null> {
  try { return repeatedRoutine(await readAsked(businessId, tz)) } catch (e) { console.error('[repeated-routine] read failed:', (e as Error).message); return null }
}

/** The owner's own questions of the last five weeks, never from a private chat. Throws when they cannot be read. */
export async function readAsked(businessId: string, tz: string): Promise<Array<{ text: string; day: string }>> {
  const since = new Date(Date.now() - 35 * 86_400_000).toISOString()
  const { data, error } = await supabaseAdmin.from('aria_conversations').select('messages').eq('business_id', businessId).eq('is_incognito', false).is('deleted_at', null).gte('last_message_at', since).order('last_message_at', { ascending: false }).limit(120)
  if (error) throw new Error(error.message)
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz })
  const asked: Array<{ text: string; day: string }> = []
  for (const c of (data ?? []) as Array<{ messages: unknown }>) for (const m of (Array.isArray(c.messages) ? c.messages : []) as Array<{ role?: string; content?: unknown; ts?: string }>) {
    if (m?.role === 'user' && typeof m.content === 'string' && m.ts && m.ts >= since) asked.push({ text: m.content, day: fmt.format(new Date(m.ts)) })
  }
  return asked
}
