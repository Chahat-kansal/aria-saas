'use client'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
/**
 * TEAM-3 — new starters. The owner picks a person, picks the documents, and gets a link to send from their own phone. Then
 * this page says what is still missing, holds the ticks only the owner can make, and keeps the Fair Work dates for everyone.
 */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { formatAuDate } from '@/lib/date-au'
import { fillTemplate, TAG_WORDS, type OnboardingSettings, type StepState } from '@/lib/staff/onboarding'
import { btn, C, card, field, lab, para, row, send, ShareLink, Tabs } from '@/components/staff/hr-ui'

interface PackView { id: string; staff_member_id: string; name: string; first_name: string; mobile: string | null; email: string | null; start_date: string | null; link: string | null; expires_on: string; stopped: boolean; finished: boolean; steps: StepState[]; owner_steps: StepState[]; tax_how: string | null; super_choice: string | null; docs: Array<{ id: string; name: string; signed_at: string | null; signed_name: string | null; name_differs: boolean }> }
interface PersonView { id: string; name: string; employment_type: string | null; start_date: string | null; fwis: string | null; ceis: string | null; casual: { due: string | null; next: string | null; unknown: string | null; can_ask_from: string | null; requests: Array<{ id: string; asked_on: string; answered_on: string | null; answer: string | null; words: string; answer_by: string }> } | null }
interface Data { today: string; business: { name: string; abn_set: boolean }; settings: OnboardingSettings; packs: PackView[]; people: PersonView[] }
const API = '/api/staff/onboarding', d8 = (s: string | null) => (s ? formatAuDate(s) : '')

export default function OnboardingPage() {
  const [d, setD] = useState<Data | null | 'failed'>(null), [tab, setTab] = useState('people'), [busy, setBusy] = useState(false)
  const read = useReader()
  const load = useCallback(async () => { try { setD(await read<Data>(API, { quiet: 'first' })) } catch { setD(p => (p && p !== 'failed' ? p : 'failed')) } }, [read])
  useOnDataChanged(() => void load())
  useEffect(() => { void load() }, [load])
  const act = async (body: Record<string, unknown>) => { setBusy(true); const r = await send(API, 'POST', body); setBusy(false); if (r) await load(); return !!r }
  const put = async (body: Record<string, unknown>) => { setBusy(true); const r = await send(API, 'PUT', body); setBusy(false); if (r) await load(); return !!r }
  return (
    <div style={{ padding: '20px 16px', maxWidth: 760, color: C.text, fontFamily: 'Inter, sans-serif' }}>
      <Link href="/dashboard/staff" style={{ color: C.muted, fontSize: 14, display: 'inline-block', padding: '10px 0' }}>← Staff</Link>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '4px 0 6px' }}>New starters</h1>
      <p style={{ ...para, margin: '0 0 12px' }}>Send one link. They fill in their details and sign on their phone before the first shift.</p>
      <Tabs on={tab} pick={setTab} tabs={[['people', 'Paperwork'], ['docs', 'Documents'], ['rights', 'Fair Work dates']]} />
      {d === 'failed' && <p style={para}>This could not be loaded. Reload the page.</p>}
      {!d && <div aria-busy="true" style={{ height: 180, borderRadius: 12, background: C.card }} />}
      {d && d !== 'failed' && tab === 'people' && <><Start d={d} busy={busy} act={act} reload={load} />{d.packs.map(p => <PackCard key={p.id} p={p} d={d} busy={busy} act={act} />)}{!d.packs.length && <p style={para}>Nobody has paperwork on the go.</p>}</>}
      {d && d !== 'failed' && tab === 'docs' && <Docs key={JSON.stringify(d.settings).length} s={d.settings} busy={busy} put={put} />}
      {d && d !== 'failed' && tab === 'rights' && <Rights d={d} busy={busy} act={act} put={put} />}
    </div>
  )
}
type Act = (b: Record<string, unknown>) => Promise<boolean>

