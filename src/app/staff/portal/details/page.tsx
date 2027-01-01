'use client'
/**
 * TEAM-2 — my details. Everyday ones save at once. A new bank account or super fund is a request: pay keeps going to the old one
 * until the manager confirms it. A tax file number is never asked for here.
 */
import { useCallback, useEffect, useState } from 'react'
import type { MyDetails } from '@/lib/staff/self-service'
import { Btn, Card, dayWords, Failed, FIELD, fs, Group, Label, Note, PageTop, send, Sheet, Skeleton, T, Title } from '@/components/staff-app/ui'

const URL = '/api/staff/portal/me'
const pick = (on: boolean): React.CSSProperties => ({ minHeight: 48, flex: 1, padding: '6px 12px', borderRadius: 12, fontSize: fs(15), fontFamily: 'inherit', cursor: 'pointer', background: on ? T.deep : '#fff', color: on ? '#fff' : T.ink, border: '1px solid ' + (on ? T.deep : T.rim) })
const FIELDS = [['preferred_name', 'What people call you', 'text'], ['mobile', 'Mobile', 'tel'], ['personal_email', 'Email', 'email'], ['emergency_contact_name', 'Emergency contact', 'text'], ['emergency_contact_phone', 'Their number', 'tel'], ['emergency_contact_relationship', 'Who they are to you', 'text']] as const

