/**
 * ARIA-PHONE-9 — SHOW HER ONCE. He does a job himself on Aria's pages; she keeps what he pressed and filled in, by the words on it, and does it
 * again in front of him. Pure: recording is in teach-record.ts.
 *
 * Doing it again needs no model and costs nothing while every button is where he showed her. When one is not, she does not guess between two:
 * the rest goes to the ordinary way of working, with what he showed her as the instructions. Either way every press passes the same gate (pilot.ts).
 * A private box is never kept: only that there was one, and it is his again next time.
 */
import { isSecret, type Item, type Snapshot } from '@/lib/errands/guard'
import { ownPage, type PilotMove } from './pilot'
import type { Look, Think } from './pilot-run'

export interface Shown { at: string; do: 'click' | 'type' | 'select' | 'his'; tag: string; text: string; name: string; value: string; /** Which of several that read the same, and how many there were. */ nth: number; of: number }
export interface Lesson { id: string; name: string; steps: Shown[]; at: string }
export const MOST_STEPS = 40
const s = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '')
/** Figures on a button move from day to day ("Orders 3"). */
const same = (v: string) => v.toLowerCase().replace(/[\d.,$%]+/g, '').replace(/\s+/g, ' ').trim()
const field = (i: Pick<Item, 'tag' | 'type'>) => i.tag === 'select' || i.tag === 'textarea' || (i.tag === 'input' && !/^(submit|button|checkbox|radio|image|reset)$/.test(i.type))
const key = (i: Pick<Item, 'tag' | 'type' | 'text' | 'name'>) => (field(i) || !i.text ? 'n:' + same(i.name) : 't:' + same(i.text))