function Start({ d, busy, act, reload }: { d: Data; busy: boolean; act: Act; reload: () => void }) {
  const [open, setOpen] = useState(false), [who, setWho] = useState(''), [ids, setIds] = useState<string[]>([]), [fixed, setFixed] = useState(false), [first, setFirst] = useState('')
  const [n, setN] = useState({ first_name: '', last_name: '', position: '', employment_type: 'casual', mobile: '', start_date: '', rate: '' })
  const kind = who === 'new' ? n.employment_type : d.people.find(p => p.id === who)?.employment_type
  const go = async () => {
    let id = who
    if (who === 'new') {
      const r = await send('/api/staff/members', 'POST', { first_name: n.first_name, last_name: n.last_name, position: n.position, employment_type: n.employment_type, mobile: n.mobile || null, start_date: n.start_date || null, pay_rate_dollars: n.rate || null })
      id = String((r?.member as { id?: string } | undefined)?.id ?? '')
      if (!id) return
      setWho(id)   // if the paperwork is refused below, the person is already added: do not add them twice
    }
    if (await act({ action: 'start', staff_member_id: id, template_ids: ids, fixed_term: fixed, first_shift: first })) { setOpen(false); setWho(''); setIds([]); setFirst(''); setFixed(false) }
    else if (who === 'new') reload()
  }
  if (!open) return <button type="button" style={{ ...btn(true), marginBottom: 14 }} onClick={() => setOpen(true)}>Start someone’s paperwork</button>
  const inp = (k: keyof typeof n, label: string, x: React.InputHTMLAttributes<HTMLInputElement> = {}) => <label style={lab}>{label}<input {...x} value={n[k]} onChange={e => setN(v => ({ ...v, [k]: e.target.value }))} style={field} /></label>
  return (
    <section aria-label="Start paperwork" style={card}>
      <label style={{ ...lab, marginTop: 0 }}>Who<select value={who} onChange={e => setWho(e.target.value)} style={field}><option value="">Choose a person</option><option value="new">Someone new</option>{d.people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      {who === 'new' && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0 10px' }}>
        {inp('first_name', 'First name')}{inp('last_name', 'Last name')}{inp('position', 'Job title')}
        <label style={lab}>Kind of job<select value={n.employment_type} onChange={e => setN(v => ({ ...v, employment_type: e.target.value }))} style={field}><option value="casual">Casual</option><option value="part_time">Part-time</option><option value="full_time">Full-time</option></select></label>
        {inp('start_date', 'First day', { type: 'date' })}{inp('rate', 'Base rate, $ an hour', { inputMode: 'decimal' })}{inp('mobile', 'Mobile', { type: 'tel' })}
      </div>}
      {who && <>
        <p style={{ ...lab, marginBottom: 2 }}>To sign</p>
        {d.settings.templates.map(t => <label key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: 15, cursor: 'pointer' }}><input type="checkbox" checked={ids.includes(t.id)} onChange={e => setIds(v => (e.target.checked ? [...v, t.id] : v.filter(x => x !== t.id)))} style={{ width: 22, height: 22, accentColor: '#2D5240' }} />{t.name}</label>)}
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: 15, cursor: 'pointer' }}><input type="checkbox" checked={fixed} onChange={e => setFixed(e.target.checked)} style={{ width: 22, height: 22, accentColor: '#2D5240' }} />This job has an end date (fixed term)</label>
        <p style={para}>They are also given the Fair Work Information Statement{kind === 'casual' ? ' and the casual one' : ''}{fixed ? ' and the fixed term one' : ''}, and the date is recorded.</p>
        <label style={lab}>First shift: when, where, what to wear and bring (optional)<textarea value={first} maxLength={600} rows={3} onChange={e => setFirst(e.target.value)} style={{ ...field, resize: 'vertical' }} /></label>
      </>}
      <div style={row}><button type="button" disabled={busy || !who || (who === 'new' && (!n.first_name.trim() || !n.last_name.trim() || !n.position.trim()))} style={{ ...btn(true), opacity: who ? 1 : 0.55 }} onClick={() => void go()}>Make the link</button><button type="button" style={btn()} onClick={() => setOpen(false)}>Cancel</button></div>
    </section>
  )
}

