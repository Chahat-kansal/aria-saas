import type { VoiceLanguage } from './types'
import type { VoiceStatus } from './status'
import { readVoicePrefs } from './prefs'

/**
 * VOICE-1 PHASE 2 — the browser side of the speech layer.
 *
 * Every function here has a "no server voice" answer that is TODAY'S behaviour: no provider → the
 * browser's own recogniser / speechSynthesis. A server failure mid-session falls back the same way,
 * so a broken key never leaves the owner with a dead mic.
 */

let statusPromise: Promise<VoiceStatus | null> | null = null

/** The voice status, fetched once per page. Any failure (401, offline) → null → browser speech. */
export function getVoiceStatus(): Promise<VoiceStatus | null> {
  if (!statusPromise) {
    statusPromise = fetch('/api/voice/status', { credentials: 'same-origin' })
      .then(r => (r.ok ? (r.json() as Promise<VoiceStatus>) : null))
      .catch(() => null)
  }
  return statusPromise
}

/** For tests and for the settings card after a test run. */
export function resetVoiceStatus(): void { statusPromise = null }

export function serverSttFor(s: VoiceStatus | null, lang: VoiceLanguage): boolean {
  return !!s?.serverVoice && !!s.languages.find(l => l.language === lang)?.stt
}
export function serverTtsFor(s: VoiceStatus | null, lang: VoiceLanguage): boolean {
  return !!s?.serverVoice && !!s.languages.find(l => l.language === lang)?.tts
}

export type TranscribeOutcome =
  | { ok: true; text: string }
  | { ok: false; fallback: true; reason: string }

/** Send one WAV take to the server. 404 no_provider / 5xx → fall back to the browser recogniser. */
export async function transcribeOnServer(wav: Blob, language: VoiceLanguage): Promise<TranscribeOutcome> {
  const fd = new FormData()
  fd.append('audio', wav, 'take.wav')
  fd.append('language', language)
  try {
    const r = await fetch('/api/voice/stt', { method: 'POST', body: fd, credentials: 'same-origin' })
    const j = await r.json().catch(() => ({})) as { text?: string; message?: string; error?: string }
    if (!r.ok) return { ok: false, fallback: true, reason: j.message ?? j.error ?? String(r.status) }
    return { ok: true, text: (j.text ?? '').trim() }
  } catch (e) {
    return { ok: false, fallback: true, reason: e instanceof Error ? e.message : 'network' }
  }
}

/** Fetch server TTS audio for text using this device's voice prefs. null → use the browser voice. */
export async function fetchServerSpeech(text: string, language?: VoiceLanguage): Promise<ArrayBuffer | null> {
  const p = readVoicePrefs()
  try {
    const r = await fetch('/api/voice/tts', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, language: language ?? p.language, voice: p.voice, speed: p.speed }),
    })
    if (!r.ok) return null
    return await r.arrayBuffer()
  } catch { return null }
}

/** Browser one-shot recognition (today's path), as a promise. '' when nothing was heard. */
export function browserListenOnce(lang: string): Promise<string | null> {
  return new Promise(resolve => {
    const w = window as unknown as Record<string, unknown>
    const Ctor = (w['SpeechRecognition'] ?? w['webkitSpeechRecognition']) as (new () => {
      lang: string; continuous: boolean; interimResults: boolean
      onresult: ((e: { results: { [k: number]: { [k: number]: { transcript: string } } } }) => void) | null
      onend: (() => void) | null; onerror: (() => void) | null; start(): void
    }) | undefined
    if (!Ctor) return resolve(null)
    const r = new Ctor()
    let heard = ''
    r.lang = lang; r.continuous = false; r.interimResults = false
    r.onresult = e => { heard = e.results[0]?.[0]?.transcript ?? '' }
    r.onend = () => resolve(heard.trim())
    r.onerror = () => resolve('')
    try { r.start() } catch { resolve(null) }
  })
}

export function browserCanListen(): boolean {
  if (typeof window === 'undefined') return false
  const w = window as unknown as Record<string, unknown>
  return 'SpeechRecognition' in w || 'webkitSpeechRecognition' in w
}
