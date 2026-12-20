export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { callModel } from '@/lib/ai/gateway'
import { normaliseLanguage, languageLabel } from '@/lib/aria/language/reply-language'
import { hasAllergenContent, translatePrompt, cleanTranslation, TRANSLATE_MAX_CHARS } from '@/lib/aria/language/staff-translate'
import type { VoiceLanguage } from '@/lib/voice/types'

/**
 * PARITY-13 P4 (M5) — translate a staff message / roster note into a staff member's language.
 * Returns the translation for the OWNER to read and send; this route sends nothing and stores
 * nothing. Cheap tier (Haiku via the gateway, logged to aria_ai_calls as `staff_translate`).
 *
 * Language: the explicit `language` if given, else the staff member's `preferred_language`
 * (staff_members, read scoped to the caller's business). Neither → 400 saying so; never a guess.
 * Allergen / dietary content → 422 with the reason; never translated (RULE 6).
 */
// M21 house rule: passthrough — unknown keys are kept, never refused.
const Body = z.object({
  text: z.string().min(1).max(TRANSLATE_MAX_CHARS),
  staff_member_id: z.string().uuid().nullish(),
  language: z.string().max(40).nullish(),
}).passthrough()

async function _POST(req: Request, _context: unknown, { businessId }: BusinessContext) {
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const { text, staff_member_id, language } = parsed.data

  let target: VoiceLanguage | null = normaliseLanguage(language)
  let staffName: string | null = null
  if (!target && staff_member_id) {
    const { data: staff, error } = await supabaseAdmin.from('staff_members')
      .select('id, first_name, preferred_language').eq('id', staff_member_id).eq('business_id', businessId).maybeSingle()
    if (error) return NextResponse.json({ error: 'Could not read the staff member: ' + error.message }, { status: 500 })
    if (!staff) return NextResponse.json({ error: 'That staff member was not found.' }, { status: 404 })
    staffName = staff.first_name ?? null
    target = normaliseLanguage(staff.preferred_language)
  }
  if (!target) {
    return NextResponse.json({ error: (staffName ? staffName + ' has no language set' : 'No language chosen') + ' — pick the language to translate into.' }, { status: 400 })
  }
  if (target === 'en-AU') return NextResponse.json({ translation: text, language: target, language_label: languageLabel(target), unchanged: true })
  if (hasAllergenContent(text)) {
    return NextResponse.json({
      error: 'This message mentions allergens or dietary needs, so Aria will not translate it — a translation is written by a model, and allergen information must come from your product’s allergen fields. Send that part in English or point staff to the product’s allergen label.',
      refused: 'allergen',
    }, { status: 422 })
  }

  const { system } = translatePrompt(target)
  const r = await callModel({
    businessId,
    agentKey: 'staff_translate',
    role: 'chat',
    model: 'haiku',
    systemPrompt: system,
    userPrompt: text,
    maxTokens: 1200,
    temperature: 0,
    requestSummary: 'staff_translate:' + target,
  })
  const translation = cleanTranslation(r.raw)
  if (!r.ok || !translation) return NextResponse.json({ error: 'The translation could not be made just now — nothing was changed. Try again.' }, { status: 502 })
  return NextResponse.json({ translation, language: target, language_label: languageLabel(target) })
}

export const POST = withBusinessContext('aria/translate', _POST)
