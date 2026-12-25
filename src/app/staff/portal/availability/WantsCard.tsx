'use client'
/** TEAM-2 — "Hours I would like": a range and about how many shifts a week. A wish the roster tries for, said as that. */
import { useEffect, useState } from 'react'
import { sameWants, wantsWords, type WantsPair } from '@/lib/staff/hours-wanted'

const INK = '#1d2a24', MUTED = '#5c6e65', LINE = '#e6ece8'
export default function WantsCard() {
  const [d, setD] = useState<WantsPair | null>(null), [f, setF] = useState({ min: '', max: '', shifts: '' }), [busy, setBusy] = useState(false), [said, setSaid] = useState<{ ok: boolean; t: string } | null>(null)
  const load = () => fetch('/api/staff/portal/wants').then(r => (r.ok ? r.json() : Promise.reject(new Error()))).then((j: WantsPair) => { setD(j); setF({ min: String(j.person?.min ?? ''), max: String(j.person?.max ?? ''), shifts: String(j.person?.shifts ?? '') }) }).catch(() => setSaid({ ok: false, t: 'The hours you want could not be loaded.' }))
  useEffect(() => { void load() }, [])
  const save = async () => {
    setBusy(true); setSaid(null)
    const r = await fetch('/api/staff/portal/wants', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(f) }).catch(() => null), j = r ? await r.json().catch(() => ({})) as { error?: string } : {}
    setBusy(false); setSaid(r?.ok ? { ok: true, t: 'Saved. Your manager can see it.' } : { ok: false, t: !r ? 'No connection. Try again.' : r.status < 500 && j.error ? j.error : 'That did not save. Try again.' })
    if (r?.ok) void load()
  }
  return (
    <section aria-label="Hours I would like" style={{ background: '#fff', borderRadius: 14, border: '1px solid ' + LINE, padding: 16, marginBottom: 22, color: INK }}>
      <h2 style={{ fontSize: 17, fontWeight: 700, margin: 0 }}>Hours I would like</h2>
      <p style={{ fontSize: 14.5, lineHeight: 1.5, color: MUTED, margin: '4px 0 10px' }}>A week. The roster tries for this. It is not a promise, and it does not change your contract.</p>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>{([['min', 'At least, h'], ['max', 'At most, h'], ['shifts', 'Shifts']] as const).map(([k, t]) => <label key={k} style={{ fontSize: 14, color: MUTED }}>{t}<input inputMode="decimal" value={f[k]} disabled={!d} onChange={e => setF(v => ({ ...v, [k]: e.target.value }))} style={{ display: 'block', width: '100%', boxSizing: 'border-box', minHeight: 46, marginTop: 4, fontSize: 16, borderRadius: 10, border: '1px solid #c9d5cd', background: '#fff', color: INK, padding: '0 10px' }} /></label>)}</div>
      {d?.owner && !sameWants(d.owner, d.person) && <p style={{ fontSize: 14.5, lineHeight: 1.5, margin: '10px 0 0' }}>Your manager has {wantsWords(d.owner)} for you, and the roster works to that. Talk to them if it is not right.</p>}
      <button type="button" disabled={busy || !d} onClick={() => void save()} style={{ marginTop: 12, minHeight: 46, width: '100%', borderRadius: 11, border: 'none', background: '#2D5240', color: '#fff', fontSize: 15.5, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }}>{busy ? 'Saving…' : 'Save my hours'}</button>
      {said && <p role={said.ok ? 'status' : 'alert'} style={{ fontSize: 14.5, margin: '10px 0 0', color: said.ok ? '#2D5240' : '#9a3412' }}>{said.t}</p>}
    </section>
  )
}
