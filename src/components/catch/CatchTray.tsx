'use client'

/**
 * CATCH-1 — the tray. What opens instead of the grey system picker: a sheet that rises from the
 * bottom (thumb-reachable on a phone, floating on a desk), swipe it down to put it away.
 *
 *   Camera        a LIVE camera tile — snap the docket / shelf in place, no app switch
 *                 (falls back to the phone's own camera capture when live video is not allowed)
 *   Files         the device's files (the one place the system picker still appears — on purpose)
 *   Just caught   what was caught this session, one tap to use again
 *   Your files    the newest files in Aria's library — which is where things shared from the
 *                 phone land (PARITY-14 share target) and what Ask attached before
 *   Drive / Gmail PARITY-11 connectors: connected → ask Aria to find it there; not → connect
 *
 * Browsers do not let a web page read the phone's recent photos without the picker, so there is
 * no fake "camera roll" strip — "Just caught" and "Your files" are the honest equivalents.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { catchStore, deliver, openTray } from './catch-store'
import { acceptMatches, acceptsImages, describeAccept, plainError } from './catch-core'
import { libraryFileAsFile, type LibraryFileView } from '@/lib/aria/files/client'

interface ConnCard { key: string; state: string; name?: string }

export default function CatchTray({ targetId }: { targetId: string }) {
  const router = useRouter()
  const t = catchStore.get().targets.find(x => x.id === targetId)
  const recent = catchStore.get().recent
  const sheetRef = useRef<HTMLDivElement | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const captureRef = useRef<HTMLInputElement | null>(null)
  const returnFocus = useRef<Element | null>(null)
  const [camOn, setCamOn] = useState(false)
  const [camNote, setCamNote] = useState<string | null>(null)
  const [lib, setLib] = useState<LibraryFileView[]>([])
  const [conns, setConns] = useState<ConnCard[]>([])
  const [dy, setDy] = useState(0)
  const drag = useRef<{ y: number } | null>(null)
  const accept = t?.accept ?? ''
  const owner = typeof window !== 'undefined' && /^\/(dashboard|pos|owner)/.test(window.location.pathname)

  const stopCam = useCallback(() => {
    streamRef.current?.getTracks().forEach(tr => tr.stop())
    streamRef.current = null
    setCamOn(false)
  }, [])

  const close = useCallback(() => {
    stopCam()
    openTray(null)
    const el = returnFocus.current as HTMLElement | null
    if (el && typeof el.focus === 'function') setTimeout(() => el.focus(), 0)
  }, [stopCam])

  useEffect(() => {
    returnFocus.current = document.activeElement
    const first = sheetRef.current?.querySelector<HTMLElement>('button.ac-tile, button.ac-chip')
    first?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); close() } }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey); streamRef.current?.getTracks().forEach(tr => tr.stop()) }
  }, [close])

  // Library + connectors: owner surfaces only, read once per opening. A failed read hides the strip
  // and says why in the console — the tray still works without it.
  useEffect(() => {
    if (!owner) return
    let live = true
    fetch('/api/aria/files').then(r => (r.ok ? r.json() : Promise.reject(new Error('files ' + r.status))))
      .then((j: { files?: LibraryFileView[] }) => { if (live) setLib((j.files ?? []).filter(f => acceptMatches(accept, { name: f.original_name, type: f.mime_type })).slice(0, 8)) })
      .catch(e => console.warn('[catch] library not shown:', (e as Error).message))
    fetch('/api/connectors').then(r => (r.ok ? r.json() : Promise.reject(new Error('connectors ' + r.status))))
      .then((j: { connectors?: ConnCard[] }) => { if (live) setConns((j.connectors ?? []).filter(c => c.key === 'google_drive' || c.key === 'gmail')) })
      .catch(e => console.warn('[catch] connectors not shown:', (e as Error).message))
    return () => { live = false }
  }, [owner, accept])

  if (!t) return null
  const images = acceptsImages(accept)
  const recentOk = recent.filter(f => acceptMatches(accept, f)).slice(0, 8)

  async function startCam() {
    setCamNote(null)
    const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
    if (!md?.getUserMedia) { captureRef.current?.click(); return }
    try {
      const stream = await md.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      streamRef.current = stream
      setCamOn(true)
      setTimeout(() => { if (videoRef.current) { videoRef.current.srcObject = stream; void videoRef.current.play().catch(() => {}) } }, 0)
    } catch {
      // Permission refused or no camera: the phone's own camera capture still works.
      setCamNote('Camera access is off for Aria — using your phone’s camera instead.')
      captureRef.current?.click()
    }
  }

  function snap() {
    const v = videoRef.current
    if (!v || !v.videoWidth) return
    const c = document.createElement('canvas')
    c.width = v.videoWidth; c.height = v.videoHeight
    c.getContext('2d')?.drawImage(v, 0, 0)
    c.toBlob(b => {
      if (!b) { setCamNote('That snap didn’t take. Try again.'); return }
      const f = new File([b], 'snap-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.jpg', { type: 'image/jpeg' })
      stopCam()
      deliver(targetId, [f], null)
    }, 'image/jpeg', 0.9)
  }

  function files() {
    const el = t!.input() as (HTMLInputElement & { __catchOpenNative?: () => void }) | null
    openTray(null)
    el?.__catchOpenNative?.()
  }

  async function fromLibrary(f: LibraryFileView) {
    try { deliver(targetId, [await libraryFileAsFile(f.id)], null) } catch (e) {
      // Said in the tray, in plain words — the tray stays open so another file can be picked.
      setCamNote(plainError(e))
    }
  }

  function viaAsk(where: 'Google Drive' | 'Gmail') {
    close()
    const draft = where === 'Gmail' ? 'Find the attachment in my Gmail: ' : 'Find the file in my Google Drive: '
    if (t!.onSuggest) { t!.onSuggest(draft); return }
    router.push('/dashboard/ask-aria?draft=' + encodeURIComponent(draft))
  }

  const onDown = (e: React.PointerEvent) => { drag.current = { y: e.clientY }; (e.target as Element).setPointerCapture?.(e.pointerId) }
  const onMove = (e: React.PointerEvent) => { if (drag.current) setDy(Math.max(0, e.clientY - drag.current.y)) }
  const onUp = () => { if (!drag.current) return; drag.current = null; if (dy > 90) close(); else setDy(0) }

  const drive = conns.find(c => c.key === 'google_drive')
  const gmail = conns.find(c => c.key === 'gmail')

  return (
    <>
      <div className="ac-scrim" onClick={close} aria-hidden="true" />
      <div
        ref={sheetRef}
        className="ac-sheet"
        role="dialog"
        aria-label={'Add ' + t.label}
        style={dy ? { transform: 'translate(-50%,' + dy + 'px)', transition: 'none' } : undefined}
      >
        <button type="button" className="ac-grab" aria-label="Close" onClick={close} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} />
        <div className="ac-h"><b>{t.label}</b><span>{describeAccept(accept)}</span></div>

        <div className="ac-tiles">
          {images && camOn && (
            <div className="ac-cam">
              <video ref={videoRef} playsInline muted aria-label="Live camera" />
              <button type="button" className="ac-snap" aria-label="Take the photo" onClick={snap} />
            </div>
          )}
          {images && !camOn && (
            <button type="button" className="ac-tile" onClick={() => void startCam()}>
              <em aria-hidden="true">📷</em><span>Camera<br /><small>Snap it right here</small></span>
            </button>
          )}
          <button type="button" className="ac-tile" onClick={files}>
            <em aria-hidden="true">🗂</em><span>Files<br /><small>From this device</small></span>
          </button>
          {owner && drive && (
            drive.state === 'connected'
              ? <button type="button" className="ac-tile" onClick={() => viaAsk('Google Drive')}><em aria-hidden="true">△</em><span>Google Drive<br /><small>Aria finds it for you</small></span></button>
              : <button type="button" className="ac-tile" onClick={() => { close(); router.push('/dashboard/settings/connections') }}><em aria-hidden="true">△</em><span>Google Drive<br /><small>Connect to use</small></span></button>
          )}
          {owner && gmail && (
            gmail.state === 'connected'
              ? <button type="button" className="ac-tile" onClick={() => viaAsk('Gmail')}><em aria-hidden="true">✉</em><span>Gmail<br /><small>Aria finds the attachment</small></span></button>
              : <button type="button" className="ac-tile" onClick={() => { close(); router.push('/dashboard/settings/connections') }}><em aria-hidden="true">✉</em><span>Gmail<br /><small>Connect to use</small></span></button>
          )}
        </div>
        {camNote && <p className="ac-hint" role="status">{camNote}</p>}

        {recentOk.length > 0 && (
          <>
            <p className="ac-strip-h">Just caught</p>
            <div className="ac-strip">
              {recentOk.map((f, i) => (
                <button key={f.name + i} type="button" className="ac-chip" onClick={() => deliver(targetId, [f], null)} aria-label={'Use ' + f.name + ' again'}>
                  <span>{f.name}</span>
                </button>
              ))}
            </div>
          </>
        )}

        {lib.length > 0 && (
          <>
            <p className="ac-strip-h">Your files &amp; things shared from your phone</p>
            <div className="ac-strip">
              {lib.map(f => (
                <button key={f.id} type="button" className="ac-chip" onClick={() => void fromLibrary(f)} aria-label={'Use ' + f.original_name}>
                  <span>{f.original_name}</span>
                </button>
              ))}
            </div>
          </>
        )}

        <p className="ac-hint">Or drop it anywhere on the page — or paste it (⌘V / Ctrl V).</p>
        <input ref={captureRef} type="file" accept="image/*" capture="environment" tabIndex={-1} aria-hidden="true"
          style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }}
          onChange={e => { const f = e.target.files?.[0]; if (f) deliver(targetId, [f], null); e.target.value = '' }} />
      </div>
    </>
  )
}
