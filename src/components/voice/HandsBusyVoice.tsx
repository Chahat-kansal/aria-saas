'use client'
import LineIcon from '@/components/ui/LineIcon'
import { useCallback, useEffect, useRef, useState } from 'react'
import { getVoiceStatus, serverSttFor, serverTtsFor, transcribeOnServer, fetchServerSpeech, browserListenOnce, browserCanListen } from '@/lib/voice/client'
import { readVoicePrefs } from '@/lib/voice/prefs'
import { bcp47 } from '@/lib/voice/languages'
import { parseSpokenDecision, readBackScript, canApproveByVoice, needsTapToApprove, parseSpokenMoneyConfirm } from '@/lib/voice/hands-busy'
import type { VoiceStatus } from '@/lib/voice/status'
import type { ActionProposal } from '@/lib/aria/action-approval'
import type { Take } from '@/lib/voice/recorder'

/**
 * VOICE-1 PHASE 3 — HANDS-BUSY MODE. The owner talks while stacking the cool room; Aria answers
 * aloud; a proposed action is READ BACK (title, count, the payload's own dollar figures) and runs
 * only on a clear spoken "yes" or a tap — through the SAME approve path the card uses
 * (approveProposal → POST /api/aria/ask {message:'confirm'}), behind every server gate. A
 * propose-only action is never offered a spoken yes. Nothing auto-executes, ever.
 *
 * While the mode is on, THIS component owns speech (the surface hands the avatar '' so a reply is
 * never spoken twice). Mute still wins: muted → nothing is spoken, and because the read-back was not
 * heard, no spoken yes is listened for — the card waits for a tap.
 *
 * Renders nothing until a speech provider is connected (inert without keys). Inside the mode, a
 * language the provider does not cover uses the browser's own recogniser / voice.
 */

export interface SettledTurn {
  index: number
  text: string
  proposal?: ActionProposal
  proposalState?: string
}

interface Props {
  muted: boolean
  isBusy: boolean
  settled: SettledTurn | null
  onAsk: (text: string) => void
  onApprove: (index: number) => void
  onReject: (index: number) => void
  onActiveChange: (active: boolean) => void
  /** PARITY-13 P3 — a money action was confirmed by voice; the surface highlights its Approve for the tap. */
  onArmMoney?: (index: number) => void
}

type Phase = 'off' | 'listening' | 'thinking' | 'speaking' | 'confirming'

const MAX_EMPTY_TAKES = 3

