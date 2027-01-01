/** ARIA-PHONE-2 — where things sit. Pure: the packing, the moving, and which apps belong to this time of day. */
export type Look = 'grid' | 'list' | 'tiles'
export type Theme = 'auto' | 'light' | 'dark'
/** The two designs Chahat chose on 1 Jan 2027, and the one before them. */
export type Design = 'pearl' | 'aqua' | 'canopy'
export const DESIGNS: Design[] = ['pearl', 'aqua', 'canopy']
export interface Cell { key: string; w: number; h: number }
export interface Placed extends Cell { col: number; row: number }

/** Lay items out left to right on pages four wide, each in the first gap it fits. Order is kept as far as the shapes allow; nothing is ever dropped. */
export function pack(items: Cell[], rows: number, cols = 4): Placed[][] {
  const pages: { taken: boolean[][]; out: Placed[] }[] = []
  let from = 0
  for (const it of items) {
    const w = Math.min(cols, it.w), h = Math.min(rows, it.h)
    for (let p = from; ; p++) {
      if (!pages[p]) pages[p] = { taken: Array.from({ length: rows }, () => Array<boolean>(cols).fill(false)), out: [] }
      const t = pages[p].taken
      let at: [number, number] | null = null
      for (let r = 0; r + h <= rows && !at; r++) for (let c = 0; c + w <= cols && !at; c++) { let free = true; for (let y = r; y < r + h && free; y++) for (let x = c; x < c + w && free; x++) if (t[y][x]) free = false; if (free) at = [r, c] }
      if (!at) { if (t.every(r => r.every(Boolean)) && p === from) from++; continue }
      for (let y = at[0]; y < at[0] + h; y++) for (let x = at[1]; x < at[1] + w; x++) t[y][x] = true
      pages[p].out.push({ ...it, w, h, row: at[0], col: at[1] })
      break
    }
  }
  return pages.map(p => p.out)
}
/** Saved order first, then anything new in its usual place at the end. Keys that no longer exist fall away. */
export function inOrder(all: string[], saved: string[]): string[] {
  const have = new Set(all), s = saved.filter((k, i) => have.has(k) && saved.indexOf(k) === i), known = new Set(s)
  return [...s, ...all.filter(k => !known.has(k))]
}
/** Pick one up and put it where another one is. */
export function moveKey(order: string[], key: string, onto: string): string[] {
  const a = order.indexOf(key), b = order.indexOf(onto)
  if (a < 0 || b < 0 || a === b) return order
  const o = order.filter(k => k !== key)
  o.splice(b, 0, key)
  return o
}

/** Four parts of a working day. What is opened in each is counted on this phone only, and fades, so an old habit does not stay for ever. */
export const partOfDay = (hour: number) => (hour >= 4 && hour < 11 ? 0 : hour < 15 && hour >= 11 ? 1 : hour >= 15 && hour < 21 ? 2 : 3)
export const PART = ['this morning', 'at midday', 'in the afternoon', 'tonight'] as const
export type Habits = Record<string, number[]>
export function countOpen(h: Habits, key: string, part: number): Habits {
  const out: Habits = {}
  for (const [k, v] of Object.entries(h)) { const n = v.map((x, i) => (i === part ? x * 0.97 : x)); if (Math.max(...n) > 0.05) out[k] = n }
  const row = out[key] ? [...out[key]] : [0, 0, 0, 0]
  row[part] = Math.round((row[part] + 1) * 100) / 100
  return { ...out, [key]: row }
}
/** The apps most used at this time of day. Needs a real habit: one tap is not one. */
export function suggest(h: Habits, part: number, n = 4): string[] {
  return Object.entries(h).filter(([, v]) => (v[part] ?? 0) >= 1.9).sort((a, b) => b[1][part] - a[1][part]).slice(0, n).map(([k]) => k)
}

