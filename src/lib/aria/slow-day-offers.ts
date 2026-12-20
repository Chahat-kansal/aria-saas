/**
 * FIX-ROUND-3A Phase 1 — slow-day promo ideas may only use what the business actually has.
 *
 * Phone audit 2 (N2): /dashboard/slow-day drafted "+25–35% more revenue" uplifts and a "Double
 * points" promo for a business with no sales history, no loyalty programme and no customers. The
 * uplift was a template value in the prompt's own JSON example; the loyalty offer came from the
 * model not knowing the business had no loyalty members. RULE 19: give the model the facts, and
 * keep a code-side filter so a stray idea cannot reach the page anyway (GROUNDING-TEETH).
 */

export interface SlowDayCapabilities {
  /** Loyalty enabled AND at least one customer holding points. */
  loyalty: boolean
  /** Customers who consented to SMS and have a phone number. */
  smsAudience: number
  /** Customers who consented to email and have an email address. */
  emailAudience: number
  /** Active products in the catalogue. */
  products: number
}

export type SlowDayChannel = 'sms' | 'email' | 'social' | 'instore'

export function allowedChannels(c: SlowDayCapabilities): SlowDayChannel[] {
  const out: SlowDayChannel[] = ['instore', 'social']
  if (c.smsAudience > 0) out.push('sms')
  if (c.emailAudience > 0) out.push('email')
  return out
}

/** The facts block handed to the model — what exists, stated as facts, not prohibitions. */
export function capabilityFacts(c: SlowDayCapabilities): string {
  const lines = [
    c.loyalty
      ? 'Loyalty programme: running, with members holding points.'
      : 'Loyalty programme: none running (no customer holds points), so points or stamp offers cannot be used.',
    `Customers reachable by SMS (consented): ${c.smsAudience}.`,
    `Customers reachable by email (consented): ${c.emailAudience}.`,
    `Products in the catalogue: ${c.products}.`,
    `Channels that can actually reach people today: ${allowedChannels(c).join(', ')}.`,
    'There is no record of any past promotion for this business, so how much any promotion would lift revenue is unknown.',
  ]
  return lines.join('\n')
}

const LOYALTY_RE = /\b(points?|loyalty|stamps?|punch[- ]?card|rewards? members?)\b/i
const UPLIFT_RE = /[+＋]?\s*\d+\s*(?:[–-]\s*\d+\s*)?%\s*(?:more|uplift|increase|lift|boost|growth)/i

export interface RawIdea {
  title?: unknown
  description?: unknown
  discount?: unknown
  channel?: unknown
  estimated_uplift?: unknown
  message_template?: unknown
}

export interface SlowDayIdea {
  title: string
  description: string
  discount: string
  channel: SlowDayChannel
  message_template: string
}

/**
 * Keep only ideas the business can run: a channel that reaches someone, no loyalty mechanic without
 * a loyalty programme, and no predicted uplift anywhere in the text. `estimated_uplift` is never
 * passed through — there is no history to compute one from.
 */
export function filterSlowDayIdeas(raw: unknown, c: SlowDayCapabilities): SlowDayIdea[] {
  if (!Array.isArray(raw)) return []
  const channels = allowedChannels(c)
  const out: SlowDayIdea[] = []
  for (const r of raw as RawIdea[]) {
    if (!r || typeof r !== 'object') continue
    const title = typeof r.title === 'string' ? r.title.trim() : ''
    const description = typeof r.description === 'string' ? r.description.trim() : ''
    const discount = typeof r.discount === 'string' ? r.discount.trim() : ''
    const message_template = typeof r.message_template === 'string' ? r.message_template.trim() : ''
    const channel = (typeof r.channel === 'string' ? r.channel.trim().toLowerCase() : '') as SlowDayChannel
    if (!title || !description) continue
    if (!channels.includes(channel)) continue
    const text = [title, description, discount, message_template].join(' ')
    if (!c.loyalty && LOYALTY_RE.test(text)) continue
    if (UPLIFT_RE.test(text)) continue
    out.push({ title, description, discount, channel, message_template })
  }
  return out
}
