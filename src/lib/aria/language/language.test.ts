import { describe, it, expect, vi, beforeEach } from 'vitest'
import { detectReplyLanguage, replyLanguageFact, normaliseLanguage } from './reply-language'
import { hasAllergenContent, cleanTranslation } from './staff-translate'
import { spokenToRequest } from '@/lib/voice/spoken-request'
import { detectArtifactRequest } from '@/lib/artifacts/kinds'

describe('PARITY-13 P4 (M6) — the reply follows the owner’s language', () => {
  it('detects the language from the question’s own script', () => {
    expect(detectReplyLanguage('कल कितनी बिक्री हुई?')).toBe('hi')
    expect(detectReplyLanguage('ਕੱਲ੍ਹ ਕਿੰਨੀ ਵਿਕਰੀ ਹੋਈ?')).toBe('pa')
    expect(detectReplyLanguage('昨天卖了多少？')).toBe('zh')
    expect(detectReplyLanguage('어제 매출이 얼마야?')).toBe('ko')
    expect(detectReplyLanguage('كم كانت المبيعات أمس؟')).toBe('ar')
    expect(detectReplyLanguage('Hôm qua bán được bao nhiêu?')).toBe('vi')
  })
  it('English stays English; one foreign product name does not switch it', () => {
    expect(detectReplyLanguage('How much did we take yesterday?')).toBeNull()
    expect(detectReplyLanguage('How many 抹茶 lattes did we sell yesterday at the cafe?')).toBeNull()
    expect(detectReplyLanguage('')).toBeNull()
    expect(replyLanguageFact('How much did we take yesterday?')).toBe('')
  })
  it('the prompt is told the language, and figures stay as the data has them', () => {
    const f = replyLanguageFact('कल कितनी बिक्री हुई?')
    expect(f).toContain('write the whole reply in Hindi')
    expect(f).toContain('dollar amounts')
  })
  it('both answering lanes append the fact', async () => {
    const { readFileSync } = await import('node:fs')
    expect(readFileSync('src/lib/aria/ask/strategies/main.ts', 'utf8')).toContain('systemPrompt += replyLanguageFact(message)')
    expect(readFileSync('src/lib/aria/ask/strategies/general.ts', 'utf8')).toContain('+ replyLanguageFact(message)')
  })
  it('normalises stored languages', () => {
    expect(normaliseLanguage('hi')).toBe('hi')
    expect(normaliseLanguage('Hindi')).toBe('hi')
    expect(normaliseLanguage('pa-IN')).toBe('pa')
    expect(normaliseLanguage('Klingon')).toBeNull()
    expect(normaliseLanguage(null)).toBeNull()
  })
})

describe('PARITY-13 P4 (M4) — voice → artifact', () => {
  it('spoken filler is cleaned and a spoken poster becomes a printable poster artifact', () => {
    const r = spokenToRequest("Um, okay Aria, make a poster for Friday's special")
    expect(r).toBe("Make a printable poster for Friday's special")
    expect(detectArtifactRequest(r)).toMatchObject({ kind: 'image', layout: 'poster' })
    // the raw transcript would NOT have reached the artifact maker
    expect(detectArtifactRequest("Um, okay Aria, make a poster for Friday's special")).toBeNull()
  })
  it('a spoken specials board / menu reaches the artifact maker too', () => {
    expect(detectArtifactRequest(spokenToRequest('uh hey Aria make me a specials board for Friday'))).toMatchObject({ kind: 'menu' })
  })
  it('an image request keeps the image path; a question stays a question', () => {
    expect(spokenToRequest('make a poster image of a latte')).toBe('Make a poster image of a latte')
    expect(spokenToRequest('so how much did we take today')).toBe('How much did we take today')
    expect(spokenToRequest('   ')).toBe('')
  })
})

describe('PARITY-13 P4 (M5) — staff translation', () => {
  it('allergen / dietary content is refused, ordinary notes are not', () => {
    expect(hasAllergenContent('Table 4 has a peanut allergy')).toBe(true)
    expect(hasAllergenContent('The new bread is gluten-free')).toBe(true)
    expect(hasAllergenContent('Your shift on Friday starts at 7am, please bring your apron')).toBe(false)
  })
  it('strips wrappers a model adds', () => {
    expect(cleanTranslation('Translation: "नमस्ते"')).toBe('नमस्ते')
    expect(cleanTranslation('  नमस्ते  ')).toBe('नमस्ते')
  })
})

// ── the route, with the model and the database mocked ────────────────────────────────────────────
const h = vi.hoisted(() => ({ calls: 0, staff: null as Record<string, unknown> | null, raw: 'आपकी शिफ्ट शुक्रवार सुबह 7 बजे है' }))
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_n: string, f: unknown) => f,
  withBusinessContext: (_n: string, f: (req: Request, c: unknown, x: unknown) => Promise<Response>) =>
    (req: Request, c: unknown) => f(req, c, { supabase: {}, userId: 'u1', businessId: 'b1' }),
}))
vi.mock('@/lib/ai/gateway', () => ({ callModel: async () => { h.calls++; return { ok: true, raw: h.raw, cost_cents: 0 } } }))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: () => { const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: h.staff, error: null }) }; return q } },
}))

describe('POST /api/aria/translate', () => {
  beforeEach(() => { h.calls = 0; h.staff = null })
  const post = async (body: unknown) => {
    const { POST } = await import('@/app/api/aria/translate/route')
    return (POST as unknown as (r: Request, c: unknown) => Promise<Response>)(new Request('http://x/api/aria/translate', { method: 'POST', body: JSON.stringify(body) }), {})
  }
  it('translates into the chosen language with the cheap model', async () => {
    const r = await post({ text: 'Your shift is Friday 7am', language: 'hi' })
    expect(r.status).toBe(200)
    expect(await r.json()).toMatchObject({ translation: h.raw, language: 'hi', language_label: 'Hindi' })
    expect(h.calls).toBe(1)
  })
  it('uses the staff member’s saved language', async () => {
    h.staff = { id: 's', first_name: 'Raj', preferred_language: 'Punjabi' }
    const r = await post({ text: 'See you Friday', staff_member_id: '11111111-1111-4111-8111-111111111111' })
    expect((await r.json()).language).toBe('pa')
  })
  it('no language → 400 naming the person; the model is never called', async () => {
    h.staff = { id: 's', first_name: 'Raj', preferred_language: null }
    const r = await post({ text: 'See you Friday', staff_member_id: '11111111-1111-4111-8111-111111111111' })
    expect(r.status).toBe(400)
    expect((await r.json()).error).toContain('Raj has no language set')
    expect(h.calls).toBe(0)
  })
  it('allergen content → 422 and the model is NEVER called', async () => {
    const r = await post({ text: 'Table 4 has a severe nut allergy', language: 'hi' })
    expect(r.status).toBe(422)
    expect((await r.json()).refused).toBe('allergen')
    expect(h.calls).toBe(0)
  })
})