/** What can be arranged. Each design keeps its own, so changing to the other and back loses nothing. */
export interface Arranged { order: string[]; cards: string[]; wide: string[] }
export interface Saved extends Arranged { design: Design; kept: Partial<Record<Design, Arranged>>; look: Look; theme: Theme; small: string[]; tile: Record<string, [number, number]>; later: Record<string, number>; habits: Habits }
export const CARDS = ['w:hello', 'w:weather', 'w:ask', 'w:sales', 'w:waiting', 'w:shift', 'w:next', 'w:jobs'] as const
export const START: Record<Design, Arranged> = {
  pearl: { order: [], cards: ['w:weather', 'w:waiting', 'w:ask', 'w:sales', 'w:shift', 'w:next'], wide: ['w:ask', 'w:sales'] },
  aqua: { order: [], cards: ['w:hello', 'w:ask', 'w:waiting', 'w:sales', 'w:shift', 'w:next'], wide: ['w:hello', 'w:ask', 'w:waiting', 'w:sales'] },
  canopy: { order: [], cards: ['w:sales', 'w:waiting', 'w:shift', 'w:next'], wide: ['w:shift', 'w:next'] },
}
export const wearing = (s: Saved, d: Design): Saved => (d === s.design ? s : { ...s, kept: { ...s.kept, [s.design]: { order: s.order, cards: s.cards, wide: s.wide } }, design: d, ...START[d], ...s.kept[d] })
/** How tall a card is, in half rows. Two cards to a row are always square. */
export const cardHeight = (key: string, d: Design, wide: boolean) => (d === 'aqua' ? (key === 'w:ask' ? 1 : key === 'w:hello' || wide ? 3 : 4) : key === 'w:hello' ? 3 : d === 'pearl' && wide && key !== 'w:ask' ? 3 : 4)
export const FRESH: Saved = { design: 'pearl', kept: {}, look: 'grid', theme: 'auto', ...START.pearl, small: [], tile: {}, later: {}, habits: {} }
const strs = (v: unknown, d: string[]) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 400) : d)
/** What this phone remembers. It is editable by anyone holding the phone, so every field is checked and a bad one falls back alone. */
export function readSaved(raw: string | null): Saved {
  let v: Partial<Record<keyof Saved, unknown>> = {}
  try { const p = JSON.parse(raw ?? ''); if (p && typeof p === 'object' && !Array.isArray(p)) v = p } catch { /* first time, or a broken save */ }
  const obj = (x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.entries(x as Record<string, unknown>) : [])
  const nums = (x: unknown, n: number) => Array.isArray(x) && x.length === n && x.every(y => typeof y === 'number' && Number.isFinite(y))
  const arranged = (x: unknown, d: Design): Arranged => { const a = (x && typeof x === 'object' ? x : {}) as Partial<Arranged>; return { order: strs(a.order, []), cards: strs(a.cards, START[d].cards).filter(c => (CARDS as readonly string[]).includes(c)), wide: strs(a.wide, START[d].wide) } }
  const design = DESIGNS.find(d => d === v.design) ?? 'pearl', kept = (v.kept && typeof v.kept === 'object' ? v.kept : {}) as Record<string, unknown>
  return {
    design, kept: Object.fromEntries(DESIGNS.filter(d => d !== design && kept[d]).map(d => [d, arranged(kept[d], d)])), ...arranged(v, design),
    look: v.look === 'list' || v.look === 'tiles' ? v.look : 'grid', theme: v.theme === 'light' || v.theme === 'dark' ? v.theme : 'auto',
    small: strs(v.small, []),
    tile: Object.fromEntries(obj(v.tile).filter(([, x]) => nums(x, 2) && (x as number[]).every(y => y === 1 || y === 2))) as Saved['tile'],
    later: Object.fromEntries(obj(v.later).filter(([, x]) => typeof x === 'number')) as Saved['later'],
    habits: Object.fromEntries(obj(v.habits).filter(([, x]) => nums(x, 4))) as Habits,
  }
}
/** "Later" brings a decision back in three hours, and never in the middle of the night: what would return after 9 pm waits for 7 am. */
export function laterUntil(now: Date): number {
  const d = new Date(now.getTime() + 3 * 3_600_000), h = d.getHours()
  if (h >= 21) { d.setDate(d.getDate() + 1); d.setHours(7, 0, 0, 0) } else if (h < 7) d.setHours(7, 0, 0, 0)
  return d.getTime()
}
