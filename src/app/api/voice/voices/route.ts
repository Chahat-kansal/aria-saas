export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withBusinessContext } from '@/lib/api/with-error-capture'
import { selectTts } from '@/lib/voice/select'
import { isVoiceLanguage, DEFAULT_VOICE_LANGUAGE } from '@/lib/voice/languages'
import { VoiceProviderError } from '@/lib/voice/types'

/**
 * VOICE-1 — GET /api/voice/voices?language=en-AU. Owner-authenticated. The voices the connected TTS
 * offers for a language (Deepgram: its two verified Australian Aura-2 voices; Azure / ElevenLabs:
 * their live voice lists). 404 no_provider when nothing speaks that language.
 */
export const GET = withBusinessContext('voice/voices', async (req: Request) => {
  const lang = new URL(req.url).searchParams.get('language')
  const language = isVoiceLanguage(lang) ? lang : DEFAULT_VOICE_LANGUAGE
  const tts = selectTts(process.env, language)
  if (!tts) return NextResponse.json({ error: 'no_provider', fallback: 'browser' }, { status: 404 })
  try {
    const voices = await tts.voices(language)
    return NextResponse.json({ provider: tts.id, language, voices: voices.slice(0, 60) })
  } catch (e) {
    return NextResponse.json({ error: 'provider_error', message: e instanceof VoiceProviderError ? e.message : 'Could not list voices' }, { status: 502 })
  }
})
