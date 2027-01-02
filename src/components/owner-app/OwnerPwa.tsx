'use client'
import { useEffect, useState } from 'react'
import { INK, SUBTEXT, BORDER } from '@/app/owner/theme'
import { flushQueue, pendingActions } from '@/lib/owner-app/offline-queue'

// PARITY-14+15 P1 (N1–N3) — makes the owner app installable and usable offline.
//   · registers /owner-sw.js (scope /owner/) on every owner page, not only when push is enabled —
//     install, the offline shell and the share target all need a running worker. Registering the same
//     script+scope again is a no-op, so PushOptIn's own register() keeps working unchanged.
//   · Android/Chrome: holds the browser's install prompt and shows ONE small card (dismissable,
//     remembered per device). iPhone has no prompt API, so it shows the Share → Add to Home Screen hint.
//   · an offline strip, so a stale screen is never mistaken for a live one.

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const DISMISS_KEY = 'aria_owner_install_dismissed'

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

export function OwnerPwa() {
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [iosHint, setIosHint] = useState(false)
  const [offline, setOffline] = useState(false)
  const [waiting, setWaiting] = useState(0)
  const [told, setTold] = useState<string | null>(null)

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/owner-sw.js', { scope: '/owner/' }).catch(e => console.warn('[owner-pwa] worker not registered:', (e as Error).message))
    }
    const dismissed = (() => { try { return localStorage.getItem(DISMISS_KEY) === '1' } catch { return false } })()
    const onPrompt = (e: Event) => { e.preventDefault(); if (!dismissed && !isStandalone()) setPrompt(e as BeforeInstallPromptEvent) }
    window.addEventListener('beforeinstallprompt', onPrompt)
    const ua = navigator.userAgent
    if (!dismissed && !isStandalone() && /iPhone|iPad|iPod/.test(ua) && /Safari/.test(ua) && !/CriOS|FxiOS/.test(ua)) setIosHint(true)
    // M186 — answers given with no signal go as soon as there is one, and the owner is told what became of them.
    const count = () => pendingActions().then(l => setWaiting(l.length)).catch(() => {})
    const send = async () => {
      if (!(await pendingActions().catch(() => [])).length) return
      const r = await flushQueue(), n = (k: number) => `${k} ${k === 1 ? 'answer' : 'answers'}`
      const said = [r.sent && `${n(r.sent)} sent.`, r.already_handled && `${n(r.already_handled)} had already been dealt with, so nothing changed.`, r.failed && `${n(r.failed)} did not go. Look in Decisions.`].filter(Boolean).join(' ')
      if (said) setTold(said)
      if (r.sent || r.already_handled || r.failed) window.dispatchEvent(new Event('aria-owner-sent'))
      await count()
    }
    const on = () => { setOffline(false); void send() }
    const off = () => { setOffline(true); void count() }
    setOffline(!navigator.onLine)
    void (navigator.onLine ? send() : count())
    window.addEventListener('aria-owner-kept', count)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('online', on); window.removeEventListener('offline', off); window.removeEventListener('aria-owner-kept', count) }
  }, [])

  function dismiss() {
    try { localStorage.setItem(DISMISS_KEY, '1') } catch { /* private mode: just hide */ }
    setPrompt(null); setIosHint(false)
  }

  async function install() {
    if (!prompt) return
    await prompt.prompt()
    const { outcome } = await prompt.userChoice
    if (outcome === 'accepted') dismiss()
    setPrompt(null)
  }

  return (
    <>
      {offline && (
        <div role="status" style={{ background: '#fff4d6', color: INK, fontSize: 13, padding: '8px 16px', borderBottom: '1px solid ' + BORDER }}>
          You&apos;re offline — showing the last figures this phone saw. Nothing you approve will send until you&apos;re back online.{waiting > 0 ? ` ${waiting} ${waiting === 1 ? 'answer is' : 'answers are'} waiting on this phone.` : ''}
        </div>
      )}
      {told && !offline && (
        <div role="status" style={{ background: '#fff', color: INK, fontSize: 14, padding: '4px 8px 4px 16px', borderBottom: '1px solid ' + BORDER, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span>{told}</span><button onClick={() => setTold(null)} aria-label="Close" style={{ minWidth: 44, minHeight: 44, border: 0, background: 'none', color: SUBTEXT, fontSize: 18 }}>×</button>
        </div>
      )}
      {(prompt || iosHint) && (
        <div role="dialog" aria-label="Install the Aria app" style={{ margin: '10px 16px 0', padding: 14, border: '1px solid ' + BORDER, borderRadius: 14, background: '#fff', display: 'flex', gap: 12, alignItems: 'center' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 14, color: INK }}>Put Aria on your home screen</div>
            <div style={{ fontSize: 12, color: SUBTEXT, marginTop: 2, lineHeight: 1.4 }}>
              {prompt ? 'Opens straight to today, works offline, and you can share photos and PDFs into Ask.' : 'Tap the Share button, then “Add to Home Screen”.'}
            </div>
          </div>
          {prompt && (
            <button onClick={install} style={{ minHeight: 44, padding: '0 16px', borderRadius: 999, border: 0, background: INK, color: '#fff', fontWeight: 600, fontSize: 14 }}>Install</button>
          )}
          <button onClick={dismiss} aria-label="Not now" style={{ minWidth: 44, minHeight: 44, borderRadius: 999, border: '1px solid ' + BORDER, background: '#fff', color: SUBTEXT, fontSize: 16 }}>×</button>
        </div>
      )}
    </>
  )
}