function PackCard({ p, d, busy, act }: { p: PackView; d: Data; busy: boolean; act: Act }) {
  const left = p.steps.filter(s => !s.done), mine = p.owner_steps.filter(s => !s.done), [open, setOpen] = useState(!p.finished || mine.length > 0), [share, setShare] = useState(false), [on, setOn] = useState(d.today), [tft, setTft] = useState('')
  const words = p.link ? fillTemplate(d.settings.message, { first_name: p.first_name, business: d.business.name, link: p.link }).text : ''
  return (
    <section aria-label={p.name} style={card}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} style={{ width: '100%', minHeight: 48, display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', background: 'none', border: 'none', padding: 0, color: C.text, fontFamily: 'inherit', textAlign: 'left', cursor: 'pointer' }}>
        <span><b style={{ fontSize: 16 }}>{p.name}</b><span style={{ display: 'block', fontSize: 14, color: C.muted, lineHeight: 1.4 }}>{p.stopped ? 'Link stopped' : left.length ? `Waiting on them: ${left.map(s => s.label.toLowerCase()).join(', ')}` : mine.length ? `They are done. ${mine.length} left for you` : 'All done'}{p.start_date ? ` · starts ${d8(p.start_date)}` : ''}</span></span><span aria-hidden style={{ fontSize: 18, color: C.muted }}>{open ? '−' : '+'}</span>
      </button>
      {open && <>
        {p.link ? <div style={row}><button type="button" style={btn(!share)} onClick={() => setShare(!share)}>{share ? 'Hide the link' : 'Send the link'}</button><button type="button" disabled={busy} style={btn()} onClick={() => void act({ action: 'stop', pack_id: p.id })}>Stop the link</button></div>
          : <div style={row}><span style={{ ...para, width: '100%' }}>{p.stopped ? 'This link no longer opens.' : `The link ran out on ${d8(p.expires_on)}.`}</span><button type="button" disabled={busy} style={btn()} onClick={() => void act({ action: 'new_link', pack_id: p.id })}>Make a new link</button></div>}
        {share && p.link && <ShareLink link={p.link} words={words} mobile={p.mobile} email={p.email} subject={`Your paperwork for ${d.business.name}`} />}
        {p.docs.map(x => <p key={x.id} style={{ ...para, color: C.text }}>{x.signed_at ? '✓' : '○'} {x.name}{x.signed_at ? <>: signed by {x.signed_name}{x.name_differs && <span style={{ color: C.amber }}> (not the name on file)</span>}. <a href={`${API}/signed?pack=${p.id}&doc=${x.id}`} target="_blank" rel="noreferrer" style={{ color: C.text, padding: '12px 4px', display: 'inline-block' }}>Open the signed copy</a></> : ': not signed yet'}</p>)}
        {p.super_choice === 'unsure' && <p style={{ ...para, color: C.amber }}>They do not know their super fund. Ask the ATO for their stapled fund in Online services for business before you pay super.</p>}
        <b style={{ fontSize: 15, display: 'block', marginTop: 12 }}>For you to do</b>
        {mine.some(s => s.id === 'work_rights' || s.id === 'tax_seen') && <label style={lab}>Date you saw it<input type="date" value={on} max={d.today} onChange={e => setOn(e.target.value)} style={{ ...field, maxWidth: 200 }} /></label>}
        {p.owner_steps.map(s => {
          const i = s.id.startsWith('check:') ? Number(s.id.slice(6)) : -1
          return <div key={s.id} style={{ borderTop: '1px solid ' + C.line, padding: '8px 0', fontSize: 15 }}>
            {i >= 0 ? <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, cursor: 'pointer' }}><input type="checkbox" checked={s.done} disabled={busy} onChange={e => void act({ action: 'check', pack_id: p.id, index: i, done: e.target.checked })} style={{ width: 22, height: 22, accentColor: '#2D5240' }} />{s.label}</label>
              : <><span>{s.done ? '✓ ' : ''}{s.label}</span>{!s.done && s.id === 'work_rights' && <><p style={para}>Look at their passport, birth or citizenship certificate, or check their visa on the Home Affairs site. Aria keeps the date only, never the document or visa details.</p><button type="button" disabled={busy || !on} style={btn()} onClick={() => void act({ action: 'work_rights', pack_id: p.id, on })}>I have checked it</button></>}
                {!s.done && s.id === 'tax_seen' && <><p style={para}>{p.tax_how === 'online' ? 'They say they did it online. They hand you a printed summary.' : p.tax_how === 'paper' ? 'They want the paper form. Send it to the ATO within 14 days of them signing it, unless your payroll software reports it.' : 'They have not chosen online or paper yet.'} Keep the paper safe; do not type the number into Aria.</p><label style={lab}>Did they claim the tax-free threshold?<select value={tft} onChange={e => setTft(e.target.value)} style={{ ...field, maxWidth: 260 }}><option value="">Choose what the form says</option><option value="yes">Yes</option><option value="no">No</option></select></label><button type="button" disabled={busy || !on || !tft} style={{ ...btn(), marginTop: 8, opacity: tft ? 1 : 0.55 }} onClick={() => void act({ action: 'tax_seen', pack_id: p.id, on, tax_free_threshold: tft === 'yes' })}>I have it</button></>}</>}
          </div>
        })}
      </>}
    </section>
  )
}

