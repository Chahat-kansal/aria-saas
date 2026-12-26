'use client'
/** TEAM-2 — "Hours I would like": a range and about how many shifts a week. A wish the roster tries for, said as that. */
import { useCallback, useEffect, useState } from 'react'
import { sameWants, type WantsPair } from '@/lib/staff/hours-wanted'
import { readOr } from '@/lib/staff/timed-fetch'
import { Btn, Card, Failed, FIELD, fs, Label, Note, send, T, Title } from '@/components/staff-app/ui'
import { useWords } from '@/components/staff-app/words'

const URL = '/api/staff/portal/wants'
export default function WantsCard() {
  const { w } = useWords()
  const [d, setD] = useState<WantsPair | null>(null), [missed, setMissed] = useState(false), [f, setF] = useState({ min: '', max: '', shifts: '' }), [busy, setBusy] = useState(false), [said, setSaid] = useState<{ ok: boolean; t: string } | null>(null)
  const load = useCallback(async () => { const j = await readOr<WantsPair>(URL); setMissed(!j); if (j) { setD(j); setF({ min: String(j.person?.min ?? ''), max: String(j.person?.max ?? ''), shifts: String(j.person?.shifts ?? '') }) } }, [])
  useEffect(() => { void load() }, [load])
  const save = async () => {
    setBusy(true); setSaid(null)
    const r = await send(URL, 'POST', f)
    setBusy(false); setSaid(r.ok ? { ok: true, t: w('Saved. Your manager can see it.') } : { ok: false, t: r.error })
    if (r.ok) void load()
  }
  return (
    <section aria-label={w('Hours I would like')}>
      <Title>{w('Hours I would like')}</Title>
      {!d && missed ? <Failed what={w('The hours you want')} onTry={() => void load()} /> : <Card>
        <p style={{ fontSize: fs(15), lineHeight: 1.5, color: T.muted, margin: 0 }}>{w('A week. The roster tries for this. It is not a promise, and it does not change your contract.')}</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(5.5rem, 1fr))', gap: 8 }}>{([['min', 'At least, h'], ['max', 'At most, h'], ['shifts', 'Shifts']] as const).map(([k, t]) => <Label key={k} text={w(t)}><input inputMode="decimal" value={f[k]} disabled={!d} onChange={e => setF(v => ({ ...v, [k]: e.target.value }))} style={FIELD} /></Label>)}</div>
        {d?.owner && !sameWants(d.owner, d.person) && <p style={{ fontSize: fs(15), lineHeight: 1.5, margin: '12px 0 0', color: T.ink }}>{w('Your manager has set other hours for you, and the roster works to that: {hours}. Talk to them if it is not right.', { hours: ([['min', 'At least, h'], ['max', 'At most, h'], ['shifts', 'Shifts']] as const).flatMap(([k, t]) => (d.owner?.[k] == null ? [] : [`${w(t)}: ${d.owner[k]}`])).join(', ') })}</p>}
        <Btn style={{ width: '100%', marginTop: 14 }} disabled={!d} busy={busy} onClick={() => void save()}>{w('Save my hours')}</Btn>
        {said && <Note tone={said.ok ? 'good' : 'bad'}>{said.t}</Note>}
      </Card>}
    </section>
  )
}
