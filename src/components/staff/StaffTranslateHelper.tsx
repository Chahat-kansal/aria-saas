'use client'
import DictateInto from '@/components/voice/DictateInto'
import { speakIn } from '@/lib/voice/speak-in'
import { useState } from 'react'
import { VOICE_LANGUAGES } from '@/lib/voice/languages'

/**
 * PARITY-13 P4 (M5) — "Translate for staff". Puts the message into the recipient's language (their
 * saved language, or one the owner picks) and shows it for the OWNER to read; "Add to message" keeps
 * the English and adds the translation under it. Nothing is sent from here. Allergen/dietary content
 * is refused by the route with its reason (RULE 6) and the refusal is shown as-is.
 */
export default function StaffTranslateHelper({ text, staffMemberId, onUse }: {
  text: string
  staffMemberId: string | null
  onUse: (next: string) => void
}) {
  const [language, setLanguage] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ translation: string; label: string; language: string } | null>(null)
  const [note, setNote] = useState<string | null>(null)

  const run = async () => {
    if (!text.trim()) { setNote('Write the message first.'); return }
    setBusy(true); setNote(null); setResult(null)
    try {
      const r = await fetch('/api/aria/translate', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, staff_member_id: staffMemberId || null, language: language || null }),
      })
      const j = await r.json().catch(() => ({})) as { translation?: string; language_label?: string; language?: string; error?: string; unchanged?: boolean }
      if (!r.ok || !j.translation) { setNote(j.error ?? 'The translation could not be made.'); return }
      if (j.unchanged) { setNote('That language is English — nothing to translate.'); return }
      setResult({ translation: j.translation, label: j.language_label ?? '', language: j.language ?? '' })
    } catch { setNote('The translation could not be made — check your connection.') } finally { setBusy(false) }
  }

  const field: React.CSSProperties = { background: 'var(--bg-surface, #0E1812)', border: '1px solid var(--divider, rgba(232,237,231,0.08))', color: 'var(--text-primary, #E8EDE7)', minHeight: 44 }
  return (
    <div className="space-y-2">
      <div className="flex gap-2 flex-wrap items-center">
        <DictateInto value={text} onChange={onUse} label="Say the message" />
        <select aria-label="Translate into" value={language} onChange={e => setLanguage(e.target.value)} className="px-3 py-2 rounded-lg text-sm" style={field}>
          <option value="" style={{ background: 'var(--team-field, #1a2420)' }}>{staffMemberId ? 'Their saved language' : 'Choose a language…'}</option>
          {VOICE_LANGUAGES.filter(l => l.code !== 'en-AU').map(l => <option key={l.code} value={l.code} style={{ background: 'var(--team-field, #1a2420)' }}>{l.label}</option>)}
        </select>
        <button type="button" onClick={run} disabled={busy} className="px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-50" style={{ ...field, color: 'var(--team-accent, #7FB897)' }}>
          {busy ? 'Translating…' : '🌐 Translate for staff'}
        </button>
      </div>
      {note && <p role="status" className="text-xs" style={{ color: 'var(--team-bad, #f3b8a8)' }}>{note}</p>}
      {result && (
        <div className="rounded-lg p-3 text-sm space-y-2" style={{ background: 'var(--team-accent-soft, rgba(127,184,151,0.08))', border: '1px solid var(--team-line, rgba(127,184,151,0.25))' }}>
          <div className="text-xs" style={{ opacity: 0.7 }}>{result.label} — check it reads right before you send. Nothing has been sent.</div>
          <div style={{ whiteSpace: 'pre-wrap' }} lang={result.language}>{result.translation}</div>
          {/* GAPS-1 (M5) — say it aloud to them, in their language. */}
          <button type="button" className="px-3 py-2 rounded-lg text-sm font-semibold" style={{ ...field, color: 'var(--team-accent, #7FB897)', marginRight: 8 }}
            onClick={async () => { setNote(null); if (!(await speakIn(result.translation, result.language))) setNote('This phone has no ' + result.label + ' voice. Add one in its speech settings, or connect a voice in Settings.') }}>🔊 Say it</button>
          <button type="button" onClick={() => { onUse(text.trimEnd() + '\n\n— ' + result.label + ' —\n' + result.translation); setResult(null) }}
            className="px-3 py-2 rounded-lg text-sm font-semibold" style={{ ...field, color: 'var(--team-accent, #7FB897)' }}>Add to message</button>
        </div>
      )}
    </div>
  )
}
