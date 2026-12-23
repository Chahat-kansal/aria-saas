'use client'
/** POS-2 — the count is off: the sales that could explain the exact difference. It names sales, never people. */
import { useEffect, useState } from 'react'
import type { Clue, DrawerAnswer } from '@/lib/pos/drawer-detective'

const money = (cents: number) => `A$${(Math.abs(cents) / 100).toFixed(2)}`
const time = (at: string) => new Date(at).toLocaleString('en-AU', { weekday: 'short', hour: 'numeric', minute: '2-digit' })
const line = '1px solid color-mix(in srgb, currentColor 28%, transparent)'
const btn: React.CSSProperties = { minHeight: 44, padding: '8px 14px', borderRadius: 10, border: line, background: 'transparent', color: 'inherit', fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }
const noteOf = (x: Clue) => `Checked ${x.what}, ${money(x.amountCents)}${x.with ? ` and ${x.with.what}, ${money(x.with.amountCents)}` : ''}`

/** `onUse` puts the chosen sale in the closing note; leave it out where the register is already closed. */
export default function DrawerDetective({ sessionId, countedCents, onUse }: { sessionId: string; countedCents?: number; onUse?: (note: string) => void }) {
  const [answer, setAnswer] = useState<DrawerAnswer | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [used, setUsed] = useState<string | null>(null)
  useEffect(() => { setAnswer(null); setError(null) }, [sessionId, countedCents]) // a new count is a new question
  async function look() {
    setBusy(true); setError(null)
    const r = await fetch(`/api/pos/drawer-detective?session=${sessionId}${countedCents === undefined ? '' : `&counted=${countedCents}`}`, { cache: 'no-store' }).catch(() => null), d = await r?.json().catch(() => null)
    setBusy(false)
    if (r?.ok && d) setAnswer(d); else setError(d?.error ?? 'No connection. Try again.')
  }
  return (
    <div data-added="pos-2" className="print:hidden" style={{ display: 'grid', gap: 8, fontSize: 14, lineHeight: 1.5, color: 'inherit' }}>
      {!answer && <button type="button" style={{ ...btn, justifySelf: 'start', opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={() => void look()}>{busy ? 'Looking…' : 'What could explain this?'}</button>}
      {error && <p role="alert" style={{ margin: 0 }}>{error}</p>}
      {answer && answer.differenceCents === 0 && <p role="status" style={{ margin: 0 }}>The count matches what the sales say.</p>}
      {answer && answer.differenceCents !== 0 && <>
        <strong role="status">{answer.clues.length === 0 ? `No single entry comes to exactly ${money(answer.differenceCents)}. Count the drawer once more, then check the change that was given.` : `${answer.clues.length + answer.more === 1 ? 'One entry comes' : 'These come'} to exactly ${money(answer.differenceCents)}. Check ${answer.clues.length + answer.more === 1 ? 'it' : 'them'} first:`}</strong>
        {answer.clues.map((x, n) => (
          <div key={n} style={{ border: line, borderRadius: 10, padding: 12, display: 'grid', gap: 6 }}>
            {[x, ...(x.with ? [x.with] : [])].map(y => <div key={y.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontWeight: 600 }}><span style={{ overflowWrap: 'anywhere' }}>{y.what}, {time(y.at)}</span><span>{money(y.amountCents)}</span></div>)}
            <span>{x.why}</span>
            {onUse && <button type="button" style={{ ...btn, justifySelf: 'start' }} disabled={used === noteOf(x)} onClick={() => { onUse(noteOf(x)); setUsed(noteOf(x)) }}>{used === noteOf(x) ? 'Added to the note' : 'Add to the closing note'}</button>}
          </div>))}
        {answer.more > 0 && <span>And {answer.more} more of the same amount.</span>}
        {answer.clues.length > 0 && <span style={{ opacity: 0.85 }}>These only match the amount. They do not show what happened.</span>}
      </>}
    </div>
  )
}
