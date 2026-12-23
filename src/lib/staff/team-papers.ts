/**
 * TEAM-2 — policies everyone reads, first days for someone new, and whether recipes are open to staff. Pure and client-safe.
 *
 * TEAM-3's New starters already covers the paperwork itself (details, Fair Work statements, signing, bank, tax, super) for someone new. This is
 * the rest: a policy for people already on the team, a new version of it, who has read which version, and what the first days look like.
 * "I have read this" is a record that they read it. It is not a signature and does not say they agree: a contract is signed in New starters.
 */
export interface PolicyVersion { v: number; body: string; hash: string; at: string }
export interface Policy { id: string; title: string; versions: PolicyVersion[]; stopped_at: string | null }
export interface Read { v: number; hash: string; at: string }
export interface Start { buddy_id: string | null; on: string; done: Record<string, string> }
export interface Welcome { words: string; video: string | null; tasks: Array<{ id: string; title: string }> }
export interface PapersDoc { policies: Policy[]; /** policy id → staff id → every version they read. */ reads: Record<string, Record<string, Read[]>>; welcome: Welcome; starts: Record<string, Start>; recipes_on: boolean }

export const MOST_POLICIES = 20, POLICY_MAX = 12000, START_DAYS = 21
export const STARTER_TASKS = ['Find the first aid kit and the fire exits', 'Clock in and out once with your buddy watching', 'Put your tablet PIN in under More', 'Read the policies in your app']
const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '')
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

/** A link the new person opens themselves. Only a plain https address; null for anything else. */
export function videoLink(raw: string): string | null {
  try { const u = new URL(raw.trim()); return u.protocol === 'https:' && !u.username && u.hostname.includes('.') ? u.toString().slice(0, 500) : null } catch { return null }
}
export function normalisePapers(raw: unknown): PapersDoc {
  const r = obj(raw), w = obj(r.welcome)
  return {
    policies: (Array.isArray(r.policies) ? r.policies : []).filter((p): p is Policy => typeof obj(p).id === 'string' && Array.isArray(obj(p).versions) && (obj(p).versions as unknown[]).length > 0).map(p => ({ id: p.id, title: str(p.title, 80) || 'Policy', versions: p.versions, stopped_at: p.stopped_at ?? null })),
    reads: obj(r.reads) as PapersDoc['reads'], starts: obj(r.starts) as PapersDoc['starts'], recipes_on: r.recipes_on === true,
    welcome: { words: str(w.words, 1000), video: videoLink(str(w.video, 500)), tasks: (Array.isArray(w.tasks) ? w.tasks : []).filter(t => typeof obj(t).id === 'string' && str(obj(t).title, 120).trim()).slice(0, 15).map(t => ({ id: str(obj(t).id, 40), title: str(obj(t).title, 120).trim() })) },
  }
}
export const latest = (p: Policy): PolicyVersion => p.versions[p.versions.length - 1]
export const readOf = (d: PapersDoc, policyId: string, staffId: string): Read | null => { const all = d.reads[policyId]?.[staffId] ?? []; return all[all.length - 1] ?? null }
/** Read the version that is current, by its words and not only its number. */
export const hasRead = (d: PapersDoc, p: Policy, staffId: string) => readOf(d, p.id, staffId)?.hash === latest(p).hash

export interface PolicyView { id: string; title: string; body: string; hash: string; v: number; at: string; read_at: string | null; /** They read an earlier version, so this is the changed one. */ changed: boolean }
export const policiesFor = (d: PapersDoc, staffId: string): PolicyView[] => d.policies.filter(p => !p.stopped_at).map(p => {
  const now = latest(p), was = readOf(d, p.id, staffId), read = was?.hash === now.hash
  return { id: p.id, title: p.title, body: now.body, hash: now.hash, v: now.v, at: now.at, read_at: read ? was!.at : null, changed: !read && !!was }
})
/** Records a read. A sentence when it cannot be: the words on their screen have to be the words that are current. */
export function markPolicyRead(d: PapersDoc, policyId: string, staffId: string, hash: string, at: string): PapersDoc | string {
  const p = d.policies.find(x => x.id === policyId && !x.stopped_at)
  if (!p) return 'That policy is no longer in use.'
  if (latest(p).hash !== hash) return 'This policy changed while you had it open. Read the new version.'
  if (hasRead(d, p, staffId)) return d
  return { ...d, reads: { ...d.reads, [policyId]: { ...d.reads[policyId], [staffId]: [...(d.reads[policyId]?.[staffId] ?? []), { v: latest(p).v, hash, at }] } } }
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
