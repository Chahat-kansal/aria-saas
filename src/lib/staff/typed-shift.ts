/**
 * TEAM-7 — a shift typed into a cell: "8-4", "8a-4p", "7:30-3", "0800-1600", "8-4 30m", or the name of a saved shift. It is read strictly:
 * anything left over, or anything that could be two different shifts, is asked about, never guessed. Pure and client-safe.
 */
import { clock } from './dayline'

export interface SavedShift { name: string; start: string; end: string; break_minutes: number }
export type Typed = { ok: true; from: number; to: number; /** null = not said, so the shop's usual break. */ brk: number | null } | { ok: false; why: string }
interface End { h: number; m: number; /** 'fixed' = a 24-hour time, no two ways about it. */ half: 'a' | 'p' | 'fixed' | null }

const LONGEST = 12 * 60, SHORTEST = 60
function readEnd(t: string): End | null {
  const s = t.trim().toLowerCase().replace(/\s+/g, '').replace(/\./g, m => (/\d\.\d\d/.test(t) ? ':' : '')).replace(/([ap])m$/, '$1')
  if (s === 'noon' || s === 'midday') return { h: 12, m: 0, half: 'fixed' }
  if (s === 'midnight') return { h: 0, m: 0, half: 'fixed' }
  const x = /^(\d{1,2})(?::(\d\d))?([ap])?$/.exec(s) ?? /^(\d{1,2})(\d\d)([ap])?$/.exec(s); if (!x) return null
  const h = Number(x[1]), m = Number(x[2] ?? 0), half = (x[3] ?? null) as 'a' | 'p' | null
  if (m > 59 || h > 24 || (h === 24 && m > 0)) return null
  if (half) return h >= 1 && h <= 12 ? { h: (h % 12) + (half === 'p' ? 12 : 0), m, half } : null
  if (h > 12 || h === 0 || /^0\d/.test(s)) return { h: h % 24, m, half: 'fixed' }
  return { h, m, half: null }
}
/** The times of day an end could mean, in minutes. */
const could = (e: End): number[] => (e.half ? [e.h * 60 + e.m] : [(e.h % 12) * 60 + e.m, ((e.h % 12) + 12) * 60 + e.m])
const say = (a: number, z: number) => `${clock(a)} to ${clock(z)}`

/** `shop` = the hours the shop is open that day, in minutes. Missing = not known, so an ordinary day is taken, 5 am to midnight. */
export function readTyped(text: string, o: { saved?: SavedShift[]; shop?: { from: number; to: number } | null } = {}): Typed {
  const raw = text.trim().replace(/\s+/g, ' '); if (!raw) return { ok: false, why: 'Type a shift, like 8-4 or 7:30-3.' }
  const named = (o.saved ?? []).filter(s => s.name.trim().toLowerCase() === raw.toLowerCase())
  if (named.length > 1) return { ok: false, why: `You have ${named.length} saved shifts called "${raw}". Type the times instead.` }
  if (named.length) { const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)), a = m(named[0].start), z = m(named[0].end); return { ok: true, from: a, to: z <= a ? z + 1440 : z, brk: named[0].break_minutes } }
  let rest = raw, brk: number | null = null
  const b = /(?:[,/+ ]\s*)(?:(\d{1,3})\s*(?:m|min|mins|minutes?)(?:\s+break)?|(no break))$/i.exec(rest)
  if (b) { brk = b[2] ? 0 : Number(b[1]); rest = rest.slice(0, b.index).trim(); if (brk > 180) return { ok: false, why: `A break of ${brk} minutes is longer than a break can be here. The most is 180.` } }
  const parts = rest.split(/\s*(?:-|–|—|\bto\b|\btill\b|\buntil\b)\s*/i)
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, why: /\d/.test(raw) ? `"${raw}" needs a start and a finish, like 8-4.` : `"${raw}" is not one of your saved shifts, and not a time like 8-4.` }
  const [p, q] = parts.map(readEnd), odd = !p ? parts[0] : !q ? parts[1] : null
  if (!p || !q) return { ok: false, why: `"${odd}" is not a time. Type it like 8, 8a or 7:30.` }
  const all = could(p).flatMap(a => could(q).map(z => ({ a, z: z <= a ? z + 1440 : z }))), fixed = !!p.half && !!q.half
  if (fixed) { const { a, z } = all[0]; if (z - a < SHORTEST) return { ok: false, why: `${say(a, z)} is less than an hour.` }; if (z - a > 16 * 60) return { ok: false, why: `${say(a, z)} is ${+((z - a) / 60).toFixed(2)} hours. Check the times.` }; return { ok: true, from: a, to: z, brk } }
  const fits = all.filter(x => x.z - x.a >= SHORTEST && x.z - x.a <= LONGEST); if (!fits.length) return { ok: false, why: `"${rest}" is less than an hour, or more than 12. Add a or p, like 8a-9p.` }
  const lo = o.shop ? o.shop.from - 180 : 300, hi = o.shop ? o.shop.to + 180 : 1440, near = fits.filter(x => x.a >= lo && x.z <= hi), pick = near.length ? near : fits
  if (pick.length > 1) return { ok: false, why: `Is that ${pick.slice(0, 2).map(x => say(x.a, x.z)).join(', or ')}? Add a or p.` }
  return { ok: true, from: pick[0].a, to: pick[0].z, brk }
}
