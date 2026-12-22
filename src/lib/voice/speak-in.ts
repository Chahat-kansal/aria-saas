import { fetchServerSpeech, getVoiceStatus, serverTtsFor } from './client'
import { bcp47, isVoiceLanguage } from './languages'

/** GAPS-1 (M5) — read words aloud in a given language: the connected voice if it speaks it, else a voice this device
 *  really has for it. False when neither does: an English voice reading Punjabi is noise, not a translation. */
export async function speakIn(text: string, language: string): Promise<boolean> {
  if (typeof window === 'undefined' || !isVoiceLanguage(language)) return false
  if (serverTtsFor(await getVoiceStatus(), language)) {
    const bytes = await fetchServerSpeech(text, language)
    if (bytes) {
      const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' })), a = new Audio(url)
      a.onended = () => URL.revokeObjectURL(url)
      if (await a.play().then(() => true, () => false)) return true
    }
  }
  if (!('speechSynthesis' in window)) return false
  const tag = bcp47(language), voice = window.speechSynthesis.getVoices().find(v => v.lang.toLowerCase().startsWith(tag.slice(0, 2).toLowerCase()))
  if (!voice) return false
  const u = new SpeechSynthesisUtterance(text)
  u.voice = voice; u.lang = voice.lang
  window.speechSynthesis.cancel(); window.speechSynthesis.speak(u)
  return true
}
