import type { Access } from '@/lib/staff/logins'
const day = (iso: string) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })
const one = (x: Access, last: boolean) => [x.on ? 'Yes' : 'Turned off', x.role ? x.role.replace(/_/g, ' ') : '', last ? (x.last ? `last in ${day(x.last)}` : 'never used') : '', x.by_name ? 'same name, not linked' : ''].filter(Boolean).join(', ')
/** The one in use, then the newest: a person with a dozen old logins is one line and a count, not a paragraph. */
export function loginWords(a: Access[], last: boolean): string {
  if (!a.length) return 'No'
  const [top, ...rest] = [...a].sort((x, y) => Number(y.on) - Number(x.on) || (y.last ?? '').localeCompare(x.last ?? ''))
  return one(top, last) + (rest.length ? `, and ${rest.length} more` : '')
}
