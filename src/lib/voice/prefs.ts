import type { VoiceLanguage } from './types'
import { DEFAULT_VOICE_LANGUAGE, isVoiceLanguage } from './languages'

/**
 * VOICE-1 PHASE 2 — VOICE, SPEED AND DICTATION LANGUAGE, PER DEVICE.
 *
 * Same reasoning as the read-aloud mute (avatar-mute.ts): "the kitchen tablet dictates in Hindi" is
 * a fact about the device, not the account. Every storage touch is wrapped — private mode and a full
 * quota throw — and an unreadable value falls back to the defaults (en-AU, provider's default voice,
 * normal speed), which is exactly today's behaviour.
 */
export const VOICE_PREFS_KEY = 'aria.voice.prefs'
export const VOICE_PREFS_EVENT = 'aria:voice-prefs'

export interface VoicePrefs {
  language: VoiceLanguage
  /** Provider voice id, or null for the provider's default. */
  voice: string | null
  /** 0.7–1.5. */
  speed: number
}

export const DEFAULT_VOICE_PREFS: VoicePrefs = { language: DEFAULT_VOICE_LANGUAGE, voice: null, speed: 1 }

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>
function store(s?: StorageLike | null): StorageLike | null {
  if (s) return s
  try { return typeof window !== 'undefined' ? window.localStorage : null } catch { return null }
}

export function normalisePrefs(v: unknown): VoicePrefs {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const sp = Number(o.speed)
  return {
    language: isVoiceLanguage(o.language) ? o.language : DEFAULT_VOICE_LANGUAGE,
    voice: typeof o.voice === 'string' && o.voice.length > 0 && o.voice.length <= 80 ? o.voice : null,
    speed: Number.isFinite(sp) ? Math.min(1.5, Math.max(0.7, Math.round(sp * 100) / 100)) : 1,
  }
}

export function readVoicePrefs(s?: StorageLike | null): VoicePrefs {
  try {
    const raw = store(s)?.getItem(VOICE_PREFS_KEY)
    return raw ? normalisePrefs(JSON.parse(raw)) : { ...DEFAULT_VOICE_PREFS }
  } catch { return { ...DEFAULT_VOICE_PREFS } }
}

export function writeVoicePrefs(p: Partial<VoicePrefs>, s?: StorageLike | null): VoicePrefs {
  const next = normalisePrefs({ ...readVoicePrefs(s), ...p })
  try { store(s)?.setItem(VOICE_PREFS_KEY, JSON.stringify(next)) } catch { /* still applies this visit */ }
  try { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(VOICE_PREFS_EVENT, { detail: next })) } catch { /* no window */ }
  return next
}
