import { cleanForSpeech } from '@/lib/aria/headTTSBridge'

/**
 * VOICE-1 — the text a server voice is handed. Uses the avatar bridge's OWN cleaner (one copy, not
 * two), then caps at 2,000 characters on a sentence boundary — Deepgram's documented per-request
 * limit (413 beyond), the tightest of the three providers. The browser path already caps at 150
 * words for the same reason: long answers are read in part, the full text stays on screen.
 */
export const SPEAK_MAX_CHARS = 2000

export function speakableText(raw: string): string {
  const clean = cleanForSpeech(raw ?? '')
  if (clean.length <= SPEAK_MAX_CHARS) return clean
  const cut = clean.slice(0, SPEAK_MAX_CHARS)
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '))
  return (end > SPEAK_MAX_CHARS * 0.5 ? cut.slice(0, end + 1) : cut.slice(0, SPEAK_MAX_CHARS - 1) + '…').trim()
}
