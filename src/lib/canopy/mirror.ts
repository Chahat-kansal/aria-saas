/**
 * CANOPY-MIRROR-1 — the shop's screen, seen from anywhere. The store computer sends what changed on its screen (not video), packed and sealed,
 * and only while somebody is watching. CANOPY-MIRROR-2: the owner may also use it. A tap names the very thing that was tapped and the words on it;
 * the shop presses it only if it still says that, once, and never types into a secret box (`mirror-act.ts`).
 */
export type HostState = 'live' | 'locked' | 'closed'
export type FromShop = { t: 'here'; id: string; name: string; state: HostState; was?: string; use?: boolean } | { t: 'ev'; id: string; n: number; events: unknown[] } | { t: 'gone'; id: string } | { t: 'pic'; id: string; node: number; d: string } | { t: 'did'; id: string; eye: string; seq: number; no?: Refusal }
export type Refusal = 'off' | 'changed' | 'secret'
/** What the owner did, to which thing (`node`), and the words that were on it. */
export type Act = { k: 'tap'; node: number; says: string } | { k: 'type'; node: number; text: string; enter?: boolean } | { k: 'scroll'; node: number; dy: number }
export type FromEye = { t: 'hi'; eye: string; watch: string | null; need?: boolean; using?: boolean } | { t: 'do'; eye: string; to: string; seq: number; act: Act }
export type Side = 'shop' | 'eye'
export interface Channel { topic: string; key: string; until: number }

/** One message on the free plan may be 256 KB; this leaves room for its wrapping. */
export const PIECE = 170_000
export const HELLO_MS = 10_000, FORGET_MS = 35_000, FLUSH_MS = 400

const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s) }
const un64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0))
const pump = async (u: Uint8Array, by: { readable: ReadableStream; writable: WritableStream }) => new Uint8Array(await new Response(new Blob([u as BlobPart]).stream().pipeThrough(by as ReadableWritablePair<Uint8Array, Uint8Array>)).arrayBuffer())
export const openKey = (hex: string) => crypto.subtle.importKey('raw', Uint8Array.from(hex.match(/../g)!.map(h => parseInt(h, 16))), 'AES-GCM', false, ['encrypt', 'decrypt'])

/** Packed, then sealed. The side is part of the seal, so one side's message can't be passed off as the other's. */
export async function seal(key: CryptoKey, side: Side, m: FromShop | FromEye): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12)), small = await pump(new TextEncoder().encode(JSON.stringify(m)), new CompressionStream('gzip'))
  const shut = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(side) }, key, small as BufferSource))
  const all = new Uint8Array(12 + shut.length); all.set(iv); all.set(shut, 12); return b64(all)
}
/** Null for anything that wasn't sealed with today's key by that side. */
export async function unseal<T extends FromShop | FromEye>(key: CryptoKey, side: Side, s: string): Promise<T | null> {
  try {
    const all = un64(s), small = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12), additionalData: new TextEncoder().encode(side) }, key, all.slice(12))
    return JSON.parse(new TextDecoder().decode(await pump(new Uint8Array(small), new DecompressionStream('gzip')))) as T
  } catch { return null }
}

export interface Piece { m: string; i: number; of: number; d: string }
export const cut = (s: string, m: string, size = PIECE): Piece[] => { const of = Math.max(1, Math.ceil(s.length / size)); return Array.from({ length: of }, (_, i) => ({ m, i, of, d: s.slice(i * size, (i + 1) * size) })) }
/** Puts the pieces back together. A message that never completes is dropped when newer ones arrive. */
export function joiner() {
  const got = new Map<string, string[]>()
  return (p: unknown): string | null => {
    const x = p as Piece
    if (typeof x?.m !== 'string' || typeof x.d !== 'string' || !(x.of >= 1 && x.of <= 400) || !(x.i >= 0 && x.i < x.of)) return null
    const l = got.get(x.m) ?? []; l[x.i] = x.d; got.set(x.m, l)
    if (got.size > 6) got.delete(got.keys().next().value as string)
    if (l.filter(d => d !== undefined).length < x.of) return null
    got.delete(x.m); return l.join('')
  }
}

const WHOLE = 2, META = 4 // rrweb: a full picture, and the size that goes with it
interface Ev { type?: number }
/** Which events may be played. After a missed message the screen would drift, so nothing plays until a whole one arrives. */
export function follower() {
  let next = -1, whole = false
  return (n: number, events: unknown[]): { play: unknown[]; fresh: boolean; need: boolean } => {
    if (next !== -1 && n !== next) whole = false
    next = n + 1
    const at = (events as Ev[]).map(e => e.type).lastIndexOf(WHOLE) // the screen sent whole again: start clean from it, or a window that just opened stays blank
    if (at < 0) return whole ? { play: events, fresh: false, need: false } : { play: [], fresh: false, need: true }
    whole = true
    return { play: events.slice((events as Ev[])[at - 1]?.type === META ? at - 1 : at), fresh: true, need: false }
  }
}

/** Each act is done once: a message that arrives twice, or is played back later, does nothing. */
export function once() { const last = new Map<string, number>(); return (eye: string, seq: number) => { if (!Number.isInteger(seq) || seq <= (last.get(eye) ?? 0)) return false; last.set(eye, seq); return true } }
/** The words on the button (or link, or row) somebody pressed: how both sides know they mean the same one. */
export const says = (el: Element) => ((el.closest('button,a,label,select,input,textarea,[role=button],[role=tab],[role=menuitem],[role=option]') ?? el).textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)

/** Typed secrets are dots on the owner's side too. Judged by what the box says it is. */
export const secret = (b: { type?: string; name?: string; id?: string; autocomplete?: string; label?: string }) =>
  b.type === 'password' || /^cc-|one-time-code|password/.test(b.autocomplete ?? '') || /\b(pin|passcode|password|card.?(number|no)|cvv|cvc|cvn|bsb|account.?(number|no)|tfn|tax.?file)\b/i.test([b.name, b.id, b.label].filter(Boolean).join(' ').replace(/[_-]/g, ' '))
