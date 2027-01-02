'use client'
import { useState } from 'react'
import { useRead } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import type { Mark } from '@/lib/brand/powered-by'

/** M80-2 — hide "Powered by Aria", on plans that allow it. */
export default function MarkSetting() {
  const r = useRead<Mark>('/api/brand/mark', { what: 'this setting', quiet: true }), [busy, setBusy] = useState(false), m = r.data
  const set = async (hide: boolean) => { setBusy(true); const x = await saveFetch('/api/brand/mark', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hide }) }); if (x.ok) await r.reload(); setBusy(false) }
  return (
    <div data-testid="mark-setting" style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid color-mix(in srgb, var(--text-primary) 24%, transparent)' }}>
      <label style={{ display: 'flex', gap: 12, alignItems: 'center', minHeight: 44, fontSize: 14, cursor: m?.allowed ? 'pointer' : 'default' }}>
        <input type="checkbox" checked={!!m?.hide && !!m.allowed} disabled={!m?.allowed || busy} onChange={e => void set(e.target.checked)} style={{ width: 20, height: 20, accentColor: '#178260' }} />
        <span>Hide “Powered by Aria” on receipts and customer pages</span>
      </label>
      <p style={{ fontSize: 13, opacity: 0.75, margin: '2px 0 0', lineHeight: 1.5 }}>{!m ? (r.error ? 'This setting could not be read. Reload the page.' : 'Loading…') : m.allowed ? 'Customers may see it for up to ten minutes after you change this.' : m.hide ? 'Your plan shows it again. It will be hidden if you go back to the Pro plan.' : 'The Pro plan can hide it. Your plan shows it.'}</p>
    </div>
  )
}
