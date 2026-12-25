'use client'
/** TEAM-7 (bar 29) — the owner's form for the account wages are paid from. Only the last 3 digits ever come back; the box starts empty. */
import { useCallback, useEffect, useState } from 'react'
import { useReader } from '@/lib/query/use-read'

interface Shown { ready: boolean; why?: string; bank: { bsb: string; account_last3: string | null; account_name: string; bank_code: string; apca_user_id: string } | null }
const C = { card: 'var(--bg-surface, #16211b)', text: 'var(--text-primary, #E8EDE7)', muted: 'var(--text-secondary, #A8B5A8)', line: 'var(--divider, rgba(232,237,231,.12))' }
const box: React.CSSProperties = { display: 'block', width: '100%', boxSizing: 'border-box', minHeight: 44, marginTop: 4, padding: '0 12px', borderRadius: 10, border: '1px solid ' + C.line, background: 'var(--team-field, transparent)', color: C.text, fontSize: 16, fontFamily: 'inherit' }
const blank = { bsb: '', account_number: '', account_name: '', bank_code: '', apca_user_id: '' }
const FIELDS: Array<{ k: keyof typeof blank; label: string; hint: string; digits?: boolean }> = [
  { k: 'bsb', label: 'BSB', hint: '6 digits', digits: true }, { k: 'account_number', label: 'Account number', hint: 'Up to 9 digits', digits: true }, { k: 'account_name', label: 'Name on the account', hint: '' },
  { k: 'bank_code', label: 'Bank code', hint: '3 letters, such as NAB' }, { k: 'apca_user_id', label: 'Direct Entry user ID', hint: '6 digits, from your bank', digits: true },
]

export function BusinessBank({ send }: { /** Asks the owner to confirm it is them when the server wants it. */ send: (url: string, init: RequestInit) => Promise<Response> }) {
  const [d, setD] = useState<Shown | null>(null), [f, setF] = useState(blank), [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [said, setSaid] = useState('')
  const read = useReader()
  // A manager who may run pay is refused by the server, and then nothing is drawn.
  const load = useCallback(async () => { try { setD(await read<Shown>('/api/staff/payroll/bank-account', { quiet: 'first' })) } catch { setD(null) } }, [read])
  useEffect(() => { void load() }, [load])
  if (!d) return null
  const save = async () => {
    setBusy(true); setSaid('')
    const r = await send('/api/staff/payroll/bank-account', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(f) }), j = await r.json().catch(() => ({})) as Shown & { error?: string }
    setBusy(false)
    if (!r.ok) { setSaid(j.error && j.error !== 'step_up_required' ? j.error : 'Your bank account was not saved.'); return }
    setD(j); setF(blank); setOpen(false); setSaid('Saved.')
  }
  const b = d.bank
  return (
    <section aria-label="Your business’s bank account" data-testid="business-bank" data-ready={d.ready} style={{ background: C.card, border: '1px solid ' + C.line, borderRadius: 12, padding: '14px 18px', marginBottom: 16, color: C.text }}>
      <b style={{ fontSize: 15 }}>The account you pay wages from</b>
      <p style={{ fontSize: 14, color: C.muted, lineHeight: 1.5, margin: '4px 0 0' }}>{!d.ready ? d.why : b ? `${b.account_name}, BSB ${b.bsb.slice(0, 3)}-${b.bsb.slice(3)}, account ${b.account_last3 ? `ending ${b.account_last3}` : 'saved'}, ${b.bank_code}.` : 'Not recorded yet. The bank file needs it.'}</p>
      {d.ready && !open && <button type="button" onClick={() => { setSaid(''); setOpen(true) }} style={{ minHeight: 44, marginTop: 10, padding: '0 16px', borderRadius: 10, border: '1px solid ' + C.line, background: 'transparent', color: C.text, fontSize: 14.5, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }}>{b ? 'Change it' : 'Add it'}</button>}
      {d.ready && open && <form autoComplete="off" onSubmit={e => { e.preventDefault(); void save() }} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12, marginTop: 12, alignItems: 'end' }}>
        {FIELDS.map(x => <label key={x.k} style={{ fontSize: 14, color: C.muted }}>{x.label}<input value={f[x.k]} onChange={e => setF(p => ({ ...p, [x.k]: e.target.value }))} placeholder={x.hint} inputMode={x.digits ? 'numeric' : undefined} autoComplete="off" required style={box} /></label>)}
        <button type="submit" disabled={busy} style={{ minHeight: 44, borderRadius: 10, border: 'none', background: 'var(--team-accent, #2D5240)', color: 'var(--team-on-accent, #fff)', fontSize: 15, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }}>{busy ? 'Saving…' : 'Save'}</button>
      </form>}
      {said && <p role="status" style={{ fontSize: 14, margin: '8px 0 0' }}>{said}</p>}
    </section>
  )
}
