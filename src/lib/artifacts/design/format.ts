// BRAIN-8 — Australian formats for artifacts. Pure; no I/O.
//
// Money: A$ with thousands separators and cents ("A$1,234.50"), via Intl en-AU. Dates: dd/mm/yyyy.
// UNKNOWN is the literal word "unknown" — never 0, never a dash that reads as zero (GROUNDING-TEETH).

import type { FigureUnit, LedgerFigure } from '../types'

export const UNKNOWN_TEXT = 'unknown'

const AUD = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD', minimumFractionDigits: 2, maximumFractionDigits: 2 })
const INT = new Intl.NumberFormat('en-AU', { maximumFractionDigits: 0 })
const DEC = new Intl.NumberFormat('en-AU', { maximumFractionDigits: 2 })

/** "A$1,234.50". Intl en-AU renders AUD as "$"; the A is added so a printed page is unambiguous. */
export function formatAud(n: number): string {
  const s = AUD.format(n)
  return s.startsWith('-') ? '-A' + s.slice(1) : 'A' + s
}

/** dd/mm/yyyy from an ISO date or timestamp; anything unparseable is returned as-is (never invented). */
export function formatDateAu(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso))
  if (m) return m[3] + '/' + m[2] + '/' + m[1]
  return String(iso)
}

export function formatValue(value: number | string | null | undefined, unit: FigureUnit): string {
  if (value === null || value === undefined || value === '') return UNKNOWN_TEXT
  if (typeof value === 'string') return unit === 'date' ? formatDateAu(value) : value
  if (!Number.isFinite(value)) return UNKNOWN_TEXT
  switch (unit) {
    case 'AUD': return formatAud(value)
    case 'percent': return DEC.format(value) + '%'
    case 'hours': return DEC.format(value) + ' h'
    case 'count': return Number.isInteger(value) ? INT.format(value) : DEC.format(value)
    default: return DEC.format(value)
  }
}

export function formatFigure(f: Pick<LedgerFigure, 'value' | 'unit'> | null | undefined): string {
  if (!f) return UNKNOWN_TEXT
  return formatValue(f.value, f.unit)
}

/** Today in dd/mm/yyyy for a timezone (Australia/Melbourne default). */
export function todayAu(tz = 'Australia/Melbourne', at: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-AU', { timeZone: tz, day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(at)
  const g = (t: string) => parts.find(p => p.type === t)?.value ?? ''
  return g('day') + '/' + g('month') + '/' + g('year')
}

/** HTML-escape model or owner text. Every string that reaches a template goes through this. */
export function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
}
