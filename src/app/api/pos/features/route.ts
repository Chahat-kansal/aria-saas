export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { BUSINESS_TYPE_INFO, POS_FEATURES, POS_FEATURE_KEYS, businessType, featureOn, isTypeMissing, readFeatureChoices, type PosFeature } from '@/lib/industry/business-type'

/**
 * POS-1 — what is switched on for this business. The type gives the starting point; the owner's own choice
 * wins and is kept in businesses.enterprise_policies.pos_features (no new column). A choice that matches the
 * type's default is not stored, so a later change of type still brings that type's defaults.
 */
const FeatureBody = z.object({ feature: z.enum(POS_FEATURE_KEYS as [PosFeature, ...PosFeature[]]), on: z.boolean() })
type Row = { industry: string | null; industry_subtype: string | null; enterprise_policies: Record<string, unknown> | null }

function answer(row: Row) {
  const type = businessType(row.industry, row.industry_subtype), choices = readFeatureChoices(row.enterprise_policies)
  return {
    type, type_label: BUSINESS_TYPE_INFO[type].pick, type_missing: isTypeMissing(row.industry),
    features: POS_FEATURE_KEYS.map(key => ({
      key, label: POS_FEATURES[key].label, about: POS_FEATURES[key].about,
      on: featureOn(type, key, choices), by_default: BUSINESS_TYPE_INFO[type].on.includes(key), own_choice: key in choices,
    })),
  }
}

async function read(supabase: BusinessContext['supabase'], bid: string) {
  return supabase.from('businesses').select('industry, industry_subtype, enterprise_policies').eq('id', bid).maybeSingle()
}

async function _GET(_req: Request, _c: unknown, { supabase, businessId: bid }: BusinessContext) {
  const { data, error } = await read(supabase, bid)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Business not found' }, { status: 404 })
  return NextResponse.json(answer(data as Row))
}

async function _PATCH(req: Request, _c: unknown, { supabase, businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, FeatureBody)
  if ('error' in parsed) return NextResponse.json({ error: 'Choose a feature and on or off.' }, { status: 400 })
  const body = parsed.data, feature = body.feature as PosFeature
  const { data, error } = await read(supabase, bid)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Business not found' }, { status: 404 })
  const row = data as Row, type = businessType(row.industry, row.industry_subtype)
  const choices = readFeatureChoices(row.enterprise_policies)
  if (BUSINESS_TYPE_INFO[type].on.includes(feature) === body.on) delete choices[feature]; else choices[feature] = body.on
  const policies = { ...(row.enterprise_policies ?? {}), pos_features: choices }
  const { data: saved, error: saveErr } = await supabase.from('businesses').update({ enterprise_policies: policies }).eq('id', bid).select('id')
  if (saveErr) return NextResponse.json({ error: saveErr.message }, { status: 500 })
  if (!saved?.length) return NextResponse.json({ error: 'That was not saved. Only the owner can change this.' }, { status: 403 })
  return NextResponse.json(answer({ ...row, enterprise_policies: policies }))
}

export const GET = withBusinessContext('pos/features', _GET)
export const PATCH = withBusinessContext('pos/features', _PATCH)
