'use client'
/** M188 — what will happen, then one press. The token is read from after the # and taken out of the address. */
import { useCallback, useEffect, useState } from 'react'
import { BG, BORDER, INK, SUBTEXT, formatDollars } from '@/app/owner/theme'
import { saveFetch } from '@/lib/api/save-fetch'
import type { Look } from '@/lib/decisions/approve-link'

type View = Look | { state: 'looking' | 'approved' | 'failed' | 'unsure' }
const WORDS: Partial<Record<View['state'], [string, string]>> = {
  over: ['This link does not work any more', 'It has run out, or what it was for has changed since. Nothing was done.'],
  answered: ['This one is already answered', 'Nothing more was done.'],
  sign_in: ['This one needs you to sign in', 'Money, pay, bank details and anything Aria does for you are only approved in Aria.'],
  approved: ['Approved', 'Your yes is saved. This link is now used up.'],
  failed: ['This could not be opened just now', 'Nothing was done. Try again in a minute.'],
  unsure: ['Aria did not hear back', 'Your yes may or may not have been saved. Look in Aria before you press again.'],
}
export function ApproveLink() {
  const [token, setToken] = useState(''), [view, setView] = useState<View>({ state: 'looking' }), [busy, setBusy] = useState(false)
  const ask = useCallback(async (t: string, press: boolean) => {
    const r = await saveFetch('/api/public/approve-link', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: t, press }) })
    if (r.status === 400) return { state: 'over' } as View
    if (!r.ok) throw new Error(String(r.status))
    return await r.json() as View
  }, [])
  useEffect(() => {
    const t = window.location.hash.slice(1); if (!t) { setView({ state: 'over' }); return }
    window.history.replaceState(null, '', '/approve'); setToken(t)
    ask(t, false).then(setView).catch(() => setView({ state: 'failed' }))
  }, [ask])
  const press = async () => { setBusy(true); try { setView(await ask(token, true)) } catch { setView({ state: 'unsure' }) } setBusy(false) }
  const words = WORDS[view.state], soft = { fontSize: 15, lineHeight: 1.5, color: SUBTEXT, margin: '10px 0 0' } as const
  return (
    <main style={{ minHeight: '100vh', background: BG, color: INK, fontFamily: 'var(--font-body, Outfit), system-ui, sans-serif' }}>
      <div style={{ maxWidth: 480, margin: '0 auto', padding: '28px 20px 40px' }}>
        {view.state === 'looking' && <p style={soft}>Looking…</p>}
        {words && <div role="status"><h1 style={{ fontSize: 24, fontWeight: 700, margin: 0 }}>{words[0]}</h1><p style={soft}>{words[1]}</p></div>}
        {view.state === 'waiting' && <>
          <p style={{ ...soft, margin: 0 }}>{view.shop}</p>
          <h1 style={{ fontSize: 24, fontWeight: 700, margin: '4px 0 0', lineHeight: 1.3, overflowWrap: 'anywhere' }}>{view.title}</h1>
          <p style={{ margin: '14px 0 0', fontSize: view.amount_cents === null ? 15 : 30, fontWeight: view.amount_cents === null ? 400 : 700, color: view.amount_cents === null ? SUBTEXT : INK, fontVariantNumeric: 'tabular-nums' }}>{view.amount_cents === null ? 'No amount is given.' : formatDollars(view.amount_cents)}</p>
          {view.detail && <p style={{ ...soft, color: INK, whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{view.detail}</p>}
          {view.lines.length > 0 && <ul style={{ listStyle: 'none', padding: 0, margin: '16px 0 0' }}>{view.lines.map((l, i) => <li key={i} style={{ padding: '8px 0', borderTop: '1px solid ' + BORDER, fontSize: 15, overflowWrap: 'anywhere' }}>{l}</li>)}</ul>}
          <p style={{ ...soft, borderTop: '1px solid ' + BORDER, paddingTop: 14, marginTop: 16 }}><b style={{ color: INK }}>If you approve:</b> {view.on_yes}</p>
          <button type="button" disabled={busy} onClick={() => void press()} style={{ width: '100%', minHeight: 52, margin: '18px 0 4px', border: 'none', borderRadius: 999, background: INK, color: '#fff', fontSize: 16, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', opacity: busy ? 0.6 : 1 }}>{busy ? 'Saving…' : 'Approve'}</button>
          <p style={{ ...soft, fontSize: 14 }}>To say no, or to change it, open Aria. Closing this page does nothing.</p>
        </>}
        {view.state !== 'looking' && <a href="/owner?to=decisions" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, marginTop: 6, color: INK, fontSize: 15, fontWeight: 600 }}>Open Aria</a>}
      </div>
    </main>
  )
}
