/** M180 — a time for a post, on the shop's own clock. The server's clock is UTC: "5pm" set on it went out at 3 or 4 in the morning. */
import { addDaysYmd, businessToday } from '@/lib/date-au'
import { fromTypedTime } from '@/lib/ui/venue-time'

const two = (n: number) => String(n).padStart(2, '0')
/** The instant of a date and an "HH:MM" on the shop's clock. A time that cannot be read is 9 in the morning. */
export function shopTime(ymd: string, hm: string | null | undefined, tz: string | null | undefined): string | null {
  const m = /^\s*(\d{1,2}):(\d{2})/.exec(hm ?? '')
  const ok = m && Number(m[1]) < 24 && Number(m[2]) < 60
  return /^\d{4}-\d{2}-\d{2}$/.test(ymd) ? fromTypedTime(`${ymd}T${ok ? `${two(Number(m[1]))}:${m[2]}` : '09:00'}`, tz) : null
}
/** 0 = Sunday */
export const weekdayOf = (ymd: string): number => new Date(ymd + 'T12:00:00Z').getUTCDay()
/** The next `hour` o'clock from tomorrow on, on one of `days` when given. */
export function nextShopHour(hour: number, tz: string | null | undefined, days?: number[], now: Date = new Date()): string {
  let d = addDaysYmd(businessToday(tz, now), 1)
  for (let i = 0; days?.length && !days.includes(weekdayOf(d)) && i < 7; i++) d = addDaysYmd(d, 1)
  return shopTime(d, `${two(hour)}:00`, tz)!
}
