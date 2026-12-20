'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { getVoiceStatus, serverTtsFor, fetchServerSpeech } from '@/lib/voice/client'
import { readVoicePrefs, writeVoicePrefs, VOICE_PREFS_EVENT, type VoicePrefs } from '@/lib/voice/prefs'
import { VOICE_LANGUAGES } from '@/lib/voice/languages'
import type { VoiceStatus } from '@/lib/voice/status'
import type { VoiceOption, VoiceLanguage } from '@/lib/voice/types'

/**
 * VOICE-1 PHASE 2 — THE SMALL VOICE SETTINGS POPOVER ON ASK (voice · speed · dictation language).
 *
 * Renders NOTHING until /api/voice/status reports a connected provider — with no keys the Ask
 * toolbar is byte-for-byte what it was. When a provider is live it also switches the avatar's
 * read-aloud onto that provider (headTTSBridge.configureServerVoice), for the device's language;
 * the per-device mute still decides whether anything is spoken at all (the surface hands the
 * avatar '' when muted — this component does not touch that).
 */
export default function VoiceSettings() {
  const [status, setStatus] = useState<VoiceStatus | null>(null)
  const [prefs, setPrefs] = useState<VoicePrefs>(() => readVoicePrefs())
  const [open, setOpen] = useState(false)
  const [voices, setVoices] = useState<VoiceOption[] | null>(null)
  const [voicesNote, setVoicesNote] = useState<string | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    void getVoiceStatus().then(s => { if (!cancelled) setStatus(s) })
    const sync = () => setPrefs(readVoicePrefs())
    window.addEventListener(VOICE_PREFS_EVENT, sync)
    return () => { cancelled = true; window.removeEventListener(VOICE_PREFS_EVENT, sync) }
  }, [])

  // Server read-aloud on/off follows the provider status for THIS device's language. A generation
  // counter makes the LAST decision win even though the bridge import resolves asynchronously.
  const gen = useRef(0)
  useEffect(() => {
    const on = serverTtsFor(status, prefs.language)
    const my = ++gen.current
    void import('@/lib/aria/headTTSBridge').then(m => {
      if (gen.current !== my) return
      m.configureServerVoice(on ? { fetchAudio: (t: string) => fetchServerSpeech(t) } : null)
    }).catch(() => { /* bridge not loadable: browser voice stays */ })
  }, [status, prefs.language])
  useEffect(() => () => {
    const my = ++gen.current
    void import('@/lib/aria/headTTSBridge').then(m => { if (gen.current === my) m.configureServerVoice(null) }).catch(() => {})
  }, [])

  useEffect(() => {
    if (!open || !serverTtsFor(status, prefs.language)) { setVoices(null); return }
    let cancelled = false
    setVoicesNote(null)
    fetch('/api/voice/voices?language=' + encodeURIComponent(prefs.language), { credentials: 'same-origin' })
      .then(async r => {
        const j = await r.json().catch(() => ({})) as { voices?: VoiceOption[]; message?: string }
        if (cancelled) return
        if (!r.ok) { setVoices([]); setVoicesNote(j.message ?? 'Voices could not be listed.'); return }
        setVoices(j.voices ?? [])
      })
      .catch(() => { if (!cancelled) { setVoices([]); setVoicesNote('Voices could not be listed.') } })
    return () => { cancelled = true }
  }, [open, status, prefs.language])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])

  const update = useCallback((p: Partial<VoicePrefs>) => setPrefs(writeVoicePrefs(p)), [])

  if (!status?.serverVoice) return null

  const lang = status.languages.find(l => l.language === prefs.language)
  const label: React.CSSProperties = { display: 'block', fontSize: 11, opacity: 0.7, margin: '10px 0 4px' }
  const field: React.CSSProperties = { width: '100%', background: 'rgba(255,255,255,0.06)', color: 'inherit', border: '1px solid rgba(255,255,255,0.14)', borderRadius: 8, padding: '6px 8px', fontSize: 13 }

  return (
    <div ref={boxRef} style={{ position: 'relative', display: 'inline-block' }}>
      <button
        aria-label="Voice settings"
        aria-expanded={open}
        title="Voice, speed and dictation language"
        onClick={() => setOpen(o => !o)}
      >🎙️</button>
      {open && (
        <div
          role="dialog"
          aria-label="Voice settings"
          style={{
            position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 60, width: 260, padding: 12,
            borderRadius: 12, background: 'rgba(20,32,26,0.97)', border: '1px solid rgba(127,184,151,0.25)',
            boxShadow: '0 10px 30px rgba(0,0,0,0.35)', color: '#e8f1ec', textAlign: 'left', fontSize: 13,
          }}
        >
          <label style={{ ...label, marginTop: 0 }} htmlFor="aria-voice-lang">Dictation language</label>
          <select id="aria-voice-lang" style={field} value={prefs.language}
            onChange={e => update({ language: e.target.value as VoiceLanguage, voice: null })}>
            {VOICE_LANGUAGES.map(l => <option key={l.code} value={l.code}>{l.label}</option>)}
          </select>
          <div style={{ fontSize: 11, opacity: 0.6, marginTop: 4 }}>
            {lang?.stt ? 'Dictation: server' : 'Dictation: this browser'} · {lang?.tts ? 'Read-aloud: server' : 'Read-aloud: this browser'}
          </div>

          <label style={label} htmlFor="aria-voice-voice">Voice</label>
          {lang?.tts ? (
            <select id="aria-voice-voice" style={field} value={prefs.voice ?? ''}
              onChange={e => update({ voice: e.target.value || null })}>
              <option value="">Default</option>
              {(voices ?? []).map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
            </select>
          ) : (
            <div style={{ fontSize: 12, opacity: 0.7 }}>No connected voice speaks this language yet — this browser’s voice is used.</div>
          )}
          {voices === null && lang?.tts && <div style={{ fontSize: 11, opacity: 0.6, marginTop: 4 }}>Loading voices…</div>}
          {voicesNote && <div style={{ fontSize: 11, color: '#f3b8a8', marginTop: 4 }}>{voicesNote}</div>}

          <label style={label} htmlFor="aria-voice-speed">Speed · {prefs.speed.toFixed(2)}×</label>
          <input id="aria-voice-speed" type="range" min={0.7} max={1.5} step={0.05} value={prefs.speed}
            onChange={e => update({ speed: Number(e.target.value) })} style={{ width: '100%' }} />
          <div style={{ fontSize: 11, opacity: 0.6, marginTop: 6 }}>Saved on this device. Mute (🔊) still turns read-aloud off.</div>
        </div>
      )}
    </div>
  )
}
