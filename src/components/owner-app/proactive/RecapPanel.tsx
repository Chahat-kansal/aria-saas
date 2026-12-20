'use client'
import { useEffect, useRef, useState } from 'react'
import { INK, SUBTEXT, BORDER } from '@/app/owner/theme'

/**
 * PARITY-12 P5 — the weekly recap: the text always, and a Listen button only when a TTS provider is connected
 * (the same owner read-aloud route Ask uses). No provider → the text is the recap, said plainly.
 */
interface Recap { text: string; period: { start: string; end: string }; audio: { available: boolean; provider: string | null } }

export function RecapPanel() {
  const [r, setR] = useState<Recap | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  useEffect(() => {
    fetch('/api/owner/recap').then(async x => { if (!x.ok) throw new Error(); setR(await x.json()) }).catch(() => setErr('Could not build your recap right now.'))
    return () => { audioRef.current?.pause() }
  }, [])

  async function listen() {
    if (!r) return
    if (playing) { audioRef.current?.pause(); setPlaying(false); return }
    setPlaying(true)
    const res = await fetch('/api/voice/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: r.text, language: 'en-AU' }) })
    if (!res.ok) { setPlaying(false); setErr('Audio is not available right now — the recap is below.'); return }
    const url = URL.createObjectURL(await res.blob())
    const a = new Audio(url)
    audioRef.current = a
    a.onended = () => { setPlaying(false); URL.revokeObjectURL(url) }
    await a.play().catch(() => setPlaying(false))
  }

  return (
    <section id="recap" style={{ marginTop: 28 }}>
      <div style={{ fontWeight: 700, fontSize: 18, color: INK }}>Your week</div>
      {err && <div role="status" style={{ fontSize: 13, color: SUBTEXT, marginTop: 4 }}>{err}</div>}
      {r && (
        <div style={{ marginTop: 8, padding: 12, borderRadius: 10, background: '#fff', border: '1px solid ' + BORDER }}>
          <div style={{ fontSize: 12, color: SUBTEXT }}>{r.period.start} – {r.period.end}</div>
          <p style={{ fontSize: 15, color: INK, lineHeight: 1.55, margin: '6px 0 0' }}>{r.text}</p>
          {r.audio.available
            ? <button onClick={listen} style={{ marginTop: 10, minHeight: 44, padding: '0 16px', borderRadius: 10, border: 'none', background: INK, color: '#fff', fontWeight: 600 }}>{playing ? 'Stop' : '▶ Listen'}</button>
            : <div style={{ fontSize: 12, color: SUBTEXT, marginTop: 8 }}>Connect a voice provider (Deepgram, Azure or ElevenLabs) to hear this read aloud.</div>}
        </div>
      )}
    </section>
  )
}
