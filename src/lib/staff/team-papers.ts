/**
 * TEAM-2 — first days for someone new, and whether recipes are open to staff. Pure and client-safe.
 *
 * Rules and policies, and who has read them, are the handbook's (handbook.ts): one list, one record. Paperwork itself is New starters' (onboarding.ts).
 */
export interface Start { buddy_id: string | null; on: string; done: Record<string, string> }
export interface Welcome { words: string; video: string | null; tasks: Array<{ id: string; title: string }> }
export interface PapersDoc { welcome: Welcome; starts: Record<string, Start>; recipes_on: boolean }

export const START_DAYS = 21
export const STARTER_TASKS = ['Find the first aid kit and the fire exits', 'Clock in and out once with your buddy watching', 'Put your tablet PIN in under More', 'Read the handbook in your app']
const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '')
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

/** A link the new person opens themselves. Only a plain https address; null for anything else. */
export function videoLink(raw: string): string | null {
  try { const u = new URL(raw.trim()); return u.protocol === 'https:' && !u.username && u.hostname.includes('.') ? u.toString().slice(0, 500) : null } catch { return null }
}
export function normalisePapers(raw: unknown): PapersDoc {
  const r = obj(raw), w = obj(r.welcome)
  return {
    starts: obj(r.starts) as PapersDoc['starts'], recipes_on: r.recipes_on === true,
    welcome: { words: str(w.words, 1000), video: videoLink(str(w.video, 500)), tasks: (Array.isArray(w.tasks) ? w.tasks : []).filter(t => typeof obj(t).id === 'string' && str(obj(t).title, 120).trim()).slice(0, 15).map(t => ({ id: str(obj(t).id, 40), title: str(obj(t).title, 120).trim() })) },
  }
}
const addDays = (ymd: string, n: number) => new Date(Date.parse(ymd + 'T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10)
export const starting = (s: Start | undefined, today: string): s is Start => !!s && today >= addDays(s.on, -7) && today <= addDays(s.on, START_DAYS)
export interface WelcomeView { words: string; video: string | null; buddy: string | null; tasks: Array<{ id: string; title: string; done: boolean }> }
export function welcomeFor(d: PapersDoc, staffId: string, today: string, first: (id: string) => string | null): WelcomeView | null {
  const s = d.starts[staffId]
  if (!starting(s, today)) return null
  const tasks = d.welcome.tasks.map(t => ({ ...t, done: !!s.done[t.id] })), buddy = s.buddy_id ? first(s.buddy_id) : null
  return tasks.length || d.welcome.words || d.welcome.video || buddy ? { words: d.welcome.words, video: d.welcome.video, buddy, tasks } : null
}
export const lookingAfter = (d: PapersDoc, staffId: string, today: string, first: (id: string) => string | null): string[] =>
  Object.entries(d.starts).filter(([, s]) => s.buddy_id === staffId && starting(s, today)).map(([id]) => first(id)).filter((n): n is string => !!n)