export default function HandsBusyVoice({ muted, isBusy, settled, onAsk, onApprove, onReject, onActiveChange, onArmMoney }: Props) {
  const [status, setStatus] = useState<VoiceStatus | null>(null)
  const [phase, setPhase] = useState<Phase>('off')
  const [note, setNote] = useState<string | null>(null)
  const activeRef = useRef(false)
  const takeRef = useRef<Take | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const lastAskedRef = useRef<number>(-1)
  const handlingRef = useRef(false)
  const mutedRef = useRef(muted)
  mutedRef.current = muted
  const settledIndexRef = useRef(settled?.index ?? -1)
  settledIndexRef.current = settled?.index ?? -1

  useEffect(() => {
    let c = false
    void getVoiceStatus().then(s => { if (!c) setStatus(s) })
    return () => { c = true }
  }, [])

  const stopAudio = useCallback(() => {
    if (audioRef.current) { try { audioRef.current.pause() } catch { /* gone */ } audioRef.current = null }
    try { window.speechSynthesis?.cancel() } catch { /* none */ }
  }, [])

  /** Speak and resolve when finished. Muted or switched off → resolves at once, says nothing. */
  const say = useCallback(async (text: string): Promise<void> => {
    if (!activeRef.current || mutedRef.current || !text.trim()) return
    const lang = readVoicePrefs().language
    setPhase('speaking')
    if (serverTtsFor(status, lang)) {
      const bytes = await fetchServerSpeech(text, lang)
      if (bytes && activeRef.current && !mutedRef.current) {
        const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }))
        // GAPS-1 (B5) — audio that will not play is not "spoken": fall through to the device's voice.
        let played = false
        try {
          played = await new Promise<boolean>(resolve => {
            const a = new Audio(url)
            audioRef.current = a
            a.onended = () => resolve(true)
            a.onerror = () => resolve(false)
            a.onpause = () => resolve(true)
            void a.play().catch(() => resolve(false))
          })
        } finally { URL.revokeObjectURL(url); audioRef.current = null }
        if (played || !activeRef.current || mutedRef.current) return
      }
    }
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
    await new Promise<void>(resolve => {
      const u = new SpeechSynthesisUtterance(text)
      u.lang = bcp47(lang)
      u.onend = () => resolve()
      u.onerror = () => resolve()
      window.speechSynthesis.speak(u)
    })
  }, [status])

  /** One spoken take → text ('' = heard nothing, null = cannot listen). */
  const hear = useCallback(async (): Promise<string | null> => {
    if (!activeRef.current) return null
    const lang = readVoicePrefs().language
    setPhase(p => (p === 'confirming' ? p : 'listening'))
    if (serverSttFor(status, lang)) {
      try {
        const { startTake } = await import('@/lib/voice/recorder')
        const take = await startTake({ autoStop: true, maxMs: 30_000 })
        takeRef.current = take
        const wav = await take.ended
        takeRef.current = null
        if (!activeRef.current) return null
        if (!wav) return ''
        const out = await transcribeOnServer(wav, lang)
        if (out.ok) return out.text
        setNote('Server dictation unavailable — using this browser’s.')
      } catch {
        setNote('Microphone not available — check the browser’s microphone permission.')
        return null
      }
    }
    if (!browserCanListen()) return null
    return browserListenOnce(bcp47(lang))
  }, [status])

  const turnOff = useCallback((why: string | null = null) => {
    activeRef.current = false
    takeRef.current?.cancel()
    takeRef.current = null
    stopAudio()
    setPhase('off')
    setNote(why)
    onActiveChange(false)
  }, [onActiveChange, stopAudio])

  /** Listen for the next question and send it. */
  const listenForQuestion = useCallback(async () => {
    let empties = 0
    while (activeRef.current) {
      const heard = await hear()
      if (!activeRef.current) return
      if (heard === null) { turnOff('Hands-busy mode needs a microphone this browser can use.'); return }
      if (heard.trim()) {
        lastAskedRef.current = settledIndexRef.current
        setPhase('thinking')
        onAsk(heard.trim())
        return
      }
      empties++
      if (empties >= MAX_EMPTY_TAKES) { turnOff('Stopped listening after three quiet tries. Tap to start again.'); return }
    }
  }, [hear, onAsk, turnOff])

  /** A reply has settled: say it; read back any proposal; wait for a clear yes / no. */
  const handleReply = useCallback(async (t: SettledTurn) => {
    if (handlingRef.current) return
    handlingRef.current = true
    try {
      await say(t.text)
      const pending = t.proposal && (t.proposalState === undefined || t.proposalState === 'pending')
      if (t.proposal && pending) {
        await say(readBackScript(t.proposal))
        if (canApproveByVoice(t.proposal, t.proposalState, mutedRef.current)) {
          setPhase('confirming')
          // PARITY-13 P3 — a money action: the voice can only ARM it ("yes, confirm"); the tap on the
          // card's Approve is what sends it. onApprove is never called from here for money.
          const money = needsTapToApprove(t.proposal)
          for (let attempt = 0; attempt < 2 && activeRef.current; attempt++) {
            const heard = await hear()
            if (!activeRef.current) return
            const d = money ? parseSpokenMoneyConfirm(heard) : parseSpokenDecision(heard)
            if (d === 'yes' && money) {
              onArmMoney?.(t.index)
              await say('Confirmed. Now tap Approve on the screen to finish — nothing runs until you tap.')
              break
            }
            if (d === 'yes') {
              lastAskedRef.current = t.index
              setPhase('thinking')
              onApprove(t.index)           // the existing gated approve path; the server decides
              return
            }
            if (d === 'no') {
              onReject(t.index)
              await say('Cancelled. Nothing ran.')
              break
            }
            await say(attempt === 0
              ? (money ? 'I didn’t catch it. Say yes, confirm — or no to cancel.' : 'I didn’t catch a clear yes or no. Say yes to approve, or no to cancel.')
              : 'I’ll leave it on screen for you to tap.')
          }
        }
      }
      if (activeRef.current) void listenForQuestion()
    } finally {
      handlingRef.current = false
    }
  }, [hear, listenForQuestion, onApprove, onReject, onArmMoney, say])

  useEffect(() => {
    if (!activeRef.current || phase !== 'thinking' || isBusy || !settled) return
    if (settled.index <= lastAskedRef.current) return
    lastAskedRef.current = settled.index
    void handleReply(settled)
  }, [settled, isBusy, phase, handleReply])

  useEffect(() => () => { activeRef.current = false; takeRef.current?.cancel(); stopAudio() }, [stopAudio])

  const toggle = useCallback(() => {
    if (activeRef.current) { turnOff(); return }
    activeRef.current = true
    setNote(null)
    onActiveChange(true)
    void listenForQuestion()
  }, [listenForQuestion, onActiveChange, turnOff])

  if (!status?.serverVoice) return null

  const label = phase === 'off' ? 'Hands-busy mode: talk to Aria and hear the answer'
    : phase === 'listening' ? 'Listening… (tap to stop hands-busy mode)'
      : phase === 'confirming' ? 'Waiting for a yes or no (tap to stop)'
        : phase === 'speaking' ? 'Aria is speaking (tap to stop)'
          : 'Aria is thinking (tap to stop)'
  return (
    <>
      <button
        aria-label={phase === 'off' ? 'Start hands-busy voice mode' : 'Stop hands-busy voice mode'}
        aria-pressed={phase !== 'off'}
        title={note ?? label}
        onClick={toggle}
        style={phase !== 'off' ? { color: '#7FB897' } : undefined}
      ><LineIcon name={phase === 'off' ? 'talk' : phase === 'listening' || phase === 'confirming' ? 'ear' : 'speaking'} /></button>
      <span aria-live="polite" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
        {phase === 'off' ? (note ?? '') : label}
      </span>
    </>
  )
}
