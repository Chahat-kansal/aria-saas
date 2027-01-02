/**
 * S5-2 — WHAT RUNS IS WHAT WAS SHOWN.
 *
 * A yes is given to words and figures on a screen. This makes a short print of them; the press carries the print; the server makes the same print
 * from what it is about to run. If the two differ, nothing runs and the owner is asked again with old and new beside each other.
 *
 * Pure, and the same on the phone and the server: the keys are sorted, because the database does not keep their order. It guards against a change
 * nobody saw, not against an attacker: who may approve is decided elsewhere and is untouched. A press from an older page carries no print and is
 * answered as it always was.
 */
type Row = Record<string, unknown>

/** The same value, whatever order its keys came in. Empty and missing are the same thing. */
export function canonical(v: unknown): string {
  if (v === null || v === undefined) return 'null'
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']'
  if (typeof v === 'object') return '{' + Object.keys(v as Row).sort().filter(k => (v as Row)[k] !== undefined && (v as Row)[k] !== null).map(k => JSON.stringify(k) + ':' + canonical((v as Row)[k])).join(',') + '}'
  return JSON.stringify(v) ?? 'null'
}

function half(s: string, seed: number): string {
  let a = 0xdeadbeef ^ seed, b = 0x41c6ce57 ^ seed
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677) }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (b >>> 0).toString(16).padStart(8, '0') + (a >>> 0).toString(16).padStart(8, '0')
}
export const printOf = (v: unknown): string => { const s = canonical(v); return half(s, 0) + half(s, 1) }

/** An action on an Ask card. `confirm_mass` is the owner's own second yes, not a change to what was shown. */
export function actionPrint(p: { type?: unknown; title?: unknown; payload?: unknown }): string {
  const { confirm_mass: _own, ...payload } = (p.payload && typeof p.payload === 'object' ? p.payload : {}) as Row
  return printOf([p.type, p.title, payload])
}

/** A decision waiting on the owner. What is shown, and what would be carried out. */
export const decisionPrint = (r: Row): string => printOf([r.title, r.description, r.amount_cents, r.kind ?? r.action_type, r.action_data])

/** One step of a plan: from the card (`payload`, `capability_id`) or from its row (`action_data`, `action_type`). */
export function stepPrint(s: { title?: unknown; payload?: unknown; capability_id?: unknown; action_data?: unknown; action_type?: unknown }): string {
  const { capability: _c, gate: _g, ...payload } = ((s.payload ?? s.action_data ?? {}) as Row)
  return printOf([s.title, s.capability_id ?? s.action_type, payload])
}
export const planPrint = (steps: Array<Parameters<typeof stepPrint>[0] & { index?: number; step_index?: number }>): string =>
  printOf([...steps].map(s => [s.index ?? s.step_index, stepPrint(s)]).sort((a, b) => Number(a[0]) - Number(b[0])))

/** The print a press carries. Anything else in its place is no print at all. */
export const readPrint = (v: unknown): string | null => (typeof v === 'string' && /^[0-9a-f]{32}$/.test(v) ? v : null)

const TAG = ' #'
/** Approve on an Ask card is an ordinary turn ("confirm"), sent by four different screens. The print rides behind the word. */
export const confirmWith = (print: string): string => 'confirm' + TAG + print
export function splitConfirm(message: string): { message: string; shown: string | null } {
  const shown = message.startsWith('confirm' + TAG) ? readPrint(message.slice(('confirm' + TAG).length).trim()) : null
  return shown ? { message: 'confirm', shown } : { message, shown: null }
}

export interface Change { what: string; was: string; now: string }
const NOT_WORDS = /(^|_)(id|ids|fingerprint|digest|confirm_mass|gate|capability)$/
const say = (v: unknown): string => (v === null || v === undefined || v === '' ? 'not set' : typeof v === 'boolean' ? (v ? 'yes' : 'no') : typeof v === 'object' ? canonical(v) : String(v))
function leaves(v: unknown, at: string[], out: Map<string, unknown>) {
  if (v && typeof v === 'object' && Object.keys(v).length) for (const [k, x] of Object.entries(v)) leaves(x, [...at, Array.isArray(v) ? String(Number(k) + 1) : k], out)
  else if (!NOT_WORDS.test(at[at.length - 1] ?? '')) out.set(at.join(' '), v)
}
/** Old and new, line by line. Only what differs. Codes and ids are left out: they are not something anyone can read. */
export function changesBetween(was: unknown, now: unknown): Change[] {
  const a = new Map<string, unknown>(), b = new Map<string, unknown>(); leaves(was, [], a); leaves(now, [], b)
  return [...new Set([...a.keys(), ...b.keys()])].filter(k => canonical(a.get(k)) !== canonical(b.get(k)))
    .map(k => ({ what: k.replace(/_cents\b/, ' in cents').replace(/_/g, ' '), was: say(a.get(k)), now: say(b.get(k)) }))
}

export const CHANGED_SINCE = 'This changed after you opened it, so nothing was done. Check what it says now.'
