'use client'
/** MS-MONEY — tax and accounting figures stay on the calendar date. Said only to a shop that closes after midnight: for every other shop the two are the same. */
import { useRead } from '@/lib/query/use-read'
import { isOvernight, type HoursRow } from '@/lib/trading-hours'

export function CalendarDateNote() {
  const hours = useRead<{ hours?: HoursRow[] }>('/api/settings/trading-hours', { what: 'your trading hours', quiet: true }).data?.hours ?? []
  if (!hours.some(isOvernight)) return null
  return <p style={{ fontSize: 13, lineHeight: 1.5, color: 'var(--text-secondary)', margin: '6px 0 12px' }}>These figures go by the calendar date, midnight to midnight, as tax and accounting need. Home and Made today go by your trading day, so sales after midnight sit on a different date there.</p>
}
