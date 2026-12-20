import { languageLabel } from './reply-language'
import type { VoiceLanguage } from '@/lib/voice/types'

/**
 * PARITY-13 P4 (M5) — THE STAFF TRANSLATION HELPER: a message or roster note, put into a staff
 * member's language before the OWNER sends it (the helper never sends anything).
 *
 * ⚠️ ALLERGEN HARD RULE (CLAUDE.md RULE 6): allergen and dietary-safety information is never written
 * by a model, on any surface — and a translation is model output. A text that carries such content is
 * REFUSED whole, with the reason, instead of being translated: a mistranslated "contains peanuts" is
 * the one error this product may never make. Allergen details come from the structured product fields.
 */
const ALLERGEN_RE = /\b(allerg\w*|anaphyla\w*|epi-?pen|gluten|coeliac|celiac|peanuts?|tree ?nuts?|nuts?|sesame|shellfish|crustacean\w*|lactose|dairy[- ]free|gluten[- ]free|nut[- ]free|vegan|vegetarian|halal|kosher|dietary|intoleran\w*|sulphites?|sulfites?|lupin)\b/i

export function hasAllergenContent(text: string | null | undefined): boolean {
  return ALLERGEN_RE.test(String(text ?? ''))
}

export const TRANSLATE_MAX_CHARS = 2000

export function translatePrompt(target: VoiceLanguage): { system: string } {
  const label = languageLabel(target)
  return {
    system: `You translate a short workplace message from an Australian café/shop owner to a staff member, into ${label}. Output ONLY the translation — no preamble, no notes, no quotation marks. Keep names, times, dates, dollar amounts, numbers and product names exactly as written. Keep the owner's tone (friendly, direct). If a word has no good ${label} equivalent, keep the English word.`,
  }
}

/** Strip anything that is not the translation (a model sometimes wraps it in quotes or a label). */
export function cleanTranslation(raw: string | null | undefined): string {
  let t = String(raw ?? '').trim()
  t = t.replace(/^(translation|translated text)\s*[:：-]\s*/i, '')
  if (/^["“«].*["”»]$/s.test(t)) t = t.slice(1, -1).trim()
  return t
}
