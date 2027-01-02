'use client'
import Link from 'next/link'
import { useState } from 'react'
import { useRead } from '@/lib/query/use-read'
import type { Line } from '@/lib/aria/ledger/after-yes'

/** V20 — everything you said yes to, with the till's figure before and after. */
const ink = 'var(--text-primary, #E8EDE7)', soft = 'var(--text-secondary, #A8B5A8)', line = '1px solid var(--divider, rgba(232,237,231,.16))'
const day = (ymd: string) => `${Number(ymd.slice(8, 10))}/${Number(ymd.slice(5, 7))}`
const PAGE = 15

export default function Page() {
  const { data = null, error, reload } = useRead<{ lines: Line[]; more: number }>('/api/aria/after', { quiet: true, what: 'what came of it' }), [shown, setShown] = useState(PAGE)
  const btn: React.CSSProperties = { minHeight: 44, padding: '0 16px', borderRadius: 12, fontSize: 15, fontWeight: 600, border: line, background: 'transparent', color: ink, cursor: 'pointer' }
  return (
    <main className="p-6 m-pad" style={{ maxWidth: 760, color: ink }}>
      <h1 style={{ margin: '0 0 4px', fontSize: 24, fontWeight: 500 }}>After you said yes</h1>
      <p style={{ margin: '0 0 20px', fontSize: 15, lineHeight: 1.5, color: soft }}>The 14 days before each yes beside the 14 days after it, counted from your till. It shows what happened, not why: other things change in a shop too. <Link href="/dashboard/approvals" style={{ color: 'inherit' }}>Waiting on you</Link></p>
      {error && <p role="alert" style={{ fontSize: 15 }}>{error} <button style={{ ...btn, marginLeft: 8 }} onClick={() => void reload()}>Try again</button></p>}
      {!data && !error && <p style={{ fontSize: 15, color: soft }}>Counting…</p>}
      {data && data.lines.length === 0 && <p style={{ fontSize: 15, color: soft }}>You have not said yes to anything in the last 90 days.</p>}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {(data?.lines ?? []).slice(0, shown).map(l => (
          <li key={l.id} style={{ padding: '14px 0', borderTop: line }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.4, overflowWrap: 'anywhere', minWidth: 0 }}>{l.what}</h2>
              <span style={{ fontSize: 14, color: soft, whiteSpace: 'nowrap' }}>{day(l.on)}</span>
            </div>
            <p style={{ margin: '2px 0 0', fontSize: 14, color: soft, lineHeight: 1.45 }}>{l.done}</p>
            {l.measure && (l.before !== null || l.after !== null) && <dl style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, margin: '8px 0 0', fontVariantNumeric: 'tabular-nums' }}>
              <dt style={{ gridColumn: '1 / -1', fontSize: 14 }}>{l.measure}</dt>
              <dd style={{ margin: 0, fontSize: 14, color: soft }}>Before<br /><b style={{ fontSize: 17, color: ink }}>{l.before ?? 'Unknown'}</b></dd>
              <dd style={{ margin: 0, fontSize: 14, color: soft }}>After<br /><b style={{ fontSize: 17, color: ink }}>{l.after ?? (l.state === 'waiting' && l.read_on ? `Counted on ${day(l.read_on)}` : 'Unknown')}</b></dd>
            </dl>}
            {(l.note || l.state === 'cannot_tell') && <p style={{ margin: '8px 0 0', fontSize: 14, lineHeight: 1.5 }}>{l.state === 'cannot_tell' && <b>Cannot tell. </b>}{l.note}</p>}
          </li>
        ))}
      </ul>
      {(data?.lines.length ?? 0) > shown && <button style={{ ...btn, marginTop: 12 }} onClick={() => setShown(n => n + PAGE)}>Show more</button>}
      {!!data?.more && shown >= data.lines.length && <p style={{ fontSize: 14, color: soft }}>{data.more} older ones are not shown.</p>}
    </main>
  )
}
