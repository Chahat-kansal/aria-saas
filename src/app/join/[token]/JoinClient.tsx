'use client'
/**
 * TEAM-3 — six short steps a new starter does on their own phone. One is open at a time; each is saved as it is finished, so
 * they can stop and come back. Nothing they typed is shown back, and no tax file number is asked for.
 */
import { useCallback, useEffect, useState } from 'react'
import { ShopLogo } from '@/components/brand/ShopLogo'
import { formatAuDate } from '@/lib/date-au'
import { AGREE_WORDS } from '@/lib/staff/onboarding'
import { SignaturePad } from '@/components/staff/SignaturePad'
import { Go, pField as field, Pick, pLab as lab, pText as p, Shell, T } from '@/components/staff/public-ui'

interface Doc { id: string; name: string; kind: string; text: string; hash: string; signed_at: string | null }
interface Data {
  business: string; abn: string | null; logo_url: string | null; first_name: string; position: string; start_date: string | null; expires_on: string; finished: boolean
  steps: Array<{ id: string; label: string; done: boolean }>; first_shift: string; bank_last3: string | null; bank_on_file: boolean; tax: string | null; super: string | null
  default_fund: { name: string; usi: string } | null; checklist: string[]; statements: Array<{ id: string; name: string; url: string; opened: boolean; have_it: boolean }>; docs: Doc[]
}
type Save = (body: Record<string, unknown>) => Promise<boolean>

