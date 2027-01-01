/**
 * EXTERNAL-1 — a date and time that came out of the chat model, checked by code before it becomes a booking
 * and a text to the owner: real, in the future, inside the owner's booking window, and while the venue is open.
 */
import { addDaysYmd, businessToday, toAESTWallClock } from '@/lib/date-au'
import { DAY_NAMES, daySpan, formatAuTime, lastNight, normaliseTime, type HoursRow } from '@/lib/trading-hours'

export function appointmentProblem(o: { date: string | undefined; time: string | undefined; leadDays: number; hours: HoursRow[]; timezone: string | null; at?: Date }): string | null {
  const time = normaliseTime(o.time)
  const d = /^\d{4}-\d{2}-\d{2}$/.test(o.date ?? '') ? new Date(o.date + 'T12:00:00Z') : null
  if (!time || !d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== o.date) return 'I need a day and a time to book that. Which day and time would you like?'
  const today = businessToday(o.timezone, o.at)
  const wall = toAESTWallClock((o.at ?? new Date()).toISOString(), o.timezone)
  const now = String(wall.getUTCHours()).padStart(2, '0') + ':' + String(wall.getUTCMinutes()).padStart(2, '0')
  if (o.date! < today || (o.date === today && time <= now)) return 'That time has already passed, so nothing is booked. Which later time would you like?'
  if (o.date! > addDaysYmd(today, o.leadDays)) return `Bookings open ${o.leadDays} days ahead, so nothing is booked yet. Is there an earlier day that suits you?`
  const row = o.hours.find(h => Number(h.day_of_week) === d.getUTCDay())
  const minute = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)), span = daySpan(row)
  if (row && !lastNight(o.hours, d.getUTCDay(), minute)) {
    const open = normaliseTime(row.open_time), close = normaliseTime(row.close_time)
    if (row.is_closed) return `We are closed on ${DAY_NAMES[d.getUTCDay()]}s, so nothing is booked. Which other day would you like?`
    if (open && close && span && (minute < span.open || minute >= span.close)) return `We are open ${formatAuTime(open)} to ${formatAuTime(close)} that day, so nothing is booked. Which time in there would you like?`
  }
  return null
}