function Docs({ s, busy, put }: { s: OnboardingSettings; busy: boolean; put: Act }) {
  const [v, setV] = useState(s), [open, setOpen] = useState(''), dirty = JSON.stringify(v) !== JSON.stringify(s)
  const edit = (id: string, patch: Partial<OnboardingSettings['templates'][number]>) => setV(x => ({ ...x, templates: x.templates.map(t => (t.id === id ? { ...t, ...patch } : t)) }))
  return <>
    <p style={para}>These are plain starting points, not legal advice. Change them to suit you and have someone who knows employment law read them before you rely on them. A person who has signed keeps the words they signed.</p>
    {v.templates.map(t => <div key={t.id} style={card}>
      <button type="button" aria-expanded={open === t.id} onClick={() => setOpen(open === t.id ? '' : t.id)} style={{ width: '100%', minHeight: 44, textAlign: 'left', background: 'none', border: 'none', padding: 0, color: C.text, fontSize: 15.5, fontWeight: 700, fontFamily: 'inherit', cursor: 'pointer' }}>{t.name}</button>
      {open === t.id && <><label style={lab}>Name<input value={t.name} maxLength={80} onChange={e => edit(t.id, { name: e.target.value })} style={field} /></label><label style={lab}>Words<textarea value={t.body} rows={16} maxLength={12000} onChange={e => edit(t.id, { body: e.target.value })} style={{ ...field, lineHeight: 1.55, resize: 'vertical' }} /></label>
        <p style={para}>Aria fills in {Object.entries(TAG_WORDS).filter(([k]) => k !== 'link').map(([k, w]) => `{{${k}}} (${w})`).join(', ')}. If one is not on file, the link is not made and you are told which.</p></>}
    </div>)}
    <button type="button" style={btn()} disabled={v.templates.length >= 12} onClick={() => { const id = 't' + Date.now().toString(36); setV(x => ({ ...x, templates: [...x.templates, { id, name: 'New document', kind: 'policy', body: '' }] })); setOpen(id) }}>Add a document</button>
    <label style={{ ...lab, marginTop: 18 }}>First-day checklist, one thing per line<textarea value={v.checklist.join('\n')} rows={6} onChange={e => setV(x => ({ ...x, checklist: e.target.value.split('\n') }))} style={{ ...field, resize: 'vertical' }} /></label>
    <label style={lab}>Message that goes with the link<textarea value={v.message} rows={4} maxLength={600} onChange={e => setV(x => ({ ...x, message: e.target.value }))} style={{ ...field, resize: 'vertical' }} /></label>
    <p style={para}>You send it from your own phone or email. Aria does not send it.</p>
    <b style={{ fontSize: 15, display: 'block', marginTop: 14 }}>Your default super fund</b>
    <label style={lab}>Fund name<input value={v.default_fund?.name ?? ''} maxLength={100} onChange={e => setV(x => ({ ...x, default_fund: { name: e.target.value, usi: x.default_fund?.usi ?? '' } }))} style={field} /></label>
    <label style={lab}>USI<input value={v.default_fund?.usi ?? ''} maxLength={30} onChange={e => setV(x => ({ ...x, default_fund: { name: x.default_fund?.name ?? '', usi: e.target.value } }))} style={field} /></label>
    <button type="button" disabled={busy || !dirty} style={{ ...btn(true), marginTop: 16, opacity: dirty ? 1 : 0.55 }} onClick={() => void put({ ...v })}>Save</button>
  </>
}