export function JoinClient({ token }: { token: string }) {
  const [d, setD] = useState<Data | null>(null), [gone, setGone] = useState(''), [open, setOpen] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const load = useCallback(async (move = true) => {
    try {
      const r = await fetch('/api/public/join/' + token), j = await r.json() as Data & { error?: string }
      if (!r.ok) { setGone(j.error || 'This page could not be loaded.'); return }
      setD(j); if (move) setOpen(j.steps.find(s => !s.done)?.id ?? '')
    } catch { setGone('This page could not be loaded. Check your signal and try again.') }
  }, [token])
  useEffect(() => { void load() }, [load])
  const save: Save = async body => {
    setBusy(true); setErr('')
    try {
      const r = await fetch('/api/public/join/' + token, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const j = await r.json().catch(() => ({})) as { error?: string }
      if (!r.ok) { setErr(j.error && !/_|expected|invalid_/i.test(j.error) ? j.error : 'Something is missing or not right. Check what you typed and try again.'); return false }
      await load(body.step !== 'statement' || body.have_it === true); return true
    } catch { setErr('That did not save: the connection dropped. Try again.'); return false } finally { setBusy(false) }
  }
  const shell = (c: React.ReactNode) => <Shell>{c}</Shell>
  if (gone) return shell(<><h1 style={{ fontWeight: 700, fontSize: 24 }}>This link isn’t working</h1><p style={p}>{gone}</p></>)
  if (!d) return shell(<div aria-busy="true" aria-label="Loading" style={{ height: 260, borderRadius: 16, background: '#E3EAE5' }} />)
  const left = d.steps.filter(s => !s.done).length
  return shell(<>
    <ShopLogo name={d.business} src={d.logo_url} size={56} style={{ marginBottom: 10 }} />
    <p style={{ fontSize: 15, fontWeight: 600, color: T.muted, margin: 0 }}>{d.business}</p>
    <h1 style={{ fontWeight: 700, fontSize: 27, lineHeight: 1.2, margin: '4px 0 8px' }}>{d.finished ? `All done, ${d.first_name}` : `Welcome, ${d.first_name}`}</h1>
    <p style={{ ...p, marginTop: 0 }}>{d.position}{d.start_date ? `, starting ${formatAuDate(d.start_date)}` : ''}. {d.finished ? 'Your paperwork is in. Bring the things listed below on your first day.' : `${left} ${left === 1 ? 'thing' : 'things'} to do. Each one saves when you finish it. The link works until ${formatAuDate(d.expires_on)}.`}</p>
    {d.steps.map((s, i) => {
      const isOpen = open === s.id
      return (
        <section key={s.id} style={{ background: T.card, border: '1px solid ' + T.line, borderRadius: 16, marginTop: 10 }}>
          <button type="button" aria-expanded={isOpen} onClick={() => { setErr(''); setOpen(isOpen ? '' : s.id) }} style={{ width: '100%', minHeight: 60, display: 'flex', alignItems: 'center', gap: 12, padding: '10px 16px', background: 'none', border: 'none', color: T.ink, fontFamily: 'inherit', fontSize: 17, fontWeight: 600, textAlign: 'left', cursor: 'pointer' }}>
            <span aria-hidden style={{ width: 28, height: 28, borderRadius: 14, display: 'grid', placeItems: 'center', fontSize: 14.5, flexShrink: 0, background: s.done ? T.green : '#E3EAE5', color: s.done ? '#fff' : T.ink }}>{s.done ? '✓' : i + 1}</span>
            <span style={{ flex: 1 }}>{s.label}</span><span style={{ fontSize: 14, fontWeight: 500, color: T.muted }}>{s.done ? 'Done' : ''}</span>
          </button>
          {isOpen && <div style={{ padding: '0 16px 18px' }}>
            {s.id === 'details' && <Details done={s.done} busy={busy} save={save} />}
            {s.id === 'statements' && <Statements d={d} busy={busy} save={save} />}
            {s.id === 'sign' && <Sign d={d} token={token} busy={busy} save={save} />}
            {s.id === 'bank' && <Bank d={d} busy={busy} save={save} />}
            {s.id === 'tax' && <Tax d={d} busy={busy} save={save} />}
            {s.id === 'super' && <Super d={d} busy={busy} save={save} />}
            {err && <p role="alert" style={{ ...p, color: T.red, fontWeight: 600 }}>{err}</p>}
          </div>}
        </section>
      )
    })}
    <section style={{ background: T.card, border: '1px solid ' + T.line, borderRadius: 16, marginTop: 18, padding: 16 }}>
      <h2 style={{ fontWeight: 700, fontSize: 17, margin: 0 }}>For your first day</h2>
      {d.first_shift && <p style={{ ...p, whiteSpace: 'pre-wrap' }}>{d.first_shift}</p>}
      <p style={p}>Bring something that shows you can work in Australia, such as your passport, birth certificate or citizenship certificate. {d.business} looks at it and hands it back. Do not send a photo of it here.</p>
      {d.checklist.length > 0 && <p style={{ ...p, marginBottom: 0 }}>On the day: {d.checklist.map(c => c.toLowerCase()).join('; ')}.</p>}
    </section>
    <p style={{ fontSize: 14, color: T.muted, lineHeight: 1.5, marginTop: 18 }}>What you enter goes to {d.business} so they can employ and pay you. Keep this link to yourself. Nothing you type is shown again on this page.</p>
  </>)
}

function Details({ done, busy, save }: { done: boolean; busy: boolean; save: Save }) {
  const [f, setF] = useState({ preferred_name: '', date_of_birth: '', mobile: '', email: '', emergency_name: '', emergency_phone: '', emergency_relationship: '' })
  const inp = (k: keyof typeof f, label: string, x: React.InputHTMLAttributes<HTMLInputElement> = {}) => <label style={lab}>{label}<input {...x} value={f[k]} onChange={e => setF(v => ({ ...v, [k]: e.target.value }))} style={field} /></label>
  return <>
    {done && <p style={p}>Saved. Fill this in again only if something was wrong.</p>}
    {inp('preferred_name', 'What should we call you? (optional)', { autoComplete: 'nickname', maxLength: 60 })}
    {inp('date_of_birth', 'Date of birth', { type: 'date', autoComplete: 'bday' })}
    {inp('mobile', 'Mobile', { type: 'tel', autoComplete: 'tel' })}
    {inp('email', 'Email', { type: 'email', autoComplete: 'email' })}
    <p style={{ ...p, marginBottom: 0 }}>Who should be called in an emergency?</p>
    {inp('emergency_name', 'Their name', { maxLength: 80 })}{inp('emergency_phone', 'Their phone', { type: 'tel' })}{inp('emergency_relationship', 'Who they are to you (optional)', { maxLength: 40 })}
    <Go disabled={busy || !f.date_of_birth || !f.mobile || !f.email || !f.emergency_name || !f.emergency_phone} onClick={() => void save({ step: 'details', ...f })}>Save my details</Go>
  </>
}
function Statements({ d, busy, save }: { d: Data; busy: boolean; save: Save }) {
  return <>
    <p style={p}>The law says you must be given {d.statements.length > 1 ? 'these' : 'this'} when you start a job. {d.statements.length > 1 ? 'They are' : 'It is'} from the Fair Work Ombudsman and {d.statements.length > 1 ? 'explain' : 'explains'} your rights.</p>
    {d.statements.map(s => <div key={s.id} style={{ border: '1px solid ' + T.line, borderRadius: 12, padding: 14, marginTop: 10 }}>
      <b style={{ fontSize: 16 }}>{s.name}</b>
      <a href={s.url} target="_blank" rel="noreferrer" onClick={() => { if (!s.opened) void save({ step: 'statement', id: s.id, have_it: false }) }} style={{ display: 'flex', alignItems: 'center', minHeight: 44, color: T.green, fontWeight: 600, fontSize: 16 }}>Open it at fairwork.gov.au</a>
      {s.have_it ? <p style={{ ...p, margin: 0 }}>✓ You have this.</p> : <Go disabled={busy || !s.opened} onClick={() => void save({ step: 'statement', id: s.id, have_it: true })}>{s.opened ? 'I have it' : 'Open it first'}</Go>}
    </div>)}
  </>
}
function Sign({ d, token, busy, save }: { d: Data; token: string; busy: boolean; save: Save }) {
  const next = d.docs.find(x => !x.signed_at), [name, setName] = useState(''), [png, setPng] = useState<string | null>(null), [ok, setOk] = useState(false), [typed, setTyped] = useState(false)
  return <>
    {!d.docs.length && <p style={p}>There is nothing to sign.</p>}
    {d.docs.filter(x => x.signed_at).map(x => <p key={x.id} style={p}>✓ {x.name}: signed. <a href={`/api/public/join/${token}/signed?doc=${x.id}`} target="_blank" rel="noreferrer" style={{ color: T.green, fontWeight: 600, padding: '12px 0', display: 'inline-block' }}>See your copy</a></p>)}
    {next && <div key={next.id}>
      <h3 style={{ fontWeight: 700, fontSize: 17, margin: '12px 0 8px' }}>{next.name}</h3>
      <div tabIndex={0} role="region" aria-label={next.name} style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 15.5, lineHeight: 1.6, maxHeight: 380, overflowY: 'auto', border: '1px solid ' + T.line, borderRadius: 12, padding: 14, background: '#FBFCFB' }}>{next.text}</div>
      <p style={{ ...p, color: T.muted, fontSize: 14.5 }}>Not sure about something? Ask before you sign. You can take your time and come back.</p>
      <label style={lab}>Your full name<input value={name} maxLength={120} autoComplete="name" onChange={e => setName(e.target.value)} style={field} /></label>
      <p style={{ ...lab, marginBottom: 6 }}>Your signature</p>
      {typed ? <p style={p}>Your typed name will be used as your signature.</p> : <SignaturePad key={next.id} onChange={setPng} />}
      <button type="button" onClick={() => { setTyped(t => !t); setPng(null) }} style={{ minHeight: 44, background: 'none', border: 'none', color: T.muted, fontSize: 15, textDecoration: 'underline', fontFamily: 'inherit', cursor: 'pointer', padding: 0 }}>{typed ? 'Draw it instead' : 'I can’t draw on this screen'}</button>
      <label style={{ display: 'flex', gap: 12, alignItems: 'flex-start', fontSize: 15.5, lineHeight: 1.5, marginTop: 10, cursor: 'pointer' }}><input type="checkbox" checked={ok} onChange={e => setOk(e.target.checked)} style={{ width: 24, height: 24, accentColor: T.green, flexShrink: 0, margin: 0 }} /><span>{AGREE_WORDS}</span></label>
      <Go disabled={busy || !ok || name.trim().length < 2 || (!png && !typed)} onClick={async () => { if (await save({ step: 'sign', doc_id: next.id, hash: next.hash, name, signature: typed ? null : png, agreed: true })) { setPng(null); setOk(false) } }}>Sign this document</Go>
    </div>}
  </>
}
function Bank({ d, busy, save }: { d: Data; busy: boolean; save: Save }) {
  const [f, setF] = useState({ account_name: '', bsb: '', account_number: '', again: '' }), digits = (s: string) => s.replace(/\D/g, '')
  if (d.bank_on_file || d.bank_last3) return <>
    <p style={p}>{d.bank_last3 ? `Saved: the account ending ${d.bank_last3}.` : 'Your bank account is already on file.'} To change it, talk to your employer in person. This stops anyone else changing where your pay goes.</p>
  </>
  const same = digits(f.account_number) === digits(f.again), inp = (k: keyof typeof f, label: string, x: React.InputHTMLAttributes<HTMLInputElement> = {}) => <label style={lab}>{label}<input {...x} value={f[k]} onChange={e => setF(v => ({ ...v, [k]: e.target.value }))} autoComplete="off" style={field} /></label>
  return <>
    {inp('account_name', 'Name on the account', { maxLength: 80 })}{inp('bsb', 'BSB (6 numbers)', { inputMode: 'numeric' })}{inp('account_number', 'Account number', { inputMode: 'numeric' })}{inp('again', 'Account number again', { inputMode: 'numeric' })}
    {f.again && !same && <p style={{ ...p, color: T.red }}>The two account numbers are different.</p>}
    <Go disabled={busy || f.account_name.trim().length < 2 || digits(f.bsb).length !== 6 || digits(f.account_number).length < 5 || !same} onClick={() => void save({ step: 'bank', account_name: f.account_name, bsb: f.bsb, account_number: f.account_number })}>Save my account</Go>
  </>
}
function Tax({ d, busy, save }: { d: Data; busy: boolean; save: Save }) {
  const [how, setHow] = useState(d.tax ?? '')
  return <>
    <p style={p}>You tell the tax office about this job yourself, on their own form. <b>Never type your tax file number here</b>, and do not text or email it to anyone.</p>
    <Pick on={how === 'online'} name="tax" onPick={() => setHow('online')}><b>I’ve done it online.</b> In myGov, open Australian Taxation Office, then Employment, then New employment.{d.abn ? <> Use this ABN: <b>{d.abn}</b>.</> : ' Ask your employer for their ABN.'} At the end, print the summary and hand it to your employer. The tax office says not to email it.</Pick>
    <Pick on={how === 'paper'} name="tax" onPick={() => setHow('paper')}><b>I’ll use the paper form.</b> Ask your employer for a tax file number declaration, fill it in and hand it back.</Pick>
    <Go disabled={busy || !how} onClick={() => void save({ step: 'tax', how })}>Save</Go>
  </>
}
function Super({ d, busy, save }: { d: Data; busy: boolean; save: Save }) {
  const [c, setC] = useState(d.super ?? ''), [f, setF] = useState({ fund_name: '', usi: '', member_number: '' })
  return <>
    <p style={p}>You choose where your super goes.</p>
    <Pick on={c === 'own'} name="super" onPick={() => setC('own')}><b>Keep my own fund</b></Pick>
    {c === 'own' && <div style={{ padding: '0 4px' }}>
      <label style={lab}>Fund name<input value={f.fund_name} maxLength={100} onChange={e => setF(v => ({ ...v, fund_name: e.target.value }))} style={field} /></label>
      <label style={lab}>Member number<input value={f.member_number} maxLength={40} onChange={e => setF(v => ({ ...v, member_number: e.target.value }))} style={field} /></label>
      <label style={lab}>USI, if you know it<input value={f.usi} maxLength={30} onChange={e => setF(v => ({ ...v, usi: e.target.value }))} style={field} /></label>
    </div>}
    {d.default_fund && <Pick on={c === 'default'} name="super" onPick={() => setC('default')}><b>Use {d.business}’s fund</b>: {d.default_fund.name}{d.default_fund.usi ? `, USI ${d.default_fund.usi}` : ''}</Pick>}
    <Pick on={c === 'unsure'} name="super" onPick={() => setC('unsure')}><b>I don’t know.</b> Your employer asks the tax office whether you already have a fund.</Pick>
    <Go disabled={busy || !c || (c === 'own' && (!f.fund_name.trim() || !f.member_number.trim()))} onClick={() => void save({ step: 'super', choice: c, ...(c === 'own' ? f : {}) })}>Save my choice</Go>
  </>
}
