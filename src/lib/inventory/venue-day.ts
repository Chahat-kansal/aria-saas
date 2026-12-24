import { businessToday, toAESTStart } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'

/**
 * COLUMN-TRUTH — the shop's own midnight, `daysAgo` days back, as an instant. The stock helpers built "today" from the
 * Sydney date and a fixed +10:00, so from October to April their day began at 1 am, and in Perth at 10 pm the night before.
 */
export async function venueDayStart(businessId: string, daysAgo = 0): Promise<string> {
  const tz = await resolveBusinessTimezone(businessId)
  return toAESTStart(businessToday(tz, new Date(Date.now() - daysAgo * 86_400_000)), tz)
}
