'use client'
/** TEAM-2 — owner sections of /staff/setup: money details waiting for a yes, and the skills open shifts can ask for. */
import { useCallback, useEffect, useState } from 'react'
import { useStepUp } from '@/components/security/useStepUp'
import type { MoneyRequest } from '@/lib/staff/self-service'
import { Btn, Card, dayWords, FIELD, Label, Note, send, T, Title } from './ui'

const URL = '/api/staff/money-details'
export function MoneyDetails() {
  const [d, setD] = useState<{ requests: MoneyRequest[]; text: { on: boolean; words: string } } | null>(null), [busy, setBusy] = useState(''), [err, setErr] = useState(''), [said, setSaid] = useState(''), [sure, setSure] = useState(''), [words, setWords] = useState('')
  const { stepUpFetch, sheet } = useStepUp('Changing where someone’s pay or super goes. Confirm it is you.')
  const load = useCallback(async () => { try { const r = await fetch(URL); if (r.ok) { const j = await r.json() as NonNullable<typeof d>; setD(j); setWords(j.text.words) } } catch { /* the rest of the page still works */ } }, [])
  useEffect(() => { void load() }, [load])
  if (!d) return null
  const decide = async (q: MoneyRequest, what: 'bank' | 'super' | 'tax', yes: boolean, asked_at: string) => {
    const k = q.staff_id + what + yes; setBusy(k); setErr(''); setSaid('')
    try {
      const r = await stepUpFetch(URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ staff_id: q.staff_id, what, yes, asked_at }) }), j = await r.json().catch(() => ({})) as { error?: string }
      if (r.ok) setSaid(yes ? 'Confirmed. They have been told.' : what === 'tax' ? 'Marked as seen. Nothing in pay changed.' : 'Not confirmed. Nothing changed, and they have been told.')
      else setErr(r.status === 428 ? 'Not confirmed: we need to know it is you first.' : j.error ?? 'That did not save. Please try again.')
    } catch { setErr('No connection. Nothing changed.') }
    setSure(''); setBusy(''); await load()
  }
  const line = { borderTop: '1px solid ' + T.line, paddingTop: 12, marginTop: 12 }
  return (
    <>
      <Title>Bank, super and tax to check</Title>
      {sheet}{said && <Note tone="good">{said}</Note>}{err && <Note>{err}</Note>}
      {!d.requests.length && <Card><p style={{ margin: 0, fontSize: 15, color: T.muted, lineHeight: 1.5 }}>Nothing to check. When someone enters a new bank account or super fund it waits here, and their pay keeps going to the old one until you confirm.</p></Card>}
      {d.requests.map(q => (
        <Card key={q.staff_id} accent={q.warnings.length ? T.red : '#d79a3f'} style={{ marginBottom: 12 }}>
          <b style={{ fontSize: 16, color: T.ink }}>{q.name}</b>
          {q.warnings.map(w => <Note key={w}>{w}</Note>)}
          {(q.bank || q.fund) && <p style={{ margin: '10px 0 0', fontSize: 15, color: T.ink, lineHeight: 1.5 }}><b>Before you say yes, ask them.</b> In person, or ring {q.ring ? <a href={`tel:${q.ring.replace(/\s/g, '')}`} style={{ color: T.deep, fontWeight: 700, display: 'inline-flex', alignItems: 'center', minHeight: 44 }}>{q.ring}</a> : 'a number you already have'}. Not by replying to a message.</p>}
          {q.bank && <div style={line}><p style={{ margin: 0, fontSize: 15, color: T.ink, lineHeight: 1.5 }}>New bank account, asked {dayWords(q.bank.asked_at)}<br />{q.bank.name}, BSB {q.bank.bsb}, account <b>{q.bank.account}</b>{q.bank.old ? <><br /><span style={{ color: T.muted }}>Now: ending {q.bank.old.slice(-3)}</span></> : ''}</p><Ask k={q.staff_id + 'bank'} sure={sure} setSure={setSure} busy={busy} word="I have asked them. Pay this account" onYes={() => void decide(q, 'bank', true, q.bank!.asked_at)} onNo={() => void decide(q, 'bank', false, q.bank!.asked_at)} /></div>}
          {q.fund && <div style={line}><p style={{ margin: 0, fontSize: 15, color: T.ink, lineHeight: 1.5 }}>New super fund, asked {dayWords(q.fund.asked_at)}<br />{q.fund.name}, USI {q.fund.usi}, member {q.fund.member_number}{q.fund.old ? <><br /><span style={{ color: T.muted }}>Now: {q.fund.old}</span></> : ''}</p><Ask k={q.staff_id + 'super'} sure={sure} setSure={setSure} busy={busy} word="I have asked them. Use this fund" onYes={() => void decide(q, 'super', true, q.fund!.asked_at)} onNo={() => void decide(q, 'super', false, q.fund!.asked_at)} /></div>}
          {q.tax && <div style={line}><p style={{ margin: 0, fontSize: 15, color: T.ink, lineHeight: 1.5 }}>Tax form, {dayWords(q.tax.declared_at)}: {q.tax.residency === 'resident' ? 'Australian resident' : q.tax.residency === 'foreign' ? 'foreign resident' : 'working holiday maker'}, {q.tax.threshold ? 'claims' : 'does not claim'} the tax-free threshold here{q.tax.study_loan ? ', has a study loan' : ''}.</p><div style={{ display: 'flex', gap: 10, marginTop: 10 }}><Btn style={{ flex: 1 }} busy={busy === q.staff_id + 'taxtrue'} onClick={() => void decide(q, 'tax', true, q.tax!.declared_at)}>Use it for their pay</Btn><Btn kind="plain" busy={busy === q.staff_id + 'taxfalse'} onClick={() => void decide(q, 'tax', false, q.tax!.declared_at)}>Just mark as seen</Btn></div></div>}
        </Card>
      ))}
      <Card style={{ marginTop: 12 }}>
        <label style={{ display: 'flex', gap: 12, alignItems: 'center', minHeight: 48, fontSize: 15, color: T.ink, lineHeight: 1.4 }}><input type="checkbox" checked={d.text.on} style={{ width: 22, height: 22, flexShrink: 0 }} onChange={async e => { const on = e.target.checked, r = await send(URL, 'POST', { text: { on, words } }); if (r.ok) await load(); else setErr(r.error) }} />Also text the person’s old number when a new bank account is asked for (off unless you tick this)</label>
        <Label text="The text they get"><textarea rows={3} value={words} onChange={e => setWords(e.target.value.slice(0, 300))} style={{ ...FIELD, resize: 'vertical' }} /></Label>
        {words !== d.text.words && <Btn kind="soft" style={{ marginTop: 10 }} onClick={async () => { const r = await send(URL, 'POST', { text: { on: d.text.on, words } }); if (r.ok) { setSaid('Wording saved.'); await load() } else setErr(r.error) }}>Save wording</Btn>}
      </Card>
    </>
  )
}
/** Two taps for a yes: the second one says what it does. */
function Ask({ k, sure, setSure, busy, word, onYes, onNo }: { k: string; sure: string; setSure: (k: string) => void; busy: string; word: string; onYes: () => void; onNo: () => void }) {
  return sure === k ? <><Btn style={{ width: '100%', marginTop: 10 }} busy={busy === k + 'true'} onClick={onYes}>{word}</Btn><Btn kind="plain" style={{ width: '100%', marginTop: 8 }} onClick={() => setSure('')}>Not yet</Btn></>
    : <div style={{ display: 'flex', gap: 10, marginTop: 10 }}><Btn style={{ flex: 1 }} onClick={() => setSure(k)}>Confirm…</Btn><Btn kind="warn" style={{ flex: 1 }} busy={busy === k + 'false'} onClick={onNo}>This is not right</Btn></div>
}

