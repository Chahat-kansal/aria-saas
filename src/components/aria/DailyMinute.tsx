'use client'
import { useEffect, useRef, useState } from 'react'
import { fetchServerSpeech, getVoiceStatus, serverTtsFor } from '@/lib/voice/client'
import { readVoicePrefs } from '@/lib/voice/prefs'
import { bcp47 } from '@/lib/voice/languages'

/** GAPS-1 (#42) — "Play today's minute": Aria reads the day's few facts aloud, and shows the same words. Uses the
 *  connected voice when there is one, else the phone's own. Nothing plays until it is tapped. */
export default function DailyMinute({ light = false, closedAt }: { light?: boolean; /** MS-WATCH — the minute of the day that was closed then, not this morning's. */ closedAt?: string }) {
  const [lines, setLines] = useState<string[] | null>(null)
  const [state, setState] = useState<'idle' | 'loading' | 'playing'>('idle')
  const [note, setNote] = useState<string | null>(null)
  const audio = useRef<HTMLAudioElement | null>(null)
  const run = useRef(0)
  const stop = () => { run.current++; audio.current?.pause(); audio.current = null; try { window.speechSynthesis?.cancel() } catch { /* none */ } setState('idle') }
  useEffect(() => () => { run.current++; audio.current?.pause(); try { window.speechSynthesis?.cancel() } catch { /* none */ } }, [])

  const play = async () => {
    const my = ++run.current
    setNote(null); setState('loading')
    const lang = readVoicePrefs().language
    // Phones allow speech only from the tap itself, and the words arrive later: this unlocks it now.
    try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; window.speechSynthesis?.speak(u) } catch { /* no device voice */ }
    let words = lines
    if (!words) {
      const j = await fetch('/api/aria/episode' + (closedAt ? '?close=' + encodeURIComponent(closedAt) : '')).then(r => (r.ok ? r.json() : null)).catch(() => null) as { lines?: string[] } | null
      if (my !== run.current) return
      if (!j?.lines?.length) { setState('idle'); setNote('Today’s minute couldn’t be read just now. Try again.'); return }
      words = j.lines; setLines(words)
    }
    const text = words.join(' ')
    if (serverTtsFor(await getVoiceStatus(), lang)) {
      const bytes = await fetchServerSpeech(text, lang)
      if (my !== run.current) return
      if (bytes) {
        const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' })); const a = new Audio(url); audio.current = a
        const end = () => { URL.revokeObjectURL(url); if (my === run.current) setState('idle') }
        a.onended = end; a.onerror = end
        if (await a.play().then(() => true, () => false)) { setState('playing'); return }
        URL.revokeObjectURL(url)
      }
    }
    if (my !== run.current) return
    if (!('speechSynthesis' in window)) { setState('idle'); setNote('This browser can’t read aloud. The words are below.'); return }
    window.speechSynthesis.cancel()
    const u = new SpeechSynthesisUtterance(text)
    u.lang = bcp47(lang); u.onend = () => { if (my === run.current) setState('idle') }; u.onerror = () => { if (my === run.current) { setState('idle'); setNote('Your phone didn’t allow sound. The words are below.') } }
    window.speechSynthesis.speak(u); setState('playing')
  }
  const line = light ? '#D9D9D9' : 'var(--divider, rgba(232,237,231,.16))'
  return (
    <section aria-label="Today’s minute">
      <button type="button" onClick={() => (state === 'idle' ? void play() : stop())}
        style={{ minHeight: 44, padding: '0 16px', borderRadius: 999, border: '1px solid ' + line, background: 'transparent', color: 'inherit', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
        {state === 'idle' ? '▶ Play today’s minute' : state === 'loading' ? 'Getting it ready…' : '■ Stop'}
      </button>
      {note && <p role="status" style={{ margin: '8px 0 0', fontSize: 13.5 }}>{note}</p>}
      {lines && <p style={{ margin: '10px 0 0', fontSize: 14, lineHeight: 1.6 }}>{lines.join(' ')}</p>}
    </section>
  )
}
