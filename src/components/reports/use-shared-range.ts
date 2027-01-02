'use client'
import { useEffect, useState } from 'react'
import { localDateOfYmd } from '@/lib/staff/schedule-week'
import type { DateRange } from './DateRangePicker'

const DAY = /^\d{4}-\d{2}-\d{2}$/
/** The dates picked in the report library, when it opened this page (?from=…&to=…). Anything else is ignored. */
export function rangeOf(search: string): DateRange | null {
  const q = new URLSearchParams(search), a = q.get('from') ?? '', b = q.get('to') ?? ''
  if (!DAY.test(a) || !DAY.test(b) || b < a) return null
  const from = localDateOfYmd(a), to = localDateOfYmd(b); if (isNaN(from.getTime()) || isNaN(to.getTime())) return null
  to.setHours(23, 59, 59, 999)
  return { from, to, preset: 'Custom' }
}

let drawn = false // after the first page is on screen there is nothing from the server to match, so the dates can be right the first time
/** useState for a report page's dates, starting from the library's dates when it was opened with them. */
export function useSharedRange(start: DateRange): [DateRange, (r: DateRange) => void] {
  const [range, setRange] = useState<DateRange>(() => (drawn && typeof window !== 'undefined' ? rangeOf(window.location.search) : null) ?? start)
  useEffect(() => { if (!drawn) { drawn = true; const r = rangeOf(window.location.search); if (r) setRange(r) } }, [])
  return [range, setRange]
}
