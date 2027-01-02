/**
 * M35 — what Aria remembers loses weight with time unless it is used or the owner says it is still true, and related memories are linked.
 *
 * Nothing is stored for this and nothing is ever removed by it: the weight and the links are worked out from the rows when they are read.
 * "Still true" stamps owner_edited_at, which already meant "the owner looked at this". A use is a question the memory was about
 * (reference_count + last_referenced_at), not merely being sent along with one. No model call anywhere here. Pure.
 */
export interface FadingMemory {
  id?: string; kind: string; content: string; topic?: string | null; importance: number; created_at: string
  source_type?: string | null; owner_edited_at?: string | null; last_referenced_at?: string | null; reference_count?: number | null
}

/** Days until a memory counts for half. Rules the owner set, and patterns the nightly job keeps checking against the sales, do not fade. */
const HALF: Record<string, number | null> = { house_rule: null, pattern: null, preference: 540, fact: 365, decision: 270, tried: 270, goal: 120, concern: 90 }
const DAY = 86_400_000
const time = (s: string | null | undefined) => (s ? Date.parse(s) || 0 : 0)
const ownersWords = (m: FadingMemory) => m.source_type === 'manual' || m.source_type === 'owner_stated'

/** When it was last known to hold: written, used for a question it was about, or said to be true by the owner. */
export function lastHeld(m: FadingMemory): number {
  return Math.max(time(m.created_at), time(m.owner_edited_at), (m.reference_count ?? 0) > 0 ? time(m.last_referenced_at) : 0)
}
/** 1 = fresh, 0.5 = one half-life old, never under 0.2: an old memory is quiet, not gone. */
export function freshness(m: FadingMemory, now: number): number {
  const half = HALF[m.kind] === undefined ? 365 : HALF[m.kind]
  if (half === null || half === undefined) return 1
  const slower = (ownersWords(m) ? 2 : 1) * (1 + Math.min(m.reference_count ?? 0, 10) / 10)
  return Math.max(0.2, 0.5 ** (Math.max(0, now - lastHeld(m)) / DAY / (half * slower)))
}
export const weightOf = (m: FadingMemory, now: number): number => m.importance * freshness(m, now)

/** Use does not answer "is it still true?", so the question goes by when the owner last had a say. */
export function needsCheck(m: FadingMemory, now: number): boolean {
  const half = HALF[m.kind] === undefined ? 365 : HALF[m.kind]
  return half !== null && half !== undefined && now - Math.max(time(m.created_at), time(m.owner_edited_at)) > half * (ownersWords(m) ? 2 : 1) * DAY
}
/** The few worth asking about now, most important first. A long list would not be answered. */
export const toCheck = <T extends FadingMemory>(all: readonly T[], now: number, max = 3): T[] =>
  all.filter(m => needsCheck(m, now)).sort((a, b) => b.importance - a.importance || lastHeld(a) - lastHeld(b)).slice(0, max)

const COMMON = new Set('about after also always been before being could does doing down each ever every from give going have here into just like make many more most much need never often only other over really same should some such take than that their them then there these they thing this those usually very want wants what when where which while will with would your owner business shop store aria'.split(' '))
const stem = (w: string) => w.replace(/(ies)$/, 'y').replace(/(ing|ed|es|s)$/, '')
export const wordsOf = (s: string): Set<string> => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 3 && !COMMON.has(w)).map(stem))

/** Memories about the same thing: they share at least two words that matter, or one that is rare among everything remembered. */
export function related<T extends FadingMemory & { id: string }>(all: readonly T[], max = 3): Record<string, string[]> {
  const words = all.map(m => wordsOf(m.content)), seen = new Map<string, number>()
  for (const ws of words) for (const w of ws) seen.set(w, (seen.get(w) ?? 0) + 1)
  const out: Record<string, string[]> = {}
  all.forEach((a, i) => {
    const near: Array<[string, number]> = []
    all.forEach((b, j) => {
      if (i === j) return
      const both = [...words[i]].filter(w => words[j].has(w))
      let score = a.topic && a.topic === b.topic ? 0.5 : 0
      for (const w of both) score += seen.get(w)! <= Math.max(2, all.length * 0.05) ? 2 : seen.get(w)! > all.length * 0.3 ? 0 : 1
      if (both.length && score >= 2) near.push([b.id, score])
    })
    if (near.length) out[a.id] = near.sort((x, y) => y[1] - x[1]).slice(0, max).map(x => x[0])
  })
  return out
}

/** Is this memory about this question? Shared words, or its topic's words (given by the caller). */
export function isAbout(m: FadingMemory, question: string, topicWords: readonly string[] = []): boolean {
  const q = wordsOf(question), low = question.toLowerCase()
  return topicWords.some(k => low.includes(k)) || [...wordsOf(m.content)].some(w => q.has(w))
}

/** "(not checked since March 2026)" after an old one, so an answer does not lean on it as if it were said today. */
export function ageNote(m: FadingMemory, now: number): string {
  if (!needsCheck(m, now)) return ''
  const at = Math.max(time(m.created_at), time(m.owner_edited_at))
  return ' (not checked since ' + new Date(at).toLocaleDateString('en-AU', { month: 'long', year: 'numeric', timeZone: 'Australia/Melbourne' }) + ')'
}

/** Two rows that say one thing. Numbers must match: "margin 20%" and "margin 30%" are two facts. */
export function sameMemory(a: FadingMemory, b: FadingMemory): boolean {
  if (a.kind !== b.kind) return false
  const nums = (s: string) => (s.match(/\d+(?:[.:,]\d+)*/g) ?? []).sort().join(' ')
  if (nums(a.content) !== nums(b.content)) return false
  const list = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9']+/).filter(Boolean))
  const x = list(a.content), y = list(b.content)
  // "not", a weekday or a name is one word and changes everything, so every word that differs must be a small one.
  const SMALL = new Set('a an the is are was were be to of in on at for and our my their we i they it its that this'.split(' '))
  return [...x].every(w => y.has(w) || SMALL.has(w)) && [...y].every(w => x.has(w) || SMALL.has(w))
}

/**
 * The memories for one question: by weight and by what it is about, then the one most closely linked to each of the best three in place of the
 * weakest. `boost` adds points per id (matched by meaning). `about` are the ones that count as used.
 */
export function pickFor<T extends FadingMemory & { id: string }>(rows: readonly T[], question: string, limit: number, now: number, boost: (m: T) => number = () => 0, topicWords: (m: T) => readonly string[] = () => []): { picked: T[]; about: T[] } {
  const scored = rows.map(m => ({ m, hit: isAbout(m, question, topicWords(m)), add: boost(m) }))
    .map(x => ({ ...x, score: weightOf(x.m, now) + x.add + (x.hit ? 3 : 0) + (x.m.importance >= 9 ? 5 : 0) })).sort((a, b) => b.score - a.score)
  const top = scored.slice(0, limit), about = top.filter(x => x.hit || x.add > 0).map(x => x.m)
  const links = related(rows.slice(0, 200)), have = new Set(top.map(x => x.m.id)), byId = new Map(rows.map(m => [m.id, m]))
  const bring: T[] = []
  for (const m of about.slice(0, 3)) { const id = links[m.id]?.find(x => !have.has(x)); if (id) { have.add(id); bring.push(byId.get(id)!) } }
  const room = Math.max(0, limit - Math.max(about.length, limit - bring.length))
  return { picked: [...top.slice(0, limit - Math.min(room, bring.length)).map(x => x.m), ...bring.slice(0, room)], about }
}
