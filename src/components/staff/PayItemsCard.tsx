'use client'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
/**
 * TEAM-3 — on a person's profile: regular allowances and deductions, their super fund, the guardian's agreement for an
 * under-18, and what a final pay would hold as far as Aria can say. A deduction needs the date the person agreed in
 * writing; without it the pay run will not take it, and says so.
 */
import { useCallback, useEffect, useState, useRef } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'

interface Item { id: string; kind: 'allowance' | 'deduction'; label: string; cents: number; per: 'pay' | 'hour'; super: boolean; paid_to: string | null; authorised_on: string | null; authorised_by: string | null; withdrawn_on: string | null }
interface Data { name: string; pay_items: Item[]; super_fund: { name: string; usi: string | null; member_number: string | null } | null; guardian_agreed_on: string | null; date_of_birth_set: boolean; final_pay: { lines: string[]; check: string[] } }
const C = { card: 'var(--bg-surface)', up: 'var(--bg-elevated)', text: 'var(--text-primary, #E8EDE7)', muted: 'var(--text-secondary, #A8B5A8)', line: 'var(--divider, rgba(232,237,231,0.08))', amber: 'var(--team-warn, #D9822B)' }
const field: React.CSSProperties = { width: '100%', minHeight: 46, borderRadius: 10, border: '1px solid var(--team-line, rgba(127,127,127,.35))', background: C.up, color: C.text, padding: '8px 12px', fontSize: 16, fontFamily: 'inherit', boxSizing: 'border-box', marginTop: 5 }
const btn = (main = false): React.CSSProperties => ({ minHeight: 44, padding: '0 14px', borderRadius: 10, border: main ? 'none' : '1px solid var(--team-line, rgba(127,127,127,.35))', background: main ? 'var(--team-accent, #2D5240)' : 'transparent', color: main ? 'var(--team-on-accent, #fff)' : C.text, fontSize: 14.5, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' })
const lab: React.CSSProperties = { fontSize: 14, color: C.muted, display: 'block' }
const money = (c: number) => '$' + (c / 100).toFixed(2)
const NEW = { kind: 'allowance' as 'allowance' | 'deduction', label: '', dollars: '', per: 'pay' as 'pay' | 'hour', paid_to: '', authorised_on: '' }

export function PayItemsCard({ staffId }: { staffId: string }) {
  const [d, setD] = useState<Data | null>(null), [n, setN] = useState(NEW), [fund, setFund] = useState({ name: '', usi: '', member_number: '' }), [busy, setBusy] = useState(false), [final, setFinal] = useState(false)
  const read = useReader(), kept = useRef('')   // the fund as last read: what is being typed is never read over
  const load = useCallback(async () => { try { const j = await read<Data>(`/api/staff/pay-items?staff_member_id=${staffId}`, { quiet: 'first' }); setD(j); const f = { name: j.super_fund?.name ?? '', usi: j.super_fund?.usi ?? '', member_number: j.super_fund?.member_number ?? '' }, was = kept.current; kept.current = JSON.stringify(f); setFund(x => (!was || JSON.stringify(x) === was ? f : x)) } catch { /* the rest of the profile still shows */ } }, [staffId, read])
  useOnDataChanged(() => void load())
  useEffect(() => { void load() }, [load])
  if (!d) return null
  const put = async (body: Record<string, unknown>) => { setBusy(true); const r = await saveFetch('/api/staff/pay-items', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ staff_member_id: staffId, ...body }) }); setBusy(false); if (r.ok) { setN(NEW); void load() } }
  const cents = Math.round(Number(n.dollars) * 100)
  const add = () => put({ pay_items: [...d.pay_items, { id: `${n.kind}-${Date.now().toString(36)}`, kind: n.kind, label: n.label.trim(), cents, per: n.kind === 'deduction' ? 'pay' : n.per, super: true, paid_to: n.paid_to.trim() || null, authorised_on: n.kind === 'deduction' ? n.authorised_on || null : null, authorised_by: n.kind === 'deduction' && n.authorised_on ? 'Signed, on paper or by message, kept by the owner' : null, withdrawn_on: null }] })
  return (
    <section aria-label="Pay extras and super" style={{ background: C.card, border: '1px solid ' + C.line, borderRadius: 14, padding: 16, color: C.text, marginTop: 16 }}>
      <b style={{ fontSize: 15.5 }}>Allowances and deductions</b>
      {d.pay_items.map(i => (
        <div key={i.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid ' + C.line, fontSize: 14.5, lineHeight: 1.45 }}>
          <span><b>{i.label}</b>: {i.kind === 'allowance' ? '+' : '−'}{money(i.cents)} each {i.per === 'hour' ? 'hour worked' : 'pay'}
            {i.kind === 'deduction' && <span style={{ display: 'block', color: i.authorised_on ? C.muted : C.amber }}>{i.authorised_on ? `Agreed in writing on ${i.authorised_on.split('-').reverse().join('/')}${i.paid_to ? `, paid to ${i.paid_to}` : ''}` : 'No written agreement recorded, so it is not taken from pay.'}</span>}</span>
          <button type="button" disabled={busy} style={btn()} onClick={() => void put({ pay_items: d.pay_items.filter(x => x.id !== i.id) })}>Remove</button>
        </div>
      ))}
      {!d.pay_items.length && <p style={{ fontSize: 14.5, color: C.muted, margin: '4px 0 0' }}>None. Tax is worked out on wages plus allowances.</p>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, alignItems: 'end', marginTop: 10 }}>
        <label style={lab}>Kind<select value={n.kind} onChange={e => setN(v => ({ ...v, kind: e.target.value as 'allowance' | 'deduction' }))} style={field}><option value="allowance">Allowance (added)</option><option value="deduction">Deduction (taken off)</option></select></label>
        <label style={lab}>What it is<input value={n.label} maxLength={60} onChange={e => setN(v => ({ ...v, label: e.target.value }))} placeholder={n.kind === 'allowance' ? 'Laundry allowance' : 'Staff meals'} style={field} /></label>
        <label style={lab}>Amount, $<input inputMode="decimal" value={n.dollars} onChange={e => setN(v => ({ ...v, dollars: e.target.value }))} style={field} /></label>
        {n.kind === 'allowance' ? <label style={lab}>Each<select value={n.per} onChange={e => setN(v => ({ ...v, per: e.target.value as 'pay' | 'hour' }))} style={field}><option value="pay">pay</option><option value="hour">hour worked</option></select></label>
          : <><label style={lab}>Paid to<input value={n.paid_to} maxLength={80} onChange={e => setN(v => ({ ...v, paid_to: e.target.value }))} placeholder="Who gets the money" style={field} /></label><label style={lab}>Date they agreed in writing<input type="date" value={n.authorised_on} onChange={e => setN(v => ({ ...v, authorised_on: e.target.value }))} style={field} /></label></>}
        <button type="button" disabled={busy || !n.label.trim() || !(cents > 0)} style={{ ...btn(true), opacity: !n.label.trim() || !(cents > 0) ? 0.55 : 1 }} onClick={() => void add()}>Add</button>
      </div>
      {n.kind === 'deduction' && <p style={{ fontSize: 14, color: C.muted, lineHeight: 1.5, margin: '8px 0 0' }}>A deduction is only lawful if the person agrees in writing, it is mainly for their benefit, and the amount is stated. They can withdraw it in writing at any time. Keep their signed note; Aria records the date.</p>}

      <b style={{ fontSize: 15.5, display: 'block', marginTop: 18 }}>Super fund</b>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, alignItems: 'end', marginTop: 6 }}>
        <label style={lab}>Fund name<input value={fund.name} maxLength={100} onChange={e => setFund(v => ({ ...v, name: e.target.value }))} style={field} /></label>
        <label style={lab}>Fund USI<input value={fund.usi} maxLength={30} onChange={e => setFund(v => ({ ...v, usi: e.target.value }))} style={field} /></label>
        <label style={lab}>Member number<input value={fund.member_number} maxLength={40} onChange={e => setFund(v => ({ ...v, member_number: e.target.value }))} style={field} /></label>
        <button type="button" disabled={busy || !fund.name.trim()} style={btn(true)} onClick={() => void put({ super_fund: { name: fund.name.trim(), usi: fund.usi.trim() || null, member_number: fund.member_number.trim() || null } })}>Save fund</button>
      </div>
      {!d.super_fund && <p style={{ fontSize: 14, color: C.amber, margin: '6px 0 0', lineHeight: 1.5 }}>Not recorded. A pay slip has to name the fund super is paid into.</p>}

      <b style={{ fontSize: 15.5, display: 'block', marginTop: 18 }}>Under 18</b>
      <p style={{ fontSize: 14, color: C.muted, lineHeight: 1.5, margin: '4px 0 6px' }}>{d.date_of_birth_set ? 'If this person is under 18, a parent or guardian has to agree in writing before anything is taken from their pay, early pay included.' : 'Their date of birth is not on file, so Aria cannot tell. Early pay stays off for them until it is.'}</p>
      <label style={lab}>Date you sighted the parent’s or guardian’s written agreement<input type="date" defaultValue={d.guardian_agreed_on ?? ''} onBlur={e => { if ((e.target.value || null) !== d.guardian_agreed_on) void put({ guardian_agreed_on: e.target.value || null }) }} style={{ ...field, maxWidth: 220 }} /></label>

      <button type="button" aria-expanded={final} onClick={() => setFinal(v => !v)} style={{ ...btn(), marginTop: 16 }}>{final ? 'Hide final pay' : 'If they left today: final pay'}</button>
      {final && <div style={{ fontSize: 14.5, lineHeight: 1.55, marginTop: 8 }}>
        {d.final_pay.lines.map(l => <p key={l} style={{ margin: '4px 0' }}>{l}</p>)}
        <p style={{ margin: '8px 0 2px', color: C.amber, fontWeight: 600 }}>Check with your accountant. Aria has not worked these out:</p>
        {d.final_pay.check.map(c => <p key={c} style={{ margin: '2px 0', color: C.muted }}>• {c}</p>)}
      </div>}
    </section>
  )
}