interface Skills { skills: Array<{ id: string; name: string }>; people: Array<{ id: string; name: string; skills: string[] }> }
export function SkillsList() {
  const [d, setD] = useState<Skills | null>(null), [open, setOpen] = useState(''), [name, setName] = useState(''), [err, setErr] = useState('')
  const load = useCallback(async () => { try { const r = await fetch('/api/staff/bids'); if (r.ok) setD(await r.json() as Skills) } catch { /* rest of the page still works */ } }, [])
  useEffect(() => { void load() }, [load])
  if (!d) return null
  const go = async (body: Record<string, unknown>) => { setErr(''); const r = await send('/api/staff/bids', 'POST', body); if (r.ok) await load(); else setErr(r.error); return r.ok }
  return (
    <>
      <Title>Skills</Title>
      <Card>
        <p style={{ margin: 0, fontSize: 15, color: T.ink, lineHeight: 1.5 }}>An open shift can ask for one of these. Only people who have it can put their hand up. Certificates like RSA are kept under each person’s certificates.</p>
        {d.skills.map(s => { const n = d.people.filter(p => p.skills.includes(s.id)).length; return (
          <div key={s.id} style={{ borderTop: '1px solid ' + T.line, marginTop: 10 }}>
            <button type="button" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? '' : s.id)} style={{ display: 'flex', width: '100%', justifyContent: 'space-between', alignItems: 'center', minHeight: 50, background: 'none', border: 'none', padding: 0, textAlign: 'left', gap: 10, fontFamily: 'inherit', fontSize: 15.5, color: T.ink, cursor: 'pointer' }}><b>{s.name}</b><span style={{ color: T.muted }}>{n} {n === 1 ? 'person' : 'people'} ›</span></button>
            {open === s.id && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, paddingBottom: 10 }}>{d.people.map(p => { const has = p.skills.includes(s.id); return <button type="button" key={p.id} aria-pressed={has} onClick={() => void go({ staff_id: p.id, skill_id: s.id, has: !has })} style={{ minHeight: 44, padding: '0 14px', borderRadius: 12, fontSize: 15, fontFamily: 'inherit', cursor: 'pointer', background: has ? T.deep : '#fff', color: has ? '#fff' : T.ink, border: '1px solid ' + (has ? T.deep : '#cfd9d3') }}>{has ? '✓ ' : ''}{p.name}</button> })}</div>}
          </div>) })}
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}><div style={{ flex: 1 }}><Label text="Add a skill"><input value={name} onChange={e => setName(e.target.value.slice(0, 60))} placeholder="Coffee machine" style={FIELD} /></Label></div><Btn disabled={!name.trim()} onClick={async () => { if (await go({ skill: name })) setName('') }}>Add</Btn></div>
        {err && <Note>{err}</Note>}
      </Card>
    </>
  )
}
