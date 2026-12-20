import { VOICE_LANGUAGES, isVoiceLanguage } from '@/lib/voice/languages'
import type { VoiceLanguage } from '@/lib/voice/types'

/**
 * PARITY-13 P4 (M6) — ARIA ANSWERS IN THE OWNER'S LANGUAGE. Decided in CODE from the question itself,
 * not guessed by the model: the writing system of the owner's own words names the language. A
 * dictated question in Hindi arrives in Devanagari, so voice and typing take the same path.
 *
 * Languages are VOICE-1's list (lib/voice/languages.ts) — one list, not a second copy. English is the
 * default and adds nothing to the prompt. Romanised Hindi/Punjabi ("kal kitna bika?") is Latin script
 * and is NOT detected — an honest limit, recorded in the run log, rather than a guess.
 */

const SCRIPTS: Array<{ re: RegExp; lang: VoiceLanguage }> = [
  { re: /[\u0A00-\u0A7F]/g, lang: 'pa' },          // Gurmukhi
  { re: /[\u0900-\u097F]/g, lang: 'hi' },          // Devanagari
  { re: /[\uAC00-\uD7AF\u1100-\u11FF]/g, lang: 'ko' }, // Hangul
  { re: /[\u0600-\u06FF\u0750-\u077F]/g, lang: 'ar' }, // Arabic
  { re: /[\u4E00-\u9FFF\u3400-\u4DBF]/g, lang: 'zh' }, // Han
]
/** Vietnamese uses Latin letters with its own tone marks; two or more of them is a clear signal. */
const VI_RE = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/gi

export function detectReplyLanguage(text: string | null | undefined): VoiceLanguage | null {
  const t = String(text ?? '')
  const letters = (t.match(/\p{L}/gu) ?? []).length
  if (letters === 0) return null
  let best: { lang: VoiceLanguage; n: number } | null = null
  for (const s of SCRIPTS) {
    const n = (t.match(s.re) ?? []).length
    if (n > 0 && (!best || n > best.n)) best = { lang: s.lang, n }
  }
  // A product name in another script inside an English sentence is not a language switch: the
  // script must be at least a third of the letters.
  if (best && best.n / letters >= 0.34) return best.lang
  if ((t.match(VI_RE) ?? []).length >= 2) return 'vi'
  return null
}

export function languageLabel(lang: VoiceLanguage): string {
  return VOICE_LANGUAGES.find(l => l.code === lang)?.label ?? 'English'
}

/** Normalise a stored/selected language ('hi', 'Hindi', 'hi-IN') to VOICE-1's codes. Null if unknown. */
export function normaliseLanguage(v: unknown): VoiceLanguage | null {
  if (typeof v !== 'string') return null
  const s = v.trim()
  if (!s) return null
  if (isVoiceLanguage(s)) return s
  const lower = s.toLowerCase()
  const hit = VOICE_LANGUAGES.find(l => l.bcp47.toLowerCase() === lower || l.label.toLowerCase() === lower || l.label.toLowerCase().startsWith(lower + ' ') || l.code === lower.split('-')[0])
  return hit ? hit.code : null
}

/**
 * The fact appended to the answering prompt. Empty for English. The model is TOLD the language (the
 * missing fact, RULE 19) rather than left to notice it; figures stay exactly as the data has them.
 */
export function replyLanguageFact(message: string | null | undefined): string {
  const lang = detectReplyLanguage(message)
  if (!lang || lang === 'en-AU') return ''
  const label = languageLabel(lang)
  return `\n\nOWNER'S LANGUAGE (detected in code from the question's script): ${label}. The owner wrote this question in ${label}, so write the whole reply in ${label}. Numbers, dollar amounts, dates, product and staff names stay exactly as they appear in the data. Allergen and dietary information is not something you answer on any surface; it comes from the owner's structured product fields.`
}
