/**
 * ARIA-PHONE-3 — what is open. An app is a real page in a frame that stays alive beside the home screen (Canopy's windows work the same way),
 * so going home, coming back and switching ask the server for nothing. Only the newest few stay alive; an older one keeps its place in the
 * switcher and is loaded again when it is opened. This file is the list and the sums; AppWindows.tsx draws it.
 */
export interface Box { l: number; t: number; w: number; h: number }
export interface Pose { x: number; y: number; s: number; o: number }
export interface Win { id: number; href: string; label: string; icon?: string; tone: string; color: string; live: boolean; used: number; spare?: boolean }
export type Opening = Pick<Win, 'href' | 'label' | 'icon' | 'tone' | 'color'>
const KEY = 'aria_phone_wins'
export const KEEP = 8
/** How many pages may stay alive. A phone with little memory would otherwise drop the home screen itself. */
export const maxLive = (gb: number | undefined) => (gb !== undefined && gb <= 3 ? 2 : 3)
export const pathOf = (href: string) => href.split(/[?#]/)[0]
export const appFor = (wins: Win[], href: string) => wins.find(w => !w.spare && pathOf(w.href) === pathOf(href))
/** Newest first, the spare one never shown. */
export const shown = (wins: Win[]) => wins.filter(w => !w.spare).sort((a, b) => b.used - a.used)
/** Let go of the oldest pages above the limit, never the one on screen, and forget the oldest cards. Order in the list never changes: moving a frame in the page would load it again. */
export function trim(wins: Win[], live: number, keep: number | null): Win[] {
  const order = shown(wins), on = new Set(order.filter(w => w.live).sort((a, b) => (a.id === keep ? -1 : b.id === keep ? 1 : 0)).slice(0, live).map(w => w.id)), cards = new Set(order.slice(0, KEEP).map(w => w.id))
  return wins.filter(w => w.spare || cards.has(w.id)).map(w => (w.spare || !w.live || on.has(w.id) ? w : { ...w, live: false }))
}
const ok = (w: unknown): w is Opening => { const x = w as Opening; return !!x && typeof x.href === 'string' && /^\/(dashboard|owner|visa)(\/|\?|$)/.test(x.href) && typeof x.label === 'string' && typeof x.tone === 'string' && /^#[0-9a-f]{3,8}$/i.test(x.color) }
/** The cards survive a reload of this tab. Another shop or another person on the same phone starts with none. */
export function readWins(raw: string | null, who: string): Win[] {
  try { const v = JSON.parse(raw ?? '') as { who?: string; wins?: unknown[] }; return v.who === who && Array.isArray(v.wins) ? v.wins.filter(ok).slice(0, KEEP).map((w, i) => ({ href: w.href, label: w.label, icon: w.icon, tone: w.tone, color: w.color, id: i + 1, live: false, used: -i })) : [] } catch { return [] }
}
export const loadWins = (who: string) => { try { return readWins(sessionStorage.getItem(KEY), who) } catch { return [] } }
export const saveWins = (who: string, wins: Win[]) => { try { sessionStorage.setItem(KEY, JSON.stringify({ who, wins: shown(wins).map(({ href, label, icon, tone, color }) => ({ href, label, icon, tone, color })) })) } catch { /* this tab forgets */ } }

/* ── places on the screen ── */
export const FULL: Pose = { x: 0, y: 0, s: 1, o: 1 }
/** As wide as the icon and centred on it. */
export const atIcon = (b: Box | null, W: number, H: number): Pose => { const r = b ?? { l: W * 0.36, t: H * 0.44, w: W * 0.28, h: W * 0.28 }, s = r.w / W; return { x: r.l, y: r.t + r.h / 2 - (H * s) / 2, s, o: 0 } }
/** Under a thumb that has pulled the bottom bar up by `dy`. */
export const lifted = (dx: number, dy: number, W: number, H: number): Pose => { const s = Math.max(0.36, 1 - (dy / H) * 1.05); return { x: (W - W * s) / 2 + dx * 0.7, y: Math.max(H * 0.06, H - H * s - dy * 0.42), s, o: 1 } }
export const CARD = 0.68
export const cardStep = (W: number) => W * CARD + 18
/** Card `i` of the switcher, `off` px along. */
export const atCard = (i: number, off: number, W: number, H: number): Pose => ({ x: (W * (1 - CARD)) / 2 - i * cardStep(W) + off, y: H * 0.14, s: CARD, o: 1 })
