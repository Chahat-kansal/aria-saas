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

/**
 * GAPS-1 (B5) — once the server voice has failed on this device it is not asked again for an hour, so
 * one bad provider costs one hiccup, not one per visit. Kept in localStorage; blocked storage → this page only.
 */
const DOWN_MS = 60 * 60_000
const downAt: Record<'stt' | 'tts', number> = { stt: 0, tts: 0 }
const downKey = (k: 'stt' | 'tts') => 'aria-voice-down-' + k
export function markServerVoiceDown(kind: 'stt' | 'tts', now = Date.now()): void {
  downAt[kind] = now
  try { window.localStorage.setItem(downKey(kind), String(now)) } catch { /* this page only */ }
}
export function markServerVoiceUp(kind: 'stt' | 'tts'): void {
  downAt[kind] = 0
  try { window.localStorage.removeItem(downKey(kind)) } catch { /* nothing kept */ }
}
export function serverVoiceDown(kind: 'stt' | 'tts', now = Date.now()): boolean {
  let at = downAt[kind]
  try { at = Math.max(at, Number(window.localStorage.getItem(downKey(kind))) || 0) } catch { /* this page only */ }
  return at > 0 && now - at < DOWN_MS
}

export function serverSttFor(s: VoiceStatus | null, lang: VoiceLanguage): boolean {
  // Down on this device → the browser's own recogniser, but only where the browser has one.
  if (serverVoiceDown('stt') && browserCanListen()) return false
  return !!s?.serverVoice && !!s.languages.find(l => l.language === lang)?.stt
}
export function serverTtsFor(s: VoiceStatus | null, lang: VoiceLanguage): boolean {
  if (serverVoiceDown('tts')) return false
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
    if (!r.ok) {
      // 429 / 413 / 400 are about this take, not the provider.
      if (r.status === 404 || r.status === 403 || r.status >= 500) markServerVoiceDown('stt')
      return { ok: false, fallback: true, reason: j.message ?? j.error ?? String(r.status) }
    }
    markServerVoiceUp('stt')
    return { ok: true, text: (j.text ?? '').trim() }
  } catch (e) {
    return { ok: false, fallback: true, reason: e instanceof Error ? e.message : 'network' }
  }
}

/** Fetch server TTS audio for text using this device's voice prefs. null → use the browser voice. */
export async function fetchServerSpeech(text: string, language?: VoiceLanguage): Promise<ArrayBuffer | null> {
  const p = readVoicePrefs()
  if (serverVoiceDown('tts')) return null
  try {
    const r = await fetch('/api/voice/tts', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, language: language ?? p.language, voice: p.voice, speed: p.speed }),
      // GAPS-1 — a provider that hangs is silence. After this the device's own voice reads it.
      signal: AbortSignal.timeout(12_000),
    })
    if (!r.ok) { if (r.status !== 429 && r.status !== 400) markServerVoiceDown('tts'); return null }
    const bytes = await r.arrayBuffer()
    if (bytes.byteLength === 0) { markServerVoiceDown('tts'); return null }
    return bytes
  } catch { markServerVoiceDown('tts'); return null }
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
