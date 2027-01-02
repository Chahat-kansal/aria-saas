'use client'
import { useRead } from '@/lib/query/use-read'
import { useBusiness } from '@/components/providers/BusinessProvider'
import { LIST_FROM, type SaleRecord, type State } from '@/lib/money/sale-records'

/** M280 — if you ever sold the shop: the records a buyer asks for, which are here, and which are missing. No value, no advice. */
const WORD: Record<State, string> = { here: 'Here', part: 'Partly here', missing: 'Missing', not_kept: 'Not kept in Aria', unread: 'Could not look' }
const GROUPS: Array<[string, State[]]> = [['To find or add', ['missing', 'part', 'unread']], ['Here already', ['here']], ['Kept by you or your accountant', ['not_kept']]]
const line = '1px solid color-mix(in srgb, var(--text-primary) 24%, transparent)', dim: React.CSSProperties = { fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.5, margin: 0 }

export default function SaleRecordsPage() {
  const id = String(useBusiness()?.id ?? ''), r = useRead<{ records: SaleRecord[] }>('/api/money/sale-records', { what: 'your records', quiet: true }), all = r.data?.records
  const link = (h: string) => h + (h.startsWith('/print/') ? '?business_id=' + encodeURIComponent(id) : '')
  return (
    <div style={{ padding: '20px 16px 48px', maxWidth: 860, color: 'var(--text-primary)' }}>
      <a href="/dashboard/finance" style={{ ...dim, display: 'inline-flex', minHeight: 44, alignItems: 'center' }}>Finance</a>
      <h1 style={{ color: 'var(--text-primary)', fontSize: 24, fontWeight: 700, margin: '0 0 4px' }}>If you ever sold the shop</h1>
      <p style={dim}>The records a buyer usually asks for, and which ones you have here. It puts no value on the shop, and it is a list, not advice. Your accountant and solicitor can tell you what your sale needs.</p>
      {r.error && !all && <div role="alert" style={{ marginTop: 16 }}><p style={{ ...dim, color: 'var(--text-primary)' }}>{r.error}</p><button onClick={() => void r.reload()} style={{ minHeight: 44, padding: '0 16px', marginTop: 8, borderRadius: 10, border: line, background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }}>Try again</button></div>}
      {!all && !r.error && <div aria-busy="true" aria-label="Looking through your records" style={{ height: 220, borderRadius: 12, background: 'var(--bg-surface)', marginTop: 16 }} />}
      {all && GROUPS.map(([title, states]) => { const list = all.filter(x => states.includes(x.state)); return list.length > 0 && (
        <section key={title} style={{ marginTop: 24 }}>
          <h2 style={{ color: 'var(--text-primary)', fontSize: 16, fontWeight: 700, margin: '0 0 2px' }}>{title} ({list.length})</h2>
          {list.map(x => (
            <div key={x.id} data-record={x.id} data-state={x.state} style={{ padding: '14px 0', borderBottom: line }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'baseline' }}><span style={{ fontSize: 15, fontWeight: 600 }}>{x.name}</span><span style={{ ...dim, whiteSpace: 'nowrap', fontWeight: 600, color: 'var(--text-primary)' }}>{WORD[x.state]}</span></div>
              <p style={dim}>{x.why}</p><p style={{ ...dim, color: 'var(--text-primary)' }}>{x.says} {x.href && <a href={link(x.href)} style={{ color: 'inherit', textDecoration: 'underline', display: 'inline-flex', minHeight: 32, alignItems: 'center', fontWeight: 600 }}>{x.open}</a>}</p>
            </div>))}
        </section>) })}
      {all && <p style={{ ...dim, marginTop: 20 }}>The list follows <a href={LIST_FROM.url} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>{LIST_FROM.name}</a>.</p>}
    </div>
  )
}
