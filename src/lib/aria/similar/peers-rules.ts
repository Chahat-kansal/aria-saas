/** BEAT-THEM-1 — real shops beside each other. A shop gives four rounded figures, only after its owner says yes, and nothing is shown until enough different owners are in the group. Pure. */
import type { GroupKey } from './ato'

export interface PeerFigures { goods: number | null; labour: number | null; rent: number | null; /** Dollars, with GST. */ basket: number | null }
export interface SharingDoc { on: boolean; since: string | null; group: GroupKey | null; figures: PeerFigures | null; /** When the figures were worked out. */ at: string | null }
/** Fewer OTHER owners than this and a middle figure says too much about one of them. */
export const MIN_PEERS = 8
/** Older figures are left out of the group. */
export const FRESH_DAYS = 35
export const NONE: PeerFigures = { goods: null, labour: null, rent: null, basket: null }
const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null)
export function normaliseSharing(raw: unknown): SharingDoc {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<SharingDoc>, f = r.figures
  // Saying no leaves nothing behind.
  return r.on === true ? { on: true, since: r.since ?? null, group: r.group ?? null, figures: f ? { goods: num(f.goods), labour: num(f.labour), rent: num(f.rent), basket: num(f.basket) } : null, at: r.at ?? null } : { on: false, since: null, group: null, figures: null, at: null }
}
/** Whole numbers only leave the shop. */
export const rounded = (f: PeerFigures): PeerFigures => ({ goods: f.goods === null ? null : Math.round(f.goods), labour: f.labour === null ? null : Math.round(f.labour), rent: f.rent === null ? null : Math.round(f.rent), basket: f.basket === null ? null : Math.round(f.basket) })

export interface PeerLine { key: keyof PeerFigures; title: string; unit: '%' | '$'; yours: number | null; middle: number; /** Half of the group is between these two. */ low: number; high: number; shops: number; says: string; ask: string }
const WHAT: Array<{ key: keyof PeerFigures; title: string; unit: '%' | '$' }> = [{ key: 'goods', title: 'Cost of what you sell', unit: '%' }, { key: 'labour', title: 'Wages', unit: '%' }, { key: 'rent', title: 'Rent', unit: '%' }, { key: 'basket', title: 'Average sale', unit: '$' }]
const show = (n: number, unit: '%' | '$') => (unit === '$' ? '$' + n : n + '% of sales')
/** Between two neighbours, so no edge is one shop's own figure. */
const between = (s: number[], q: number) => { const i = (s.length - 1) * q, a = Math.floor(i), b = Math.min(a + 1, s.length - 1); return Math.round((s[a] + s[b]) / 2) }

export interface PeerShop { business_id: string; owner: string; doc: SharingDoc }
/** One voice for each owner: somebody with six shops is not six opinions. Their freshest figures count. */
export function peersOf(me: { business_id: string; owner: string; group: GroupKey | null }, all: PeerShop[], now: number): PeerFigures[] {
  const byOwner = new Map<string, PeerShop>()
  for (const s of all) {
    if (!s.doc.on || !s.doc.figures || !s.doc.at || s.doc.group !== me.group || !me.group || s.owner === me.owner || s.business_id === me.business_id) continue
    if (now - Date.parse(s.doc.at) > FRESH_DAYS * 86_400_000) continue
    const had = byOwner.get(s.owner); if (!had || had.doc.at! < s.doc.at) byOwner.set(s.owner, s)
  }
  return [...byOwner.values()].map(s => s.doc.figures!)
}
export function peerLines(mine: PeerFigures, peers: PeerFigures[]): PeerLine[] {
  const out: PeerLine[] = []
  for (const { key, title, unit } of WHAT) {
    const s = peers.map(p => p[key]).filter((n): n is number => n !== null).sort((a, b) => a - b); if (s.length < MIN_PEERS) continue
    const low = between(s, 0.25), high = between(s, 0.75), middle = between(s, 0.5), y = mine[key] === null ? null : Math.round(mine[key]!)
    const says = y === null ? 'Yours is not known yet.' : y > high ? `Higher than most of the ${s.length} shops in your group.` : y < low ? `Lower than most of the ${s.length} shops in your group.` : `About the same as most of the ${s.length} shops in your group.`
    out.push({ key, title, unit, yours: y, middle, low, high, shops: s.length, says, ask: `My ${title.toLowerCase()} is ${y === null ? 'not known' : show(y, unit)}. Half of the ${s.length} shops like mine are between ${unit === '$' ? '$' : ''}${low} and ${unit === '$' ? '$' : ''}${high}${unit === '%' ? '%' : ''}. Look at my own figures and propose one change I could approve.` })
  }
  return out
}
