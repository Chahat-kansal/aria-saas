/**
 * TEAM-7 — how the roster looks. "Board" is light paper (the default): a day someone can work is a green cell, a day they can't is grey hatch,
 * leave is amber, and a shift is a solid block on top, so the four are told apart at a glance and never by colour alone (each also has a word).
 * "Dark" keeps the app's own colours with the same steps between them. Every pair of colours that meet is in PAIRS, and a test holds each to its
 * contrast. Pure and client-safe.
 */
export type Look = 'board' | 'dark'
export interface Colours {
  paper: string; up: string; line: string; text: string; muted: string
  free: string; offA: string; offB: string; leave: string; leaveInk: string
  /** A problem: the mark, and words about it. */ warn: string; warnInk: string
  /** Hours over and under what was agreed. */ over: string; under: string
  /** A shift, with white words. */ shift: string; /** The line round a shift. On dark paper the shift itself is too close to free time, so its edge is what sets it apart. */ edge: string; /** The ring round the shift that is open on the panel. */ ring: string
  /** Today, and what is picked. */ accent: string; /** An open shift: outline and words on paper. */ open: string
  /** One stripe per area, by its place in the list. Each is told apart from the shift colour it sits on. */ stripes: readonly string[]
}
export const LOOKS: Record<Look, Colours> = {
  board: { paper: '#FBFAF6', up: '#F1EFE7', line: '#E4E1D8', text: '#1C2620', muted: '#5D6B63', free: '#DDF0E3', offA: '#DAD7CD', offB: '#ECEAE3', leave: '#FAE3B8', leaveInk: '#6B4200', warn: '#BA7517', warnInk: '#7A4A0A', over: '#9C2B1E', under: '#7A4A0A', shift: '#2D5240', edge: '#2D5240', ring: '#1C2620', accent: '#2D5240', open: '#7A4A0A', stripes: ['#F2C14E', '#7FD1E8', '#F49AC1', '#B8E986', '#FFA36C', '#C9B6FF'] },
  dark: { paper: '#17231C', up: '#22312A', line: '#33443B', text: '#E8EDE7', muted: '#A8B5A8', free: '#2A4234', offA: '#1C2420', offB: '#0C110E', leave: '#5E3F12', leaveInk: '#FBE3B5', warn: '#E39A3B', warnInk: '#F2C078', over: '#FFA79C', under: '#F2C078', shift: '#3B6B54', edge: '#B7DCC7', ring: '#FFFFFF', accent: '#9AD0B2', open: '#F2C078', stripes: ['#F2C14E', '#7FD1E8', '#F7A8CB', '#B8E986', '#FFA36C', '#C9B6FF'] },
}
export const hatchOf = (c: Colours) => `repeating-linear-gradient(45deg, ${c.offA} 0 3px, ${c.offB} 3px 8px)`

/** Words on what, for the test: 4.5 to 1 for words, 3 to 1 for a line, mark or stripe that has to be seen. */
export const PAIRS: Array<{ what: string; words: (c: Colours) => string; on: (c: Colours) => string; least: number }> = [
  ...(['paper', 'up', 'free', 'offA', 'offB'] as const).map(b => ({ what: `words on ${b}`, words: (c: Colours) => c.text, on: (c: Colours) => c[b], least: 4.5 })),
  ...(['paper', 'up', 'free'] as const).map(b => ({ what: `quiet words on ${b}`, words: (c: Colours) => c.muted, on: (c: Colours) => c[b], least: 4.5 })),
  { what: 'leave words on leave', words: c => c.leaveInk, on: c => c.leave, least: 4.5 },
  { what: 'white on a shift', words: () => '#FFFFFF', on: c => c.shift, least: 4.5 },
  ...(['paper', 'up'] as const).flatMap(b => (['over', 'under', 'warnInk', 'open', 'accent'] as const).map(w => ({ what: `${w} on ${b}`, words: (c: Colours) => c[w], on: (c: Colours) => c[b], least: 4.5 }))),
  { what: 'open shift words on free time', words: c => c.open, on: c => c.free, least: 4.5 },
  { what: 'the problem mark on a shift', words: c => c.stripes[0], on: c => c.shift, least: 3 },
  ...[0, 1, 2, 3, 4, 5].map(i => ({ what: `area stripe ${i + 1} on a shift`, words: (c: Colours) => c.stripes[i], on: (c: Colours) => c.shift, least: 3 })),
  { what: 'the picked ring on paper', words: c => c.ring, on: c => c.paper, least: 3 },
  { what: 'the edge of a shift against free time', words: c => c.edge, on: c => c.free, least: 3 },
]
export function contrast(a: string, b: string): number {
  const l = (h: string) => { const v = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(x => (x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4)); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2] }, x = l(a), y = l(b)
  return (Math.max(x, y) + .05) / (Math.min(x, y) + .05)
}
/** The same area keeps the same stripe all week: by its place in the shop's list of areas. null = no area, so no stripe. */
export const stripeOf = (areaId: string | null | undefined, list: string[], c: Colours): string | null => { const i = areaId ? list.indexOf(areaId) : -1; return i < 0 ? null : c.stripes[i % c.stripes.length] }
export const readLook = (raw: unknown): Look => (raw === 'dark' ? 'dark' : 'board')
