'use client'
/** TEAM-2 — putting the staff app on the phone. One card, said once; it is always there again under More. */
import { useEffect, useState } from 'react'
import { installWay, type InstallWay } from '@/lib/staff/install'
import { Btn, Card, fs, T } from './ui'
import { useWords } from './words'

interface PromptEvent extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
const LATER = 'aria-staff-install-later'
// The browser offers this once, soon after the first page. It is held here so that whichever page asks can use it.
let held: PromptEvent | null = null
const heard = new Set<() => void>()
/** Called once by the shell. */
export function listenForInstall(): () => void {
  const on = (e: Event) => { e.preventDefault(); held = e as PromptEvent; heard.forEach(f => f()) }
  const done = () => { held = null; heard.forEach(f => f()) }
  window.addEventListener('beforeinstallprompt', on); window.addEventListener('appinstalled', done)
  return () => { window.removeEventListener('beforeinstallprompt', on); window.removeEventListener('appinstalled', done) }
}

export function InstallCard({ always }: { always?: boolean }) {
  const { w } = useWords()
  const [way, setWay] = useState<InstallWay>('installed'), [hide, setHide] = useState(true)
  useEffect(() => {
    const look = () => setWay(installWay({ standalone: window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true, prompt: !!held, ua: navigator.userAgent, touchMac: /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 }))
    let later = false
    try { later = localStorage.getItem(LATER) === '1' } catch { /* private mode: shown each time */ }
    look(); setHide(!always && later); heard.add(look)
    return () => { heard.delete(look) }
  }, [always])
  if (way === 'installed' || hide || (!always && way === 'menu')) return null
  const later = () => { setHide(true); try { localStorage.setItem(LATER, '1') } catch { /* hidden for now */ } }
  const add = async () => { const p = held; if (!p) return; await p.prompt(); const { outcome } = await p.userChoice; held = null; setWay('menu'); if (outcome === 'dismissed') later() }
  return (
    <Card style={{ marginBottom: 14 }}>
      <b style={{ fontSize: fs(16), color: T.ink }}>{w('Put My shifts on your phone')}</b>
      <p style={{ fontSize: fs(15), color: T.ink, lineHeight: 1.5, margin: '4px 0 0' }}>
        {way === 'button' && w('It opens like any other app and still shows your shifts with no signal.')}
        {way === 'safari' && w('Tap the Share button in Safari, then Add to Home Screen. It needs to be there for notices to reach your phone.')}
        {way === 'open_safari' && w('If you do not see Add to Home Screen in the Share menu, open this page in Safari and look there.')}
        {way === 'menu' && w('Open your browser’s menu and choose Add to Home screen or Install app.')}
      </p>
      {(way === 'button' || !always) && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 12 }}>{way === 'button' && <Btn onClick={() => void add()}>{w('Add it')}</Btn>}{!always && <Btn kind="plain" onClick={later}>{w('Not now')}</Btn>}</div>}
    </Card>
  )
}

/** So a kept page is never taken for a fresh one. */
export function OfflineStrip() {
  const { w } = useWords(), [off, setOff] = useState(false)
  useEffect(() => { const look = () => setOff(navigator.onLine === false); look(); window.addEventListener('online', look); window.addEventListener('offline', look); return () => { window.removeEventListener('online', look); window.removeEventListener('offline', look) } }, [])
  return off ? <p role="status" style={{ margin: '0 0 14px', padding: '10px 13px', borderRadius: 12, background: T.amberTint, color: T.amber, fontSize: fs(14), lineHeight: 1.45 }}>{w('No connection. This is what loaded last. You can still clock in and out.')}</p> : null
}
