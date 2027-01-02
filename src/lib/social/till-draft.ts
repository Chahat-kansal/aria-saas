/**
 * M204 / M180d — a post drafted by rule when the till shows something real. PURE: what happened goes in, one draft or none comes out. The words are
 * fixed templates, so no model writes them: no number, price, offer or allergen can get in. Anything 18+ is never the subject of one.
 * The owner reads the reason with its figures; the public reads only the caption.
 */
export interface DraftItem { id: string; name: string; image_url: string | null; /** Units sold on each past day, by the shop's date. */ sold: Record<string, number>; /** null = not counted here. */ stock: number | null; r18: boolean }
export interface DraftFacts {
  shop: string; url: string; today: string; yesterday: string; /** The same weekday as yesterday, in earlier weeks, on which the shop traded. */ sameDays: string[]
  items: DraftItem[]; /** Days of sales the items were read over. */ span: number
  /** Somebody passed this level in the last day. */ tier: 'silver' | 'gold' | 'platinum' | null
  /** Tomorrow is usually the quietest day of the week. */ quiet: { name: string; avg: number; overall: number } | null
  /** Subjects drafted lately, as `kind|subject`. */ lately: Set<string>
}
export type DraftKind = 'spike' | 'tier' | 'stock' | 'quiet'
export interface TillDraft { kind: DraftKind; subject: string; caption: string; why: string; image_url: string | null }

export const TAG = 'till-draft'
export const tagFor = (d: Pick<TillDraft, 'kind' | 'subject'>, day: string): string => [TAG, d.kind, d.subject, day].join('|')
export const subjectOf = (tag: string | null | undefined): string | null => { const p = (tag ?? '').split('|'); return p[0] === TAG && p.length === 4 ? `${p[1]}|${p[2]}` : null }
/** What Aria drafted from the till, and why, for the line above the draft on the owner's screen. */
export const isTillDraft = (tag: string | null | undefined): boolean => subjectOf(tag) !== null

const MIN_DAYS = 3, MIN_SOLD = 10, WEEKS_OF_COVER = 12, MIN_STOCK = 12, n1 = (n: number) => String(Math.round(n * 10) / 10), money = (n: number) => '$' + (Number(n) || 0).toFixed(2)

function spike(f: DraftFacts): TillDraft | null {
  if (f.sameDays.length < MIN_DAYS) return null
  let best: { i: DraftItem; sold: number; usual: number } | null = null
  for (const i of f.items) {
    const sold = i.sold[f.yesterday] ?? 0, past = f.sameDays.map(d => i.sold[d] ?? 0)
    let sum = 0; for (const p of past) sum += p
    const usual = sum / past.length
    // Something new, or sold once in a while, has no "usual" to be above.
    if (i.r18 || sold < MIN_SOLD || past.filter(p => p > 0).length < MIN_DAYS || sold < usual * 2 || sold <= Math.max(...past) || f.lately.has('spike|' + i.id)) continue
    if (!best || sold / usual > best.sold / best.usual) best = { i, sold, usual }
  }
  return best && { kind: 'spike', subject: best.i.id, image_url: best.i.image_url, caption: `${best.i.name} was a favourite at ${f.shop} yesterday. Come in and have one.\n${f.url}`, why: `${n1(best.sold)} ${best.i.name} sold yesterday. The same day in the last ${f.sameDays.length} weeks averaged ${n1(best.usual)}.` }
}
function stock(f: DraftFacts): TillDraft | null {
  let best: { i: DraftItem; weeks: number; sold: number } | null = null
  for (const i of f.items) {
    let sold = 0; for (const q of Object.values(i.sold)) sold += q
    if (i.r18 || i.stock === null || i.stock < MIN_STOCK || sold < 4 || f.span < 21 || f.lately.has('stock|' + i.id)) continue
    const weeks = i.stock / (sold / (f.span / 7))
    if (weeks >= WEEKS_OF_COVER && (!best || weeks > best.weeks)) best = { i, weeks, sold }
  }
  return best && { kind: 'stock', subject: best.i.id, image_url: best.i.image_url, caption: `Have you tried our ${best.i.name}? We have it in. Ask for one next time you visit ${f.shop}.\n${f.url}`, why: `The stock record shows ${n1(best.i.stock!)} ${best.i.name}. At the ${n1(best.sold)} sold in the last ${f.span} days, that is about ${Math.round(best.weeks)} weeks' worth.` }
}
/** One draft at most. What happened yesterday goes before what is usual. */
export function pickDraft(f: DraftFacts): TillDraft | null {
  const s = spike(f); if (s) return s
  if (f.tier && !f.lately.has('tier|' + f.tier)) { const t = f.tier[0].toUpperCase() + f.tier.slice(1); return { kind: 'tier', subject: f.tier, image_url: null, caption: `One of our regulars has just reached ${t}. Thank you for coming back to ${f.shop}. Ask us about rewards next time you are in.\n${f.url}`, why: `A member passed the ${t} level in the last day. The post does not say who.` } }
  const k = stock(f); if (k) return k
  if (f.quiet && !f.lately.has('quiet|' + f.quiet.name)) return { kind: 'quiet', subject: f.quiet.name, image_url: null, caption: `${f.quiet.name}s are our quiet day at ${f.shop}, and a good time to stop and stay a while. Come and see us tomorrow.\n${f.url}`, why: `${f.quiet.name} has taken the least over the last 28 days: ${money(f.quiet.avg)} a day, against ${money(f.quiet.overall)} across all days.` }
  return null
}
