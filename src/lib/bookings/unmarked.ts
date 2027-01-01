/** MS-OFF-SWITCH — bookings nobody marked: read for "Needs you", and the owner's one-tap answer. Server only; the caller has checked the business. */
import { allRows } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { latestUnmarked, noShowUpdate, type Unmarked } from './no-show'

/** Older than this and nobody remembers. They stay as they are. */
const DAYS_BACK = 7
export async function loadUnmarked(businessId: string, today: string): Promise<Unmarked | null> {
  const { data, error } = await allRows(supabaseAdmin.from('bookings').select('id,business_id,booking_date,booking_time,status,customer_name').eq('business_id', businessId).gte('booking_date', addDaysYmd(today, -DAYS_BACK)).lt('booking_date', today).order('id'))
  if (error) throw new Error('bookings read failed: ' + error.message)
  return latestUnmarked(data ?? [], today)
}
/** Only bookings still 'confirmed', on that day, at that business. One already marked, by anybody, is left alone. */
export async function answerUnmarked(businessId: string, day: string, ids: string[], came: boolean, now = new Date()): Promise<{ error: string } | { changed: number }> {
  const { data, error } = await supabaseAdmin.from('bookings').update(came ? { status: 'completed', updated_at: now.toISOString() } : noShowUpdate(now)).in('id', ids).eq('business_id', businessId).eq('booking_date', day).eq('status', 'confirmed').select('id')
  return error ? { error: error.message } : { changed: (data ?? []).length }
}
