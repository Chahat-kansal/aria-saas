'use client'

/**
 * CATCH-1 — the stage: hosted once per page by the first <CatchInput>. It owns the page-wide
 * listeners (drag anywhere, paste anywhere), the veil + rising orb while a file is dragged, the
 * "where should this go?" row when a page has several homes for it, the card dock, and the tray.
 *
 * Drops and pastes a page ALREADY handles itself (it calls preventDefault — Ask's surface, the
 * receipt-scan drop zone…) are left to that page: the stage only catches what nobody else did.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import { catchStore, setDrag, route, deliver, clearChoice, dismissCard, retry, setHandoff, liveTargets, type CatchCard } from './catch-store'
import { acceptsText, dragCandidates, formatSize, isEditable, looksTabular, textAsFile, type NextStep } from './catch-core'
import { CATCH_CSS } from './catch-css'
import CatchTray from './CatchTray'

const ASK = '/dashboard/ask-aria'

function kindIcon(c: CatchCard): string {
  if (c.type.startsWith('image/')) return '🖼'
  if (c.type.startsWith('video/')) return '🎬'
  if (c.type === 'application/pdf' || /\.pdf$/i.test(c.name)) return '📄'
  if (/\.(csv|xlsx?|tsv)$/i.test(c.name)) return '📊'
  return '📎'
}

function Card({ c, onNext }: { c: CatchCard; onNext: (c: CatchCard, n: NextStep) => void }) {
  // Where it flew in from, relative to the dock's corner (the dock is bottom-right).
  const vw = typeof window !== 'undefined' ? window.innerWidth : 0
  const vh = typeof window !== 'undefined' ? window.innerHeight : 0
  const fx = c.from ? Math.round(c.from.x - (vw - 186)) : 0
  const fy = c.from ? Math.round(c.from.y - (vh - 60)) : 0
  const flyVars = { ['--fx' as string]: fx + 'px', ['--fy' as string]: fy + 'px' } as React.CSSProperties
  const status = c.state === 'error' ? 'Couldn’t catch it' : c.state === 'caught' ? 'Caught' : 'Catching…'
  return (
    <div className="ac-card" data-state={c.state} style={flyVars} role="status" aria-live="polite" aria-label={status + ': ' + c.name}>
      <div className="ac-thumb" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {c.thumb ? <img src={c.thumb} alt="" /> : kindIcon(c)}
        <span className="ac-ring" />
      </div>
      <div className="ac-body">
        <span className="ac-name">{c.name}</span>
        <span className="ac-meta">{formatSize(c.size)}{c.targetLabel ? ' · ' + c.targetLabel : ''} · {status}</span>
        {c.state !== 'error' && <span className="ac-say">{c.read.title}</span>}
        {c.state !== 'error' && c.read.detail && <span className="ac-detail">{c.read.detail}</span>}
        {c.error && <span className="ac-err">{c.error}</span>}
        <div className="ac-row">
          {c.state === 'error' && c.targetId && <button type="button" className="ac-btn" onClick={() => retry(c.id)}>Retry</button>}
          {c.state !== 'error' && c.read.next && <button type="button" className="ac-btn" onClick={() => onNext(c, c.read.next!)}>{c.read.next.label}</button>}
        </div>
      </div>
      <button type="button" className="ac-x" aria-label="Dismiss" onClick={() => dismissCard(c.id)}>✕</button>
    </div>
  )
}

export default function CatchStage() {
  const s = useSyncExternalStore(catchStore.subscribe, catchStore.get, catchStore.get)
  const router = useRouter()
  const [mounted, setMounted] = useState(false)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => { setMounted(true) }, [])

  // Page-wide: drag anywhere, drop anywhere, paste anywhere.
  useEffect(() => {
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files')
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()   // lets the drop land here instead of the browser opening the file
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
      setDrag(true, e.clientX, e.clientY)
      if (hideTimer.current) clearTimeout(hideTimer.current)
      hideTimer.current = setTimeout(() => setDrag(false), 220)
    }
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      if (hideTimer.current) clearTimeout(hideTimer.current)
      setDrag(false)
      if (e.defaultPrevented) return        // the page's own drop zone took it
      e.preventDefault()
      route(Array.from(e.dataTransfer?.files ?? []), { x: e.clientX, y: e.clientY })
    }
    const onPaste = (e: ClipboardEvent) => {
      if (e.defaultPrevented) return
      const files = Array.from(e.clipboardData?.files ?? [])
      if (files.length > 0) { e.preventDefault(); route(files, null); return }
      // Words: only when focus is NOT in a text field (typing a paste stays typing), and only into
      // an input that takes text — a pasted table becomes a CSV.
      if (isEditable(document.activeElement)) return
      const text = e.clipboardData?.getData('text/plain') ?? ''
      if (!text.trim()) return
      const t = liveTargets().find(x => x.visible && !x.disabled && acceptsText(x.accept))
      if (!t) return
      const as = acceptsText(t.accept)
      if (as === 'csv' && !looksTabular(text)) return
      e.preventDefault()
      route([textAsFile(text, as ?? 'txt')], null)
    }
    window.addEventListener('dragover', onOver)
    window.addEventListener('drop', onDrop)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('dragover', onOver)
      window.removeEventListener('drop', onDrop)
      window.removeEventListener('paste', onPaste)
      if (hideTimer.current) clearTimeout(hideTimer.current)
    }
  }, [])

  // Caught cards leave on their own; errors stay until the owner acts.
  useEffect(() => {
    const timers = s.cards.filter(c => c.state === 'caught').map(c => setTimeout(() => dismissCard(c.id), c.read.next ? 12_000 : 4_500))
    return () => timers.forEach(clearTimeout)
  }, [s.cards])

  function onNext(c: CatchCard, n: NextStep) {
    const a = n.action
    if (a.kind === 'ask') {
      const t = s.targets.find(x => x.id === c.targetId)
      if (t?.onSuggest) { t.onSuggest(a.draft); dismissCard(c.id); return }
      setHandoff(c.files, ASK)
      dismissCard(c.id)
      router.push(ASK + '?draft=' + encodeURIComponent(a.draft))
      return
    }
    if (a.handoff) setHandoff(c.files, a.path)
    dismissCard(c.id)
    router.push(a.path)
  }

  if (!mounted || typeof document === 'undefined') return null
  const cands = s.drag.active ? dragCandidates(liveTargets(), []) : []
  const where = cands.length === 1 ? cands[0].label : cands.length > 1 ? 'Aria will ask where it goes' : 'Aria will tell you if it has no home here'
  const choiceTargets = s.choice ? s.choice.ids.map(id => s.targets.find(t => t.id === id)).filter(Boolean) : []

  return createPortal(
    <div data-catch-stage="">
      <style>{CATCH_CSS}</style>
      {s.drag.active && (
        <div className="ac-veil" aria-hidden="true">
          <div className="ac-catcher">
            <div className="ac-orb"><i /><i /><i /></div>
            <b>Let go — I’ve got it</b>
            <span>{where}</span>
          </div>
        </div>
      )}
      {s.choice && (
        <div className="ac-choose" role="group" aria-label="Where should this go?">
          <b>Where should {s.choice.files.length > 1 ? 'these go' : 'this go'}?</b>
          <div className="ac-row">
            {choiceTargets.map(t => (
              <button key={t!.id} type="button" className="ac-btn ghost" onClick={() => deliver(t!.id, s.choice!.files, s.choice!.from)}>{t!.label}</button>
            ))}
            <button type="button" className="ac-btn ghost" onClick={() => clearChoice()}>Not now</button>
          </div>
        </div>
      )}
      <div className="ac-dock">
        {s.cards.map(c => <Card key={c.id} c={c} onNext={onNext} />)}
      </div>
      {s.trayFor && <CatchTray targetId={s.trayFor} />}
    </div>,
    document.body,
  )
}
