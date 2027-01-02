'use client'
/** MS-WATCH (M96) — each sale as it goes through, opened by choice. It looks again every 20 seconds while it is on the screen. The push is off until the owner turns it on here. */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useOwnerBusiness } from '../OwnerBusinessContext'
import { useReader } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { PushOptIn } from '@/components/owner-app/PushOptIn'
import { BORDER, INK, SUBTEXT } from '@/app/owner/theme'
import { dollars } from '@/lib/money/made'

interface Push { on: boolean; min: number; quiet_from: string; quiet_to: string }
interface Live { items: Array<{ id: string; at: string; text: string; back: boolean }>; revenue: number; sales: number; more: boolean; push: Push | null }
const small = { fontSize: 14, color: SUBTEXT, margin: '4px 0 0', lineHeight: 1.5 } as const, tap = { minHeight: 44, fontSize: 15, fontFamily: 'inherit', color: INK } as const
const field = { ...tap, fontSize: 16, border: '1px solid ' + BORDER, borderRadius: 10, padding: '0 10px', background: '#fff', boxSizing: 'border-box' } as const

export default function LivePage() {
  const business = useOwnerBusiness(), read = useReader(), [d, setD] = useState<Live | null>(null), [error, setError] = useState('')
  const reload = useCallback(async () => { try { setD(await read<Live>('/api/owner/live?business_id=' + encodeURIComponent(business.id), { what: 'today’s sales', fresh: true, quiet: true })); setError('') } catch (e) { setError((e as Error).message) } }, [business.id, read])
  useEffect(() => { void reload() }, [reload])
  useEffect(() => { const look = () => { if (document.visibilityState === 'visible') void reload() }; const t = setInterval(look, 20_000); document.addEventListener('visibilitychange', look); return () => { clearInterval(t); document.removeEventListener('visibilitychange', look) } }, [reload])
  return (
    <div style={{ padding: '12px 20px 28px', color: INK }}>
      <Link href={'/owner/' + business.slug} style={{ ...tap, display: 'inline-flex', alignItems: 'center', fontWeight: 600, textDecoration: 'none' }}>Back to Today</Link>
      <h1 style={{ fontSize: 28, fontWeight: 700, margin: '4px 0 0' }}>Each sale today</h1>
      {!d && !error && <p style={small}>Looking…</p>}
      {error && <p role="alert" style={{ ...small, color: INK }}>{error} <button type="button" onClick={() => void reload()} style={{ ...tap, background: 'none', border: 'none', textDecoration: 'underline' }}>Try again</button></p>}
      {d && <>
        <p style={small}>{d.sales === 0 ? 'No sales yet today.' : `${dollars(d.revenue)} from ${d.sales} ${d.sales === 1 ? 'sale' : 'sales'}, before refunds.`}</p>
        <ul aria-label="Sales, newest first" style={{ listStyle: 'none', margin: '12px 0 0', padding: 0 }}>{d.items.map(i => (
          <li key={i.id} style={{ display: 'flex', gap: 14, alignItems: 'baseline', padding: '11px 0', borderTop: '1px solid ' + BORDER, fontSize: 15, lineHeight: 1.45 }}>
            <span style={{ color: SUBTEXT, fontSize: 13, flex: '0 0 62px', fontVariantNumeric: 'tabular-nums' }}>{new Date(i.at).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })}</span>
            <span style={{ minWidth: 0, overflowWrap: 'anywhere', color: i.back ? '#b91c1c' : INK }}>{i.text}</span>
          </li>))}</ul>
        {d.more && <p style={small}>These are the newest 60. The rest are in Sales history on the till.</p>}
        {d.push && <PushSetting key={JSON.stringify(d.push)} was={d.push} businessId={business.id} onSaved={() => void reload()} />}
      </>}
    </div>
  )
}

function PushSetting({ was, businessId, onSaved }: { was: Push; businessId: string; onSaved: () => void }) {
  const [on, setOn] = useState(was.on), [min, setMin] = useState(String(was.min)), [from, setFrom] = useState(was.quiet_from), [to, setTo] = useState(was.quiet_to), [busy, setBusy] = useState(false), [said, setSaid] = useState('')
  const n = Number(min), good = min.trim() !== '' && Number.isFinite(n) && n >= 0 && !!from && !!to, changed = on !== was.on || n !== was.min || from !== was.quiet_from || to !== was.quiet_to
  const save = async () => {
    setBusy(true); setSaid('')
    const r = await saveFetch('/api/owner/live', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: businessId, on, min: n, quiet_from: from, quiet_to: to }) }).catch(() => null)
    setBusy(false); if (r?.ok) onSaved(); else setSaid('That wasn’t saved. Try again.')
  }
  return (
    <section aria-label="Tell my phone" style={{ marginTop: 24, borderTop: '1px solid ' + BORDER, paddingTop: 16 }}>
      <h2 style={{ fontSize: 17, fontWeight: 700, margin: 0 }}>Tell my phone about sales</h2>
      <label style={{ ...tap, display: 'flex', alignItems: 'center', gap: 12, marginTop: 6 }}><input type="checkbox" checked={on} onChange={e => setOn(e.target.checked)} style={{ width: 22, height: 22 }} />{on ? 'On' : 'Off'}</label>
      {on && <>
        <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 8, fontSize: 15 }}>Only sales of this much or more<span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>$<input aria-label="Smallest sale in dollars" inputMode="decimal" value={min} onChange={e => setMin(e.target.value.replace(/[^\d.]/g, ''))} style={{ ...field, width: 88, textAlign: 'right' }} /></span></label>
        {([['Quiet from', from, setFrom], ['Quiet to', to, setTo]] as const).map(([label, v, set]) => <label key={label} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 10, fontSize: 15 }}>{label}<input type="time" value={v} onChange={e => set(e.target.value)} style={field} /></label>)}
        <p style={{ ...small, fontSize: 13 }}>At most one message every 5 minutes, however many sales there were. Nothing in the quiet hours.</p>
      </>}
      {(changed || said) && <button type="button" disabled={busy || !good} onClick={() => void save()} style={{ ...tap, width: '100%', marginTop: 12, border: 'none', borderRadius: 999, background: INK, color: '#fff', fontWeight: 600, opacity: busy || !good ? 0.6 : 1 }}>{busy ? 'Saving…' : 'Save'}</button>}
      {said && <p role="alert" style={{ ...small, color: '#b91c1c' }}>{said}</p>}
      {was.on && <PushOptIn businessId={businessId} />}
    </section>
  )
}
