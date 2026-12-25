/** Customer lists come out of other systems with their own column names. This reads the usual ones; anything it does not know is left out until someone says what it is. No model is asked. */
export const COLUMN_CHOICES = [['ignore', 'Leave out'], ['name', 'Name'], ['first_name', 'First name'], ['last_name', 'Last name'], ['phone', 'Phone'], ['email', 'Email'], ['notes', 'Notes'], ['tags', 'Tags'], ['company', 'Company'], ['address', 'Address'], ['city', 'Suburb'], ['postcode', 'Postcode']] as const
export type Column = (typeof COLUMN_CHOICES)[number][0]
const KNOWN: Array<[Column, RegExp]> = [
  ['first_name', /^(first|given|fore) ?names?$/], ['last_name', /^(last|family|sur) ?names?$|^surname$/], ['email', /^(e ?mail)( address)?( 1)?$/], ['phone', /^(customer )?(mobile|phone|cell|telephone|contact)( ?phone)?( ?(number|no))?( 1)?$/],
  ['name', /^(customer|full|contact|display)? ?name$|^customer$/], ['notes', /^(notes?|comments?|memo)$/], ['tags', /^(tags?|labels?|groups?|customer group)$/], ['company', /^(company|business|organi[sz]ation)( name)?$/], ['address', /^(street )?address( line)?( 1)?$|^street$/], ['city', /^(city|suburb|town)$/], ['postcode', /^(post ?code|zip|zip ?code|postal ?code)$/],
]
export function guessColumns(headers: string[]): Record<string, Column> {
  const used = new Set<Column>(), out: Record<string, Column> = {}
  for (const h of headers) { const k = h.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(), hit = KNOWN.find(([c, re]) => re.test(k) && !used.has(c))?.[0] ?? 'ignore'; out[h] = hit; if (hit !== 'ignore') used.add(hit) }
  return out
}
/** The rows with this app's own column names; first and last name become one. A row with no name, phone or email is dropped. */
export function toCustomerRows(rows: Array<Record<string, string>>, map: Record<string, Column>): Array<Record<string, string>> {
  return rows.flatMap(r => {
    const o: Record<string, string> = {}
    for (const [h, c] of Object.entries(map)) { const v = (r[h] ?? '').trim(); if (c !== 'ignore' && v) o[c] = v }
    const { first_name, last_name, ...rest } = o, name = rest.name ?? [first_name, last_name].filter(Boolean).join(' ')
    return name || rest.phone || rest.email ? [{ ...rest, ...(name ? { name } : {}) }] : []
  })
}
/** A cell a spreadsheet will not run as a formula. A phone number keeps its plus. */
export const csvCell = (v: unknown): string => { const s = String(v ?? '').replace(/\r?\n/g, ' '); return '"' + (/^[=@\t]|^[+-](?![\d\s()]+$)/.test(s) ? "'" + s : s).replace(/"/g, '""') + '"' }

export interface Twin { id: string; name: string; phone: string | null; email: string | null }
/** Records that share a phone, an email, or exactly the same name. */
export function likelyTwins<T extends Twin>(people: T[]): Array<[T, T]> {
  const seen = new Map<string, T>(), out: Array<[T, T]> = [], done = new Set<string>()
  for (const p of people) for (const k of [p.phone && 'p' + p.phone.replace(/\D/g, '').slice(-9), p.email && 'e' + p.email.trim().toLowerCase(), p.name.trim() && 'n' + p.name.trim().toLowerCase().replace(/\s+/g, ' ')]) {
    if (!k || k.length < 4) continue
    const a = seen.get(k); if (!a) seen.set(k, p); else if (a.id !== p.id && !done.has(a.id + p.id)) { done.add(a.id + p.id); out.push([a, p]) }
  }
  return out
}
