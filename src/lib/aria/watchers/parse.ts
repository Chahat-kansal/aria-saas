/**
 * OTHER-AI-45 P2 — POS-EVENT TRIGGERS FROM CHAT (Toast's configurable agents, flipped: the owner's own words
 * become the watcher). "When oat milk drops below par, tell me" / "Text me if voids go over 5 today".
 *
 * Pure and strict: it needs a NOTIFY phrase (tell/let/text/alert/ping/notify/warn me) AND a condition, so a
 * question ("Is oat milk below par?") is never turned into a watcher. The watcher is stored in the existing
 * `aria_condition_alerts` table and checked by the existing `checkConditionAlerts()` — no new store, no new cron.
 */
export type WatchRequest =
  | { kind: 'stock_below'; term: string; threshold: number | 'par' }
  | { kind: 'voids_above'; threshold: number; period_hours: number }

const NOTIFY = /\b(tell|let|text|alert|ping|notify|warn|message|sms|email)\s+me\b|\bgive me a (heads[- ]up|shout)\b/i
const STOCK = /\b(?:when(?:ever)?|if|once|as soon as)\s+(?:the\s+|our\s+|my\s+|we(?:'re| are)\s+(?:low on|running low on)\s+)?([a-z0-9][a-z0-9 '&\-]{1,60}?)\s+(?:stock\s+)?(?:is|are|goes|go|drops?|falls?|gets?|runs?|hits?|dips?)\s+(?:below|under|less than|lower than|beneath)\s+(par|(?:the\s+|its\s+)?re-?order (?:level|point)|\d+(?:\.\d+)?)/i
const VOIDS = /\b(?:when(?:ever)?|if|once)\s+(?:the\s+)?voids?\s+(?:go|goes|get|gets|are|is|hit|hits|reach|reaches)\s+(?:over|above|more than|past|beyond)\s+(\d+)(?:\s+(today|in a day|a day|in an hour|an hour|per hour|this shift))?/i

export function parseWatchRequest(message: string): WatchRequest | null {
  const m = message.trim()
  if (m.length > 300 || !NOTIFY.test(m)) return null
  const v = m.match(VOIDS)
  if (v) {
    const span = (v[2] ?? 'today').toLowerCase()
    const hours = /hour/.test(span) ? 1 : /shift/.test(span) ? 8 : 24
    return { kind: 'voids_above', threshold: Number(v[1]), period_hours: hours }
  }
  const s = m.match(STOCK)
  if (s) {
    const term = s[1].replace(/\b(stock|levels?)\b/gi, '').trim()
    if (!term || /^(it|they|that|this|sales|takings|revenue)$/i.test(term)) return null
    const raw = s[2].toLowerCase()
    return { kind: 'stock_below', term, threshold: /\d/.test(raw) ? Number(raw) : 'par' }
  }
  return null
}

/** The product a stock watcher names: exact name first, else the only partial match. */
export function pickProduct<T extends { name: string }>(rows: T[], term: string): { pick: T | null; ambiguous: T[] } {
  const t = term.toLowerCase()
  const exact = rows.filter(r => r.name.toLowerCase() === t)
  if (exact.length === 1) return { pick: exact[0], ambiguous: [] }
  if (rows.length === 1) return { pick: rows[0], ambiguous: [] }
  return { pick: null, ambiguous: rows.slice(0, 5) }
}

/** Is this product below its par? Par = reorder_point, else low_stock_threshold; neither set → unknown (null). */
export function belowPar(p: { stock_quantity: number | null; reorder_point: number | null; low_stock_threshold: number | null }): boolean | null {
  const par = Number(p.reorder_point) > 0 ? Number(p.reorder_point) : Number(p.low_stock_threshold) > 0 ? Number(p.low_stock_threshold) : null
  if (par == null || p.stock_quantity == null) return null
  return Number(p.stock_quantity) < par
}
