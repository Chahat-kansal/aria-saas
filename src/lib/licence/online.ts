/** M224 — the shop's alcohol hours for pages customers order from: outside them alcohol is not listed, and the page says why. Server only. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { isAlcohol, outsideHours, readAlcoholHours, type AlcoholHours, type LicenceItem } from './alcohol'

/** Add to the columns a page reads for its items. `offer` takes them off again, so nothing extra reaches the browser. */
export const LICENCE_COLUMNS = 'alcohol_percentage, is_age_restricted, age_restricted, pos_categories(name)'
type Hidden = 'alcohol_percentage' | 'is_age_restricted' | 'age_restricted' | 'pos_categories'

export async function licenceOf(businessId: string): Promise<{ hours: AlcoholHours | null; tz: string | null }> {
  const { data, error } = await supabaseAdmin.from('businesses').select('timezone, enterprise_policies').eq('id', businessId).maybeSingle()
  if (error) throw new Error(error.message)
  return { hours: readAlcoholHours(data?.enterprise_policies), tz: (data?.timezone as string | null | undefined) ?? null }
}
export async function onOfferNow<P extends LicenceItem>(businessId: string, rows: P[], ordering: boolean): Promise<{ rows: Array<Omit<P, Hidden>>; note: string | null }> {
  const bare = (list: P[]) => list.map(({ alcohol_percentage: _a, is_age_restricted: _b, age_restricted: _c, pos_categories: _d, ...p }) => p as Omit<P, Hidden>)
  if (!ordering || !rows.some(isAlcohol)) return { rows: bare(rows), note: null }
  let why: string | null = null
  // The order route checks again and refuses; a page must not go blank because this could not be read.
  try { const l = await licenceOf(businessId); why = outsideHours(l.hours, l.tz) } catch (e) { console.error('[licence] hours not read:', (e as Error).message) }
  return why ? { rows: bare(rows.filter(p => !isAlcohol(p))), note: `${why} Alcohol can be ordered again when the hours start.` } : { rows: bare(rows), note: null }
}
