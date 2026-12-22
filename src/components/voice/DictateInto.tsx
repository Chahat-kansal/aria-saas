'use client'
import VoiceInput from '@/components/aria/VoiceInput'
import { appendDictation } from '@/lib/voice/dictation'

/**
 * PARITY-13 P2 (M7) — a mic for any Aria text field. The SAME VoiceInput the Ask composer uses (server
 * dictation when a voice provider is connected, the browser's own speech otherwise, nothing at all
 * where neither exists), with what was said APPENDED to the field. A 44px target for phones.
 */
export default function DictateInto({ value, onChange, disabled, label = 'Dictate into this field' }: {
  value: string
  onChange: (next: string) => void
  disabled?: boolean
  label?: string
}) {
  return (
    <span aria-label={label} title={label} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: 44, minHeight: 44, ['--voice-ink' as string]: 'currentColor', ['--voice-bg' as string]: 'transparent', ['--voice-line' as string]: 'transparent' }}>
      <VoiceInput onTranscript={t => onChange(appendDictation(value, t))} disabled={disabled} />
    </span>
  )
}
