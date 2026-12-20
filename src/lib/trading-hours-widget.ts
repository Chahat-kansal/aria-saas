import { supabaseAdmin } from '@/lib/supabase-admin'
import { widgetOpeningHours, type HoursRow } from '@/lib/trading-hours'

// FIX-ROUND-7 P4 (V6) — server half of widgetOpeningHours(): reads business_hours for the widget's
// business. A failed read is logged and the widget's own stored text is used (the value it used before
// this change) — never an empty "no hours" that would make the assistant say the shop has none.
export async function loadWidgetOpeningHours(businessId: string, legacy: unknown): Promise<Record<string, string>> {
  try {
    const { data, error } = await supabaseAdmin
      .from('business_hours')
      .select('day_of_week, open_time, close_time, is_closed')
      .eq('business_id', businessId)
    if (error) {
      console.error('[widget-hours] business_hours read failed; using the widget\'s stored hours:', error.message)
      return widgetOpeningHours([], legacy).hours
    }
    return widgetOpeningHours((data ?? []) as HoursRow[], legacy).hours
  } catch (e) {
    // A thrown client error is treated exactly like a returned one: logged, widget's own text used.
    console.error('[widget-hours] business_hours read threw; using the widget\'s stored hours:', e instanceof Error ? e.message : e)
    return widgetOpeningHours([], legacy).hours
  }
}
