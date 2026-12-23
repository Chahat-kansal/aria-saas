/** TEAM-2 — the languages a chat message can be put into. The voice list first, then more that Australian kitchens and shops speak. Client-safe. */
import { VOICE_LANGUAGES } from '@/lib/voice/languages'

export const CHAT_LANGUAGES: ReadonlyArray<{ code: string; label: string }> = [
  ...VOICE_LANGUAGES.map(l => ({ code: l.code as string, label: l.code === 'en-AU' ? 'English' : l.label })),
  { code: 'ne', label: 'Nepali' }, { code: 'ur', label: 'Urdu' }, { code: 'si', label: 'Sinhala' }, { code: 'th', label: 'Thai' }, { code: 'id', label: 'Indonesian' }, { code: 'tl', label: 'Filipino' }, { code: 'ja', label: 'Japanese' },
  { code: 'es', label: 'Spanish' }, { code: 'pt', label: 'Portuguese' }, { code: 'it', label: 'Italian' }, { code: 'fr', label: 'French' }, { code: 'el', label: 'Greek' }, { code: 'tr', label: 'Turkish' },
]
export const chatLanguage = (code: unknown) => CHAT_LANGUAGES.find(l => l.code === code) ?? null
