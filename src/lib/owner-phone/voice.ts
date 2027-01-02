'use client'
/**
 * ARIA-PHONE-8 — her voice and her ears. Inside the Android app the phone's own; otherwise the voice service if one is connected, and the
 * browser's own when it is not. She never listens while she speaks, or she would answer herself.
 */
import { fetchServerSpeech, getVoiceStatus, serverTtsFor } from '@/lib/voice/client'
import { readVoicePrefs } from '@/lib/voice/prefs'
import { speakableText } from '@/lib/voice/speakable'
import { isNative, native } from './native'
import { canListen, listen } from './phone-tools'

let playing: HTMLAudioElement | null = null, turn = 0
/** Stop talking, now. */
export function hush() { turn++; if (playing) { playing.pause(); playing = null } if (isNative()) void native('hush'); try { window.speechSynthesis?.cancel() } catch { /* none */ } }
/** The first few sentences: what is long is on the screen. */
export function spoken(text: string, most = 320): string {
  const t = speakableText(text).replace(/\s+/g, ' ').trim(); if (t.length <= most) return t
  const cut = t.slice(0, most), at = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '))
  return at > 60 ? cut.slice(0, at + 1) : cut.slice(0, cut.lastIndexOf(' ')) + '.'
}
/** Resolves when she has finished, or was hushed. False: this phone made no sound, so what she said must be read. */
export async function speak(text: string, voiceNative: boolean): Promise<boolean> {
  hush(); const me = turn, t = spoken(text)
  if (!t) return true
  const lang = readVoicePrefs().language
  const st = await getVoiceStatus(); if (me !== turn) return true
  if (serverTtsFor(st, lang)) {
    const bytes = await fetchServerSpeech(t); if (me !== turn) return true
    if (bytes) {
      const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' })), a = new Audio(url); playing = a
      const ok = await new Promise<boolean>(r => { a.onended = a.onpause = () => r(true); a.onerror = () => r(false); a.play().catch(() => r(false)) })
      URL.revokeObjectURL(url); if (playing === a) playing = null
      if (ok) return true
    }
  }
  if (isNative()) return voiceNative ? (await native<boolean>('speak', { text: t, rate: readVoicePrefs().speed }, 60_000)) === true : false
  const s = window.speechSynthesis; if (!s) return false
  return new Promise<boolean>(r => {
    const u = new SpeechSynthesisUtterance(t), v = s.getVoices().find(x => /en[-_]AU/i.test(x.lang)) ?? s.getVoices().find(x => /^en/i.test(x.lang))
    if (v) u.voice = v; u.lang = v?.lang ?? 'en-AU'; u.rate = readVoicePrefs().speed
    // some browsers lose the end of it: after twice as long as it should take, it is over
    const over = window.setTimeout(() => r(true), 2500 + t.length * 130)
    u.onend = () => { window.clearTimeout(over); r(true) }; u.onerror = e => { window.clearTimeout(over); r(e.error === 'canceled' || e.error === 'interrupted') }
    s.speak(u)
  })
}
/** Listen once. `part` gets the words as they come. Null: nothing was said. */
export function hear(voiceNative: boolean, system: boolean, part: (t: string) => void): { text: Promise<string | null>; stop: () => void } {
  if (!isNative() || !voiceNative) return listen(system, part)
  const on = (e: Event) => part(String((e as CustomEvent<string>).detail ?? '')); window.addEventListener('aria-part', on)
  const text = native<string>('hear', null, 60_000).then(t => t || null).finally(() => window.removeEventListener('aria-part', on))
  return { text, stop: () => { void native('hearStop') } }
}
export const canHear = (system: boolean) => canListen(system)
