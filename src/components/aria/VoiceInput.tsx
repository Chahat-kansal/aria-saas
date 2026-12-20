'use client'
import { useState, useRef, useCallback, useEffect } from 'react'
import { getVoiceStatus, serverSttFor, transcribeOnServer } from '@/lib/voice/client'
import { readVoicePrefs, VOICE_PREFS_EVENT } from '@/lib/voice/prefs'
import { bcp47 } from '@/lib/voice/languages'
import type { Take } from '@/lib/voice/recorder'
import type { VoiceLanguage } from '@/lib/voice/types'

interface Props {
  onTranscript: (text: string) => void
  disabled?: boolean
}

interface SpeechRecognitionInstance {
  continuous: boolean
  interimResults: boolean
  lang: string
  onresult: ((e: { results: { [k: number]: { [k: number]: { transcript: string } } } }) => void) | null
  onend: (() => void) | null
  onerror: (() => void) | null
  start(): void
  stop(): void
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance

export default function VoiceInput({ onTranscript, disabled }: Props) {
  const [listening, setListening] = useState(false)
  const [supported] = useState(() => {
    if (typeof window === 'undefined') return false
    const w = window as unknown as Record<string, unknown>
    return 'SpeechRecognition' in w || 'webkitSpeechRecognition' in w
  })
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null)

  // VOICE-1 PHASE 2 — SERVER DICTATION, when a speech provider is connected for this device's
  // dictation language. It records one 16 kHz WAV take (ends on a pause, or on a second tap) and
  // sends it to /api/voice/stt, so the mic works in every browser — Firefox included — and copes
  // with a noisy kitchen. With no provider connected `server` stays false and everything below
  // this block is exactly the browser path it always was.
  const [language, setLanguage] = useState<VoiceLanguage>('en-AU')
  const [server, setServer] = useState(false)
  const [serverNote, setServerNote] = useState<string | null>(null)
  const [transcribing, setTranscribing] = useState(false)
  const takeRef = useRef<Take | null>(null)
  useEffect(() => {
    let cancelled = false
    const sync = () => {
      const lang = readVoicePrefs().language
      setLanguage(lang)
      void getVoiceStatus().then(s => { if (!cancelled) setServer(serverSttFor(s, lang)) })
    }
    sync()
    window.addEventListener(VOICE_PREFS_EVENT, sync)
    return () => { cancelled = true; window.removeEventListener(VOICE_PREFS_EVENT, sync); takeRef.current?.cancel() }
  }, [])

  const finishTake = useCallback(async (take: Take, wavPromise: Promise<Blob | null>) => {
    const wav = await wavPromise
    if (takeRef.current === take) takeRef.current = null
    setListening(false)
    if (!wav) return
    setTranscribing(true)
    const out = await transcribeOnServer(wav, language)
    setTranscribing(false)
    if (out.ok) {
      setServerNote(null)
      if (out.text) onTranscript(out.text)
      return
    }
    // The server path failed (key revoked, provider down): fall back to the browser's own
    // recogniser for the rest of this visit, and say so on the button rather than failing silently.
    setServer(false)
    setServerNote('Server dictation is unavailable (' + out.reason + ') — using this browser’s dictation instead.')
  }, [language, onTranscript])

  const toggleServer = useCallback(async () => {
    if (takeRef.current) {
      const take = takeRef.current
      void finishTake(take, take.stop())
      return
    }
    try {
      const { startTake } = await import('@/lib/voice/recorder')
      const take = await startTake({ autoStop: true })
      takeRef.current = take
      setListening(true)
      void finishTake(take, take.ended)
    } catch {
      setListening(false)
      setServerNote('Microphone not available — check the browser’s microphone permission.')
    }
  }, [finishTake])

  const toggle = useCallback(() => {
    if (server) { void toggleServer(); return }
    if (!supported) return

    if (listening) {
      recognitionRef.current?.stop()
      setListening(false)
      return
    }

    const w = window as unknown as Record<string, unknown>
    const SpeechRecognitionAPI = (w['SpeechRecognition'] ?? w['webkitSpeechRecognition']) as SpeechRecognitionCtor | undefined
    if (!SpeechRecognitionAPI) return

    const recognition = new SpeechRecognitionAPI()
    recognition.continuous = false
    recognition.interimResults = false
    recognition.lang = bcp47(language)

    recognition.onresult = (e) => {
      const transcript = e.results[0]?.[0]?.transcript ?? ''
      if (transcript.trim()) onTranscript(transcript.trim())
    }
    recognition.onend = () => setListening(false)
    recognition.onerror = () => setListening(false)

    recognitionRef.current = recognition
    recognition.start()
    setListening(true)
  }, [listening, supported, onTranscript, server, toggleServer, language])

  if (!supported && !server) return null

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={disabled || transcribing}
      aria-busy={transcribing}
      title={serverNote ?? (transcribing ? 'Writing down what you said…' : listening ? 'Stop listening' : 'Speak your question')}
      className="flex-shrink-0 w-10 h-10 rounded-xl flex items-center justify-center transition-all disabled:opacity-40"
      style={{
        background: listening ? 'rgba(239,68,68,0.15)' : 'rgba(255,255,255,0.06)',
        border: `1px solid ${listening ? 'rgba(239,68,68,0.5)' : 'rgba(255,255,255,0.1)'}`,
        color: listening ? '#ef4444' : 'rgba(255,255,255,0.5)',
      }}
    >
      {listening ? (
        <span className="w-2.5 h-2.5 rounded-sm bg-current animate-pulse" />
      ) : (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="w-4 h-4">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 10v2a7 7 0 0 1-14 0v-2" />
          <line x1="12" y1="19" x2="12" y2="23" />
          <line x1="8" y1="23" x2="16" y2="23" />
        </svg>
      )}
    </button>
  )
}
