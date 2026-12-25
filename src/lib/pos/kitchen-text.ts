/**
 * POS-1 — what the kitchen reads. One way to turn an option into words, for the writer and every screen:
 * the till saves options as objects ({ id, name, price_cents }), and the kitchen page printed them as
 * "[object Object]". Notes are passed on word for word; nothing here reads or judges them.
 */
import { servesFoodByDefault } from '@/lib/industry/business-type'
export function optionText(m: unknown): string {
  if (typeof m === 'string') return m.trim()
  if (!m || typeof m !== 'object') return ''
  const o = m as { name?: unknown; modifier_name?: unknown; label?: unknown; quantity?: unknown }
  const name = [o.name, o.modifier_name, o.label].find(v => typeof v === 'string' && v.trim()) as string | undefined
  const n = Number(o.quantity)
  return name ? (n > 1 ? `${n}× ` : '') + name.trim() : ''
}
export const optionTexts = (list: unknown): string[] => (Array.isArray(list) ? list.map(optionText).filter(Boolean) : [])

/** "Flat White · Oat milk, Large" → "Flat White" when the options are shown on their own lines. */
export function nameWithoutOptions(name: string, options: string[]): string {
  const at = name.indexOf(' · ')
  if (at < 0 || options.length === 0) return name
  const tail = name.slice(at + 3)
  return tail === options.join(', ') || tail === options.join(' · ') ? name.slice(0, at) : name
}

/** Venues that seat people and send orders to a kitchen. */
export const servesFood = (industry: string | null | undefined): boolean => servesFoodByDefault(industry)
/** POS-2 — venues offered open tables and tabs. A pub or bar often signs up under another name for itself. */
export const takesTabs = (industry: string | null | undefined): boolean => servesFood(industry) || /bar|pub|club|brew|hotel|tavern|hospitality|winery/i.test(String(industry ?? '')) && !/barber/i.test(String(industry ?? ''))

const TYPE: Record<string, string> = { dine_in: 'Dine-in', delivery: 'Delivery', pickup: 'Pickup', drive_thru: 'Drive-thru', phone: 'Phone', catering: 'Catering', takeaway: 'Takeaway' }
/** The line at the top of a docket: the table, or how it leaves and for whom. */
export function docketLabel(o: { orderType?: string | null; table?: string | null; name?: string | null }): string {
  if (o.table) return o.name ? `${o.table} · ${o.name}` : o.table
  const type = TYPE[o.orderType ?? 'takeaway'] ?? 'Takeaway'
  return o.name ? `${type} · ${o.name}` : type
}

/** "Table 4", or "Tables 4 + 5 + 6" for a party over several. Null when there is no table. */
export function joinTables(names: Array<string | null | undefined>): string | null {
  const all = names.filter((n): n is string => !!n)
  if (all.length < 2) return all[0] ?? null
  return all.every(n => /^Table \S/.test(n)) ? 'Tables ' + all.map(n => n.slice(6)).join(' + ') : all.join(' + ')
}
