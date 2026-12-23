'use client'
/** POS-2 — at close of day: bills nobody has paid yet. They are not in the takings, so someone has to look. */
import { useEffect, useState } from 'react'
import type { Bill } from './useOpenBills'
const money = (n: number) => 'A$' + (Number(n) || 0).toFixed(2)
export default function OpenBillsAtClose({ style }: { style?: React.CSSProperties }) {
  const [bills, setBills] = useState<Bill[] | null>(null), [failed, setFailed] = useState(false)
  useEffect(() => { fetch('/api/pos/open-bills', { cache: 'no-store' }).then(async r => { const d = await r.json().catch(() => null); if (r.ok && Array.isArray(d?.bills)) setBills(d.bills); else setFailed(true) }).catch(() => setFailed(true)) }, [])
  const box: React.CSSProperties = { background: '#5A3B0C', color: '#fff', borderRadius: 12, padding: 12, fontSize: 14, lineHeight: 1.5, ...style }
  if (failed) return <div role="status" style={box}>Unpaid tables and tabs could not be checked. Look at the till before you close.</div>
  if (!bills || bills.length === 0) return null
  const left = bills.reduce((s, b) => s + b.total - b.paid, 0)
  return (
    <div role="status" style={box}>
      <strong>{bills.length === 1 ? '1 table or tab is not paid' : `${bills.length} tables and tabs are not paid`}: {money(left)}</strong>
      <div>{bills.slice(0, 8).map(b => `${b.label} ${money(b.total - b.paid)}`).join(', ')}{bills.length > 8 ? ` and ${bills.length - 8} more` : ''}. This is not in the takings. It stays open until it is paid or closed.</div>
      <a href="/pos/terminal?tabs=1" style={{ color: '#fff', textDecoration: 'underline', display: 'inline-flex', alignItems: 'center', minHeight: 44, fontWeight: 700 }}>Open them on the till</a>
    </div>
  )
}
