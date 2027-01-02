'use client'
/**
 * MS-BOOK (M103) — customer accounts. The list and its buttons used to point at addresses that did not exist, and the list itself was always empty, because the customer
 * list it read never carried a balance. It now reads the accounts ledger. Everything the page offered is here: search, owing and over-limit, how old the debt is,
 * a charge, a payment, a statement, and statements to everyone who is late.
 */
import { useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import { useRead } from '@/lib/query/use-read'
import { AccountPanel } from '@/components/accounts/AccountPanel'
import { AddAccount } from '@/components/accounts/AddAccount'
import { btn, C, field, type AccountsAnswer } from '@/components/accounts/kit'
import { money } from '@/lib/accounts/rules'

const AGES = [['Not due yet', -1, 0], ['1 to 30 days late', 1, 30], ['31 to 60 days late', 31, 60], ['More than 60 days late', 61, Infinity]] as const
export default function CustomerTabsPage() {
  const { data, error, loading, reload } = useRead<AccountsAnswer>('/api/pos/accounts', { what: 'customer accounts' })
  const [open, setOpen] = useState<string | null>(null), [adding, setAdding] = useState(false), [search, setSearch] = useState(''), [filter, setFilter] = useState<'all' | 'owing' | 'late' | 'over'>('all'), [said, setSaid] = useState(''), [busy, setBusy] = useState(false)
  const rows = data?.accounts ?? [], may = !!data?.may_change, late = rows.filter(r => r.standing.overdue > 0), over = rows.filter(r => r.on && r.standing.owes > r.limit_cents)
  const sum = (f: (r: typeof rows[number]) => number) => { let n = 0; for (const r of rows) n += f(r); return n }
  const owing = sum(r => Math.max(0, r.standing.owes)), overdue = sum(r => r.standing.overdue), limits = sum(r => (r.on ? r.limit_cents : 0))
  const shown = rows.filter(r => r.name.toLowerCase().includes(search.trim().toLowerCase()) && (filter === 'all' || (filter === 'owing' ? r.standing.owes > 0 : filter === 'late' ? r.standing.overdue > 0 : over.includes(r))))
  const age = (lo: number, hi: number) => sum(r => { let n = 0; for (const o of r.standing.open) if (lo < 0 ? o.late === 0 : o.late >= lo && o.late <= hi) n += o.left; return n })
  const chosen = rows.find(r => r.id === open) ?? null, canEmail = late.filter(r => r.email)
  async function post(body: Record<string, unknown>, done: string): Promise<boolean> {
    setBusy(true); setSaid(''); const r = await saveFetch('/api/pos/accounts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); setBusy(false)
    if (!r.ok) return false
    const d = await r.json().catch(() => ({})) as { sent?: Array<{ name: string; ok: boolean; why?: string }> }
    setSaid(d.sent ? [`${d.sent.filter(x => x.ok).length} of ${d.sent.length} ${d.sent.length === 1 ? 'statement' : 'statements'} sent.`, ...d.sent.filter(x => !x.ok).map(x => `${x.name}: ${x.why}.`)].join(' ') : done); reload(); return true
  }
  return (
    <div style={{ padding: 'clamp(16px, 4vw, 28px)', maxWidth: 1080, color: C.text }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 20 }}>
        <div style={{ flex: '1 1 260px' }}><h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 4px' }}>Customer accounts</h1><p style={{ fontSize: 15, color: C.muted, margin: 0, maxWidth: 560 }}>Customers you let buy now and pay later. The till shows “On account” for them. No interest and no fees.</p></div>
        {may && <button type="button" onClick={() => setAdding(a => !a)} style={btn(true)}>{adding ? 'Close' : 'Open an account'}</button>}
      </div>
      {said && <p role="status" style={{ fontSize: 15, margin: '0 0 16px' }}>{said}</p>}
      {adding && <AddAccount days={data?.days ?? 30} have={rows.filter(r => r.on).map(r => r.id)} busy={busy} onSave={async b => { if (await post(b, 'The account is open.')) setAdding(false) }} />}
      {error && <p role="alert" style={{ color: C.red, fontSize: 15 }}>{String(error)}</p>}
      <div className="m-stat-row" style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 10, marginBottom: 16 }}>
        {([['Owed to you', owing, C.text], ['Overdue', overdue, overdue > 0 ? C.red : C.text], ['All limits added up', limits, C.text]] as const).map(([label, v, color]) => <div key={label} style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 12, padding: 14 }}><div style={{ fontSize: 13, color: C.muted }}>{label}</div><div style={{ fontSize: 22, fontWeight: 700, color }}>{data ? money(v) : '…'}</div></div>)}
      </div>
      {owing > 0 && <div style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 12, padding: 14, marginBottom: 16 }}>
        <div className="m-stat-row" style={{ display: 'grid', gridTemplateColumns: 'repeat(4,minmax(0,1fr))', gap: 10 }}>{AGES.map(([label, lo, hi]) => <div key={label}><div style={{ fontSize: 13, color: C.muted }}>{label}</div><div style={{ fontSize: 17, fontWeight: 600 }}>{money(age(lo, hi))}</div></div>)}</div>
        {late.length > 0 && <div style={{ marginTop: 12, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}><span style={{ fontSize: 15 }}>{late.length} {late.length === 1 ? 'customer is' : 'customers are'} late.</span>
          {may && canEmail.length > 0 && <button type="button" disabled={busy} style={btn()} onClick={() => { if (confirm(`Email a statement to ${canEmail.length} late ${canEmail.length === 1 ? 'customer' : 'customers'}?`)) void post({ action: 'statement', customer_ids: canEmail.map(r => r.id) }, '') }}>Email them statements ({canEmail.length})</button>}</div>}
      </div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <input aria-label="Search customers" placeholder="Search" value={search} onChange={e => setSearch(e.target.value)} style={{ ...field, flex: '1 1 180px', width: 'auto' }} />
        {([['all', 'All'], ['owing', 'Owing'], ['late', 'Late'], ['over', 'Over limit']] as const).map(([k, label]) => <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)} style={{ ...btn(), borderColor: filter === k ? C.green : C.line, color: filter === k ? C.green : C.muted }}>{label}</button>)}
      </div>
      <div className="m-stack" style={{ display: 'grid', gridTemplateColumns: chosen ? 'minmax(0,1fr) minmax(0,400px)' : 'minmax(0,1fr)', gap: 16, alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {loading && !data ? <p style={{ color: C.muted }}>Loading…</p> : !error && rows.length === 0 ? <p style={{ fontSize: 15, color: C.muted }}>No customer has an account yet.{may ? ' Press “Open an account” to let one buy on account.' : ''}</p> : shown.length === 0 && data ? <p style={{ fontSize: 15, color: C.muted }}>Nobody matches.</p> : null}
          {shown.map(r => <button key={r.id} type="button" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)} style={{ textAlign: 'left', background: C.card, color: C.text, border: `1px solid ${open === r.id ? C.green : C.line}`, borderRadius: 12, padding: 14, cursor: 'pointer', fontFamily: 'inherit', display: 'flex', justifyContent: 'space-between', gap: 12 }}>
            <span style={{ minWidth: 0 }}><b style={{ fontSize: 16 }}>{r.name}</b>{r.account_number ? <span style={{ color: C.muted }}> #{r.account_number}</span> : null}
              <span style={{ display: 'block', fontSize: 14, color: r.standing.overdue > 0 || (r.on && r.standing.owes > r.limit_cents) ? C.red : C.muted, marginTop: 3 }}>{[r.standing.overdue > 0 ? `${money(r.standing.overdue)} overdue, oldest ${r.standing.late} ${r.standing.late === 1 ? 'day' : 'days'} late` : '', r.on && r.standing.owes > r.limit_cents ? 'Over the limit' : '', r.on ? `Limit ${money(r.limit_cents)}` : 'Account off'].filter(Boolean).join('. ')}</span></span>
            <span style={{ fontSize: 17, fontWeight: 700, whiteSpace: 'nowrap' }}>{r.standing.owes < 0 ? `${money(-r.standing.owes)} in credit` : r.standing.owes === 0 ? 'Nothing owed' : money(r.standing.owes)}</span>
          </button>)}
        </div>
        {chosen && <AccountPanel key={chosen.id} row={chosen} days={data!.days} may={may} busy={busy} post={post} onClose={() => setOpen(null)} />}
      </div>
      {may && data && <ShopRules days={data.days} managers={data.managers} owner={data.owner} busy={busy} post={post} />}
    </div>
  )
}
function ShopRules({ days, managers, owner, busy, post }: { days: number; managers: boolean; owner: boolean; busy: boolean; post: (b: Record<string, unknown>, done: string) => Promise<boolean> }) {
  const [d, setD] = useState(String(days))
  return (
    <section style={{ marginTop: 28, borderTop: `1px solid ${C.line}`, paddingTop: 18 }}>
      <h2 style={{ fontSize: 17, fontWeight: 700, margin: '0 0 10px' }}>For every account</h2>
      <label style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 15 }}>Days to pay <input inputMode="numeric" value={d} onChange={e => setD(e.target.value.replace(/\D/g, '').slice(0, 3))} style={{ ...field, width: 80 }} /><button type="button" disabled={busy || d === '' || Number(d) > 120 || Number(d) === days} style={btn()} onClick={() => void post({ action: 'shop', days: Number(d) }, 'Saved.')}>Save</button></label>
      {owner && <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 15, minHeight: 44, marginTop: 8 }}><input type="checkbox" checked={managers} disabled={busy} onChange={e => void post({ action: 'shop', managers: e.target.checked }, 'Saved.')} style={{ width: 20, height: 20 }} /> Managers may open accounts, change limits, and write credits and corrections</label>}
    </section>
  )
}