/** What he just pressed or filled in, as a step. Null: nothing worth keeping. */
export function shown(page: Snapshot, n: number, what: 'click' | 'type' | 'select', value = ''): Shown | null {
  const i = page.items.find(x => x.n === n); if (!i) return null
  let at: string; try { const u = new URL(page.url); at = u.pathname + u.search } catch { return null }
  if (!ownPage(at) || (what === 'click' && field(i))) return null
  const k = key(i); if (k.length < 3) return null
  const like = page.items.filter(x => x.tag === i.tag && key(x) === k), secret = what !== 'click' && (isSecret(i) || /(?:\d[ -]?){13,}/.test(value))
  return { at: at.slice(0, 300), do: secret ? 'his' : what, tag: i.tag, text: what === 'click' ? s(i.text, 100) : '', name: s(i.name, 100), value: secret || what === 'click' ? '' : value.slice(0, 500), nth: like.indexOf(i), of: like.length }
}
/** The same box filled in twice is one step; a second tap on it is not (a plus button). */
export function keep(l: Shown[], x: Shown): Shown[] {
  const p = l.at(-1)
  return (p && x.do !== 'click' && p.do === x.do && p.at === x.at && p.name === x.name && p.nth === x.nth ? [...l.slice(0, -1), x] : [...l, x]).slice(0, MOST_STEPS)
}
export function readShown(v: unknown): Shown[] {
  return (Array.isArray(v) ? v : []).slice(0, MOST_STEPS).flatMap(r => {
    const x = r as Partial<Shown> | null; if (!x || typeof x !== 'object' || !['click', 'type', 'select', 'his'].includes(String(x.do)) || typeof x.at !== 'string' || !ownPage(x.at)) return []
    const one: Shown = { at: x.at.slice(0, 300), do: x.do!, tag: s(x.tag, 20), text: s(x.text, 100), name: s(x.name, 100), value: typeof x.value === 'string' ? x.value.slice(0, 500) : '', nth: Number.isInteger(x.nth) ? Math.max(0, x.nth!) : 0, of: Number.isInteger(x.of) ? Math.max(1, x.of!) : 1 }
    if (!one.text && !one.name) return []
    // checked here again, whatever the phone sent: nothing private is ever stored
    return [one.do !== 'click' && (isSecret({ name: one.name, type: '', text: '' } as Item) || /(?:\d[ -]?){13,}/.test(one.value)) ? { ...one, do: 'his' as const, value: '' } : one]
  })
}
export const readName = (v: unknown) => s(v, 50).replace(/^(?:my |the |call it |its |it's |it’s )+/i, '').replace(/[.!?"“”]+$/g, '').trim()

/** The control he meant, or null when it is not there or cannot be told apart. */
export function findShown(items: Item[], x: Shown): Item | null {
  const k = key({ tag: x.tag, type: x.do === 'click' ? 'submit' : 'text', text: x.text, name: x.name }), l = items.filter(i => i.tag === x.tag && key(i) === k)
  return l.length === 1 ? l[0] : l.length === x.of && l[x.nth] ? l[x.nth] : null
}
/** A box's own name, without the example written inside it. */
const box = (n: string) => n.replace(/\s+(?:e\.?g\.?|for example|such as)[\s:,].*$/i, '').slice(0, 60) || n.slice(0, 60)
export const inWords = (x: Shown) => (x.do === 'click' ? 'press “' + (x.text || box(x.name)).slice(0, 60) + '”' : x.do === 'his' ? 'the owner fills in “' + box(x.name) + '”' : 'set “' + box(x.name) + '” to “' + x.value.slice(0, 80) + '”')
/** A line of the record (pilot-run.ts) as he reads it. */
export function didWords(line: string): string {
  const m = line.match(/^(click|type|select) “([^”]*)”?(?: = ([\s\S]*))?$/)
  const t = m ? (m[1] === 'click' ? 'Pressed “' + box(m[2]) + '”' : 'Set “' + box(m[2]) + '” to “' + (m[3] ?? '') + '”') : line === 'scroll' ? 'Looked further down' : line === 'back' ? 'Went back' : line === 'wait' ? 'Waited for the page' : line.replace(/^REFUSED: /, 'Did not do it: ').replace(/^NOT pressed/, 'Did not press it').replace(/^DID NOT WORK: /, 'Did not work: ')
  return t.charAt(0).toUpperCase() + t.slice(1)
}
export const pathOf = (href: string) => { try { return new URL(href, 'https://aria.invalid').pathname } catch { return '' } }
/** What he showed her, as instructions, for when it cannot simply be repeated or something is different this time. */
export const asGoal = (l: Pick<Lesson, 'name' | 'steps'>, change = '') => ('The owner once showed you how to do “' + l.name + '”. ' + (change ? 'THIS TIME: ' + change + '. Where that differs from the steps, it comes first. ' : '') + 'The steps: ' + l.steps.map((x, i) => (i + 1) + '. ' + (i === 0 || pathOf(l.steps[i - 1].at) !== pathOf(x.at) ? 'on ' + x.at + ' ' : '') + inWords(x)).join('; ')).slice(0, 1180)
/** Has anything been typed or chosen? Then "the same as last time?" is a fair question. */
export const hasDetails = (l: Pick<Lesson, 'steps'>) => l.steps.some(x => x.do === 'type' || x.do === 'select')
/** "do the Monday order", "run Monday order but for two" → the lesson and what is different. */
export function lessonIn(said: string, all: Lesson[]): { lesson: Lesson; change: string } | null {
  const p = (x: string) => x.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(), t = p(said).replace(/^(?:(?:hey|okay|ok) )?(?:aria )?(?:please |can you |could you )*/, '')
  for (const l of [...all].sort((a, b) => b.name.length - a.name.length)) {
    const n = p(l.name); if (!n) continue
    const m = t.match(new RegExp('^(?:(?:do|run|start|repeat|make) )?(?:my |the )?' + n + '(?: (?:again|now|please|for me))*(?: (?:but|with|and|except) (.+))?$'))
    if (m) return { lesson: l, change: m[1] ?? '' }
  }
  return null
}

/** Chooses the next move from the lesson. Falls back to `other` for good at the first thing that is not as he showed it. */
export function fromLesson(l: Pick<Lesson, 'name' | 'steps'>, other: Think): Think {
  let k = 0, went = -1, looked = 0, lost = false
  return async (v: Look) => {
    const last = v.did.at(-1) ?? ''
    if (!lost && /^(NOT pressed|REFUSED|DID NOT WORK)/.test(last)) lost = true
    if (lost) return other({ ...v, goal: asGoal(l), did: v.did })
    if (k >= l.steps.length) return { move: { do: 'done', say: 'That’s every step you showed me.', options: [] } as PilotMove, note: '' }
    const x = l.steps[k]
    if (pathOf(v.page.url) !== pathOf(x.at) && went !== k) { went = k; return { move: { do: 'go', page: x.at }, note: 'Going to the right page' } }
    const i = findShown(v.page.items, x)
    if (!i) { if (looked++ < 5) return { move: (looked === 1 ? { do: 'wait' } : looked === 2 ? { do: 'scroll', top: true } : { do: 'scroll' }) as PilotMove, note: 'Looking for ' + (x.text || x.name).slice(0, 40) }; lost = true; return other({ ...v, goal: asGoal(l) }) }
    looked = 0; k++
    if (x.do === 'his') return { move: { do: 'stop', why: 'needs_you', say: 'The next box is ' + (x.name || 'private').slice(0, 50) + '. That one’s yours. Tell me when it’s done.' } as PilotMove, note: '' }
    const note = (x.do === 'click' ? 'Pressing ' : 'Filling in ') + (x.text || x.name).slice(0, 40)
    return { move: (x.do === 'click' ? { do: 'click', n: i.n } : x.do === 'type' ? { do: 'type', n: i.n, text: x.value, enter: false } : { do: 'select', n: i.n, text: x.value }) as PilotMove, note }
  }
}
