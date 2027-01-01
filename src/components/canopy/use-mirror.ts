'use client'
import { useEffect, useRef, useState } from 'react'
import { useReader } from '@/lib/query/use-read'
import { FLUSH_MS, FORGET_MS, secret, type Channel, type FromEye, type HostState } from '@/lib/canopy/mirror'
import { wire, type Wire } from './mirror-wire'

export interface MirrorSet { on: boolean; name: string }
export const MIRROR: MirrorSet = { on: true, name: 'Store computer' }
export function readMirror(raw: string | null): MirrorSet { try { const m = JSON.parse(raw ?? 'null') as Partial<MirrorSet> | null; return { on: m?.on !== false, name: typeof m?.name === 'string' && m.name.trim() ? m.name.slice(0, 40) : MIRROR.name } } catch { return MIRROR } }

/** After a reload this is a new visit by the same computer, so the owner's page can carry on with it at once. */
function lastId(now: string): string | null { try { const o = sessionStorage.getItem('canopy.mirror.id'); sessionStorage.setItem('canopy.mirror.id', now); return o } catch { return null } }

/** A PIN pad in any open window. While one shows, nothing is sent: even the pointer would give the number away. */
const pinShowing = () => [document, ...[...document.querySelectorAll('iframe')].flatMap(f => { try { return f.contentDocument ? [f.contentDocument] : [] } catch { return [] } })].some(d => !!d.querySelector('[data-mirror-private]'))

/** CANOPY-MIRROR-1, the shop's side. It listens; it only starts sending when the owner says they are watching, and stops when they go. */
export function useMirror(set: MirrorSet, gate: 'welcome' | 'locked' | null, ready: boolean): boolean {
  const read = useReader(), [watched, setWatched] = useState(false), gateNow = useRef(gate), nameNow = useRef(set.name); gateNow.current = gate; nameNow.current = set.name
  useEffect(() => {
    if (!set.on || !ready) return
    const id = Math.random().toString(36).slice(2, 10), was = lastId(id), eyes = new Map<string, number>()
    let w: Wire | null = null, dead = false, stop: (() => void) | null = null, whole: (() => void) | null = null, starting = false, queue: unknown[] = [], n = 0, said: HostState | '' = '', saidAt = 0, turn: ReturnType<typeof setTimeout> | undefined, again: ReturnType<typeof setTimeout> | undefined, tries = 0
    const state = (): HostState => (gateNow.current === 'locked' ? 'locked' : gateNow.current === 'welcome' ? 'closed' : pinShowing() ? 'private' : 'live')
    const here = () => { said = state(); saidAt = Date.now(); void w?.say({ t: 'here', id, name: nameNow.current, state: said, ...(was ? { was } : {}) }) }
    const rest = () => { stop?.(); stop = null; whole = null; queue = [] }
    async function begin() {
      if (stop || starting) return
      starting = true
      try {
        const { record } = await import('@rrweb/record')
        if (dead || !eyes.size || state() !== 'live') return
        stop = record({ emit: e => { queue.push(e) }, inlineStylesheet: true, collectFonts: false, recordCanvas: false, slimDOMOptions: { script: true, comment: true, headMetaSocial: true, headMetaRobots: true, headMetaVerification: true },
          sampling: { mousemove: 80, scroll: 120, input: 'last' }, maskInputOptions: { password: true, text: true, number: true, tel: true, email: true, search: true, textarea: true, date: true, select: true } as never,
          maskInputFn: (t, el) => { const b = el as HTMLInputElement | null; return b && !secret({ type: b.type, name: b.name, id: b.id, autocomplete: b.autocomplete, label: [b.getAttribute('aria-label'), b.placeholder, b.labels?.[0]?.textContent].filter(Boolean).join(' ') }) ? t : '•'.repeat(t.length) },
          errorHandler: () => true }) ?? null
        whole = () => record.takeFullSnapshot()
      } catch { /* a browser too old for it: the shop goes on as usual */ } finally { starting = false }
    }
    // A page that opens or reloads inside a window: send the screen whole again once it has settled.
    const settled = (e: Event) => { if (stop && e.target instanceof HTMLIFrameElement) { clearTimeout(again); again = setTimeout(() => whole?.(), 700) } }
    document.addEventListener('load', settled, true)
    const beat = setInterval(() => {
      const now = Date.now(); for (const [k, t] of eyes) if (now - t > FORGET_MS) eyes.delete(k)
      setWatched(eyes.size > 0)
      if (!eyes.size) { if (stop) rest(); return }
      const s = state(); if (s !== said) here()
      if (s !== 'live') { if (stop) rest(); return }
      if (!stop) { void begin(); return }
      if (queue.length && (w?.behind() ?? 0) < 4) { const events = queue; queue = []; void w?.say({ t: 'ev', id, n: n++, events }) }
      else if (queue.length > 8000) { queue = []; n++; whole?.() } // a line too slow to keep up: skip ahead to now
    }, FLUSH_MS)
    async function join() {
      clearTimeout(turn); w?.close(); w = null
      try {
        const c = await read<Channel>('/api/canopy/mirror', { fresh: true, quiet: true } as never); if (dead) return
        w = await wire<FromEye>(c, 'shop', m => {
          if (m.t !== 'hi') return
          if (m.watch === id) { const first = !eyes.has(m.eye); eyes.set(m.eye, Date.now()); if (stop && (first || m.need)) whole?.() } else eyes.delete(m.eye)
          if (m.watch !== id || Date.now() - saidAt > 5000) here()
        }, on => { if (on) here() })
        if (dead) { w.close(); return }
        tries = 0; turn = setTimeout(() => void join(), Math.max(60_000, c.until - Date.now() + 5000)) // the key changes each day
      } catch { if (!dead) turn = setTimeout(() => void join(), Math.min(300_000, 15_000 * 2 ** tries++)) }
    }
    void join()
    const bye = () => { void w?.say({ t: 'gone', id }) }
    window.addEventListener('pagehide', bye)
    return () => { dead = true; clearInterval(beat); clearTimeout(turn); clearTimeout(again); document.removeEventListener('load', settled, true); window.removeEventListener('pagehide', bye); rest(); const old = w; w = null; void old?.say({ t: 'gone', id }).finally(() => old.close()); setWatched(false) }
  }, [set.on, ready, read])
  return watched
}