function Rights({ d, busy, act, put }: { d: Data; busy: boolean; act: Act; put: Act }) {
  const [on, setOn] = useState(d.today), [answer, setAnswer] = useState<{ id: string; yes: string; words: string }>({ id: '', yes: '', words: '' }), small = d.settings.small_business
  return <>
    <p style={para}>Every new employee must be given the Fair Work Information Statement. A casual must also be given the casual one, and again later. Links people open from their paperwork are dated here by themselves.</p>
    <div style={card}><label style={{ ...lab, marginTop: 0 }}>Do you have fewer than 15 employees?<select value={small === null ? '' : small ? 'yes' : 'no'} disabled={busy} onChange={e => void put({ small_business: e.target.value === '' ? null : e.target.value === 'yes' })} style={{ ...field, maxWidth: 260 }}><option value="">Not said yet</option><option value="yes">Yes, fewer than 15</option><option value="no">No, 15 or more</option></select></label><p style={para}>The dates depend on it: the casual statement again after 12 months if yes; after 6 months, 12 months and then every year if no.</p>
      <label style={lab}>Date you gave it<input type="date" value={on} max={d.today} onChange={e => setOn(e.target.value)} style={{ ...field, maxWidth: 200 }} /></label></div>
    {d.people.map(p => {
      const c = p.casual, wait = c?.requests.find(r => !r.answered_on)
      return <section key={p.id} aria-label={p.name} style={card}>
        <b style={{ fontSize: 15.5 }}>{p.name}</b>
        <p style={para}>Fair Work statement: {p.fwis ? `given ${d8(p.fwis)}` : <span style={{ color: C.amber }}>no date on file</span>}{c && <><br />Casual statement: {p.ceis ? `given ${d8(p.ceis)}` : <span style={{ color: C.amber }}>no date on file</span>}{c.unknown ? `. ${c.unknown}` : c.due && p.ceis ? <span style={{ color: C.amber }}>. Due again since {d8(c.due)}</span> : c.next ? `. Next due ${d8(c.next)}` : ''}</>}</p>
        <div style={row}>{!p.fwis && <button type="button" disabled={busy || !on} style={btn()} onClick={() => void act({ action: 'statement', staff_member_id: p.id, statement: 'fwis', on })}>Record Fair Work statement</button>}{c && (!p.ceis || c.due) && <button type="button" disabled={busy || !on} style={btn()} onClick={() => void act({ action: 'statement', staff_member_id: p.id, statement: 'ceis', on })}>Record casual statement</button>}</div>
        {c && <div style={{ borderTop: '1px solid ' + C.line, marginTop: 10, paddingTop: 6 }}>
          <p style={para}>{c.can_ask_from ? (c.can_ask_from <= d.today ? 'Has worked here long enough to ask to become permanent, if they believe they are no longer casual.' : `Can ask to become permanent from ${d8(c.can_ask_from)}.`) : 'When they can ask to become permanent is not known yet.'}</p>
          {c.requests.filter(r => r.answered_on).map(r => <p key={r.id} style={para}>Asked {d8(r.asked_on)}, answered {r.answer} on {d8(r.answered_on)}: {r.words}</p>)}
          {wait ? <>
            <p style={{ ...para, color: C.amber }}>Asked on {d8(wait.asked_on)}. Talk with them first, then answer in writing by {d8(wait.answer_by)}.</p>
            <label style={lab}>Your answer<select value={answer.id === wait.id ? answer.yes : ''} onChange={e => setAnswer({ id: wait.id, yes: e.target.value, words: answer.id === wait.id ? answer.words : '' })} style={field}><option value="">Choose</option><option value="yes">Yes</option><option value="no">No</option></select></label>
            {answer.id === wait.id && answer.yes && <><label style={lab}>{answer.yes === 'yes' ? 'Full-time or part-time, the new hours, and the date it starts' : 'Your reasons. A no needs fair and reasonable grounds, or that they are still a casual by definition'}<textarea value={answer.words} rows={3} maxLength={600} onChange={e => setAnswer({ ...answer, words: e.target.value })} style={{ ...field, resize: 'vertical' }} /></label><button type="button" disabled={busy || answer.words.trim().length < 5} style={{ ...btn(true), marginTop: 8 }} onClick={() => void act({ action: 'casual_answer', staff_member_id: p.id, request_id: wait.id, on: d.today, answer: answer.yes, words: answer.words })}>Record my answer</button><p style={para}>Give them the same words in writing yourself. {answer.yes === 'yes' ? 'Then change their employment type on their profile.' : ''}</p></>}
          </> : <button type="button" disabled={busy || !on} style={btn()} onClick={() => void act({ action: 'casual_ask', staff_member_id: p.id, on })}>They asked in writing on the date above</button>}
        </div>}
      </section>
    })}
  </>
}