export default function DetailsPage() {
  const [d, setD] = useState<MyDetails | null>(null), [failed, setFailed] = useState(false), [f, setF] = useState<Record<string, string>>({}), [busy, setBusy] = useState(''), [err, setErr] = useState(''), [said, setSaid] = useState(''), [sheet, setSheet] = useState<'bank' | 'super' | 'tax' | null>(null)
  const load = useCallback(async () => {
    try { const r = await fetch(URL); if (!r.ok) throw new Error(); const j = await r.json() as { mine: MyDetails }; setD(j.mine); setF(Object.fromEntries(Object.entries(j.mine.details).map(([k, v]) => [k, v ?? '']))); setFailed(false) } catch { setFailed(true) }
  }, [])
  useEffect(() => { void load() }, [load])
  const shut = useCallback(() => { setSheet(null); setErr('') }, [])
  const go = async (key: string, body: Record<string, unknown>, ok: string) => { setBusy(key); setErr(''); setSaid(''); const r = await send(URL, 'POST', body); setBusy(''); if (r.ok) { setSheet(null); setSaid(ok); await load() } else setErr(r.error) }
  if (!d) return <div><PageTop title="My details" sub="Only you and your manager see these." />{failed ? <Failed what="Your details" onTry={() => void load()} /> : <Skeleton blocks={[320, 120, 120]} />}</div>
  const was = d.details as Record<string, string | null>, changed = [...FIELDS.map(x => x[0]), 'date_of_birth'].filter(k => (f[k] ?? '') !== (was[k] ?? ''))
  const wait = d.bank.request?.status === 'waiting' ? d.bank.request : null, fundWait = d.fund.request?.status === 'waiting' ? d.fund.request : null, tax = d.tax.form
  return (
    <div>
      <PageTop title="My details" sub="Only you and your manager see these." />
      {said && <Note tone="good">{said}</Note>}{err && !sheet && <Note>{err}</Note>}
      <Card>
        <p style={{ margin: 0, fontSize: fs(16), fontWeight: 600, color: T.ink }}>{d.details.first_name} {d.details.last_name}</p>
        {FIELDS.map(([k, t, type]) => <Label key={k} text={t}><input data-testid={k === 'mobile' ? 'my-mobile' : undefined} type={type} value={f[k] ?? ''} onChange={e => setF({ ...f, [k]: e.target.value })} style={FIELD} /></Label>)}
        {d.details.date_of_birth ? <p style={{ margin: '14px 0 0', fontSize: fs(16), color: T.ink }}><span style={{ display: 'block', marginBottom: 6, fontSize: fs(14.5), fontWeight: 500 }}>Date of birth</span>{dayWords(d.details.date_of_birth, { day: 'numeric', month: 'long', year: 'numeric' })}</p> : <Label text="Date of birth"><input type="date" value={f.date_of_birth ?? ''} onChange={e => setF({ ...f, date_of_birth: e.target.value })} style={FIELD} /></Label>}
        <Btn data-testid="details-save" style={{ width: '100%', marginTop: 16 }} disabled={!changed.length} busy={busy === 'details'} onClick={() => void go('details', { do: 'details', ...Object.fromEntries(changed.map(k => [k, f[k]])) }, 'Saved.')}>Save</Btn>
      </Card>

      <Title>Where your pay goes</Title>
      <Card>
        <p style={{ margin: 0, fontSize: fs(15.5), color: T.ink, lineHeight: 1.5 }}>{d.bank.on_file ? <>{d.bank.on_file.name ?? 'Account'}<br />BSB {d.bank.on_file.bsb ?? 'not on file'}, account ending {d.bank.on_file.account.slice(-3)}</> : 'No bank account on file yet.'}</p>
        {wait ? <><div data-testid="money-waiting"><Note tone="warn">You asked to change this to the account ending {wait.account?.slice(-3)} on {dayWords(wait.asked_at)}. Your pay still goes to {d.bank.on_file ? 'the account above' : 'nowhere'} until your manager confirms it. They may ring you or ask you in person.</Note></div><Btn kind="plain" style={{ width: '100%', marginTop: 10 }} busy={busy === 'wb'} onClick={() => void go('wb', { do: 'withdraw', what: 'bank' }, 'Taken back. Nothing has changed.')}>Take it back</Btn></>
          : <>{d.bank.request?.status === 'refused' && <Note tone="warn">Your manager did not confirm your last change. Talk to them.</Note>}<Btn kind="soft" style={{ width: '100%', marginTop: 12 }} onClick={() => setSheet('bank')}>{d.bank.on_file ? 'Change it' : 'Add an account'}</Btn></>}
      </Card>

      <Title>Super</Title>
      <Card>
        <p style={{ margin: 0, fontSize: fs(15.5), color: T.ink }}>{d.fund.on_file ? <>{d.fund.on_file.name}{d.fund.on_file.member_number ? `, member ending ${d.fund.on_file.member_number.slice(-3)}` : ''}</> : 'No super fund on file yet.'}</p>
        {fundWait ? <><div data-testid="money-waiting"><Note tone="warn">You asked to change this to {fundWait.name}. It changes when your manager confirms it.</Note></div><Btn kind="plain" style={{ width: '100%', marginTop: 10 }} busy={busy === 'ws'} onClick={() => void go('ws', { do: 'withdraw', what: 'super' }, 'Taken back. Nothing has changed.')}>Take it back</Btn></> : <Btn kind="soft" style={{ width: '100%', marginTop: 12 }} onClick={() => setSheet('super')}>{d.fund.on_file ? 'Change it' : 'Add your fund'}</Btn>}
      </Card>

      <Title>Tax</Title>
      <Card>
        <p style={{ margin: 0, fontSize: fs(15.5), color: T.ink, lineHeight: 1.5 }}>{tax ? <>Filled in {dayWords(tax.declared_at)}. {tax.residency === 'resident' ? 'Australian resident' : tax.residency === 'foreign' ? 'Foreign resident' : 'Working holiday maker'}, {tax.threshold ? 'claiming' : 'not claiming'} the tax-free threshold here{tax.study_loan ? ', with a study loan' : ''}. {tax.applied_at ? 'Your manager has seen it.' : 'Waiting for your manager.'}</> : 'Your tax questions are not filled in yet.'}</p>
        <p style={{ margin: '8px 0 0', fontSize: fs(14), color: T.muted, lineHeight: 1.45 }}>Tax file number: {d.tax.number_on_file ? 'on file.' : 'not on file. Give it to your manager in person or on the ATO’s form. Never send it in a message.'}</p>
        <Btn kind="soft" style={{ width: '100%', marginTop: 12 }} onClick={() => setSheet('tax')}>{tax ? 'Change my answers' : 'Answer the questions'}</Btn>
      </Card>

      <Title>Years here</Title>
      <Card>
        <label style={{ display: 'flex', gap: 12, alignItems: 'center', minHeight: 48, fontSize: fs(15.5), color: T.ink, lineHeight: 1.45 }}><input data-testid="years-shown" type="checkbox" checked={d.years_shown !== false} disabled={busy === 'years'} onChange={e => void go('years', { do: 'years', on: e.target.checked }, e.target.checked ? 'On. Your team sees it on the day.' : 'Off. Nobody is told.')} style={{ width: 22, height: 22, flexShrink: 0 }} />Tell the team when I have been here another year</label>
      </Card>

      {sheet === 'bank' && <Bank err={err} busy={busy === 'bank'} onClose={shut} onSave={b => void go('bank', { do: 'bank', ...b }, 'Asked. Your pay goes to the old account until your manager confirms it.')} />}
      {sheet === 'super' && <Super err={err} busy={busy === 'super'} onClose={shut} onSave={b => void go('super', { do: 'super', ...b }, 'Asked. It changes when your manager confirms it.')} />}
      {sheet === 'tax' && <Tax err={err} busy={busy === 'tax'} onClose={shut} onSave={b => void go('tax', { do: 'tax', ...b }, 'Sent to your manager.')} />}
    </div>
  )
}
type P = { err: string; busy: boolean; onClose: () => void; onSave: (b: Record<string, unknown>) => void }
function Bank({ err, busy, onClose, onSave }: P) {
  const [name, setName] = useState(''), [bsb, setBsb] = useState(''), [account, setAccount] = useState('')
  return <Sheet title="New bank account" onClose={onClose}><p style={{ margin: 0, fontSize: fs(15), color: T.muted, lineHeight: 1.45 }}>Your manager checks this with you before any pay goes to it. That stops someone else moving your pay.</p><Label text="Name on the account"><input value={name} onChange={e => setName(e.target.value)} autoComplete="off" style={FIELD} /></Label><Label text="BSB"><input inputMode="numeric" value={bsb} onChange={e => setBsb(e.target.value.replace(/[^\d-]/g, '').slice(0, 7))} autoComplete="off" style={FIELD} /></Label><Label text="Account number"><input inputMode="numeric" value={account} onChange={e => setAccount(e.target.value.replace(/\D/g, '').slice(0, 9))} autoComplete="off" style={FIELD} /></Label><Btn style={{ width: '100%', marginTop: 16 }} busy={busy} disabled={!name || !bsb || !account} onClick={() => onSave({ name, bsb, account })}>Ask to change it</Btn>{err && <Note>{err}</Note>}</Sheet>
}
function Super({ err, busy, onClose, onSave }: P) {
  const [name, setName] = useState(''), [usi, setUsi] = useState(''), [member_number, setMember] = useState('')
  return <Sheet title="Your super fund" onClose={onClose}><Label text="Fund name"><input value={name} onChange={e => setName(e.target.value)} style={FIELD} /></Label><Label text="USI (on your statement or the fund’s website)"><input value={usi} onChange={e => setUsi(e.target.value)} style={FIELD} /></Label><Label text="Member number"><input value={member_number} onChange={e => setMember(e.target.value)} style={FIELD} /></Label><Btn style={{ width: '100%', marginTop: 16 }} busy={busy} disabled={!name || !usi || !member_number} onClick={() => onSave({ name, usi, member_number })}>Ask to use this fund</Btn>{err && <Note>{err}</Note>}</Sheet>
}
function Tax({ err, busy, onClose, onSave }: P) {
  const [residency, setR] = useState(''), [threshold, setT] = useState<boolean | null>(null), [study_loan, setS] = useState<boolean | null>(null), [agree, setA] = useState(false)
  const yn = (v: boolean | null, set: (b: boolean) => void, off = false) => <div style={{ display: 'flex', gap: 8 }}><button type="button" disabled={off} aria-pressed={v === true} onClick={() => set(true)} style={{ ...pick(v === true), opacity: off ? 0.5 : 1 }}>Yes</button><button type="button" aria-pressed={v === false} onClick={() => set(false)} style={pick(v === false)}>No</button></div>
  return <Sheet title="Tax questions" onClose={onClose}><p style={{ margin: 0, fontSize: fs(15), color: T.muted, lineHeight: 1.45 }}>These are the questions on the ATO’s tax file number declaration, without the number itself. If you are not sure, check ato.gov.au.</p>
    <Group text="For tax, you are"><div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{([['resident', 'An Australian resident'], ['foreign', 'A foreign resident'], ['working_holiday', 'A working holiday maker (417 or 462 visa)']] as const).map(([v, t]) => <button type="button" key={v} aria-pressed={residency === v} onClick={() => { setR(v); if (v !== 'resident') setT(false) }} style={pick(residency === v)}>{t}</button>)}</div></Group>
    <Group text="Claim the tax-free threshold from this job? Answer No if you claim it from another job.">{yn(threshold, setT, residency !== '' && residency !== 'resident')}</Group>
    <Group text="Do you have a study or training loan (HELP, VSL, SSL or similar)?">{yn(study_loan, setS)}</Group>
    <label style={{ display: 'flex', gap: 12, alignItems: 'center', minHeight: 48, marginTop: 12, fontSize: fs(15), color: T.ink }}><input type="checkbox" checked={agree} onChange={e => setA(e.target.checked)} style={{ width: 22, height: 22, flexShrink: 0 }} />What I have answered is true and correct</label>
    <Btn style={{ width: '100%', marginTop: 12 }} busy={busy} disabled={!residency || threshold === null || study_loan === null || !agree} onClick={() => onSave({ residency, threshold, study_loan, agree })}>Send to my manager</Btn>{err && <Note>{err}</Note>}</Sheet>
}
