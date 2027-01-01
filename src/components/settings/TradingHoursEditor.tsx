'use client'
import { useEffect, useRef, useState } from 'react'
import { useRead } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { useBusinessContext } from '@/components/providers/BusinessProvider'
import {
  AU_TIMEZONES, DAY_NAMES, rowsToEditorDays, timeOptions, validateHoursPayload,
  type EditorDay, type HoursRow,
} from '@/lib/trading-hours'
import { useVerticalCopy } from '@/lib/industry/use-industry'

// FIX-ROUND-5 P1 — Settings → Business Profile → Trading hours. The only owner surface that writes
// business_hours (onboarding provision seeds it). Loads and saves via /api/settings/trading-hours;
// every failure is shown to the owner, nothing is reported as saved unless the server said so.

const TIMES = timeOptions(15)

const sel: React.CSSProperties = {
  background: 'var(--bg-input)', border: '1px solid var(--divider)', borderRadius: 8,
  padding: '8px 10px', fontSize: 13, color: 'var(--text-primary)', fontFamily: 'inherit', minWidth: 112,
}

// FIX-ROUND-7 P4 (phone audit 5, V5) — on a phone each day wrapped: the "Closes…" select dropped alone
// onto a second line, splitting "to" from its value and doubling the list. The row was a wrapping flex
// row whose fixed widths (92 + 78 + 112 + 112 + gaps) needed ~450px, more than a 500px screen leaves
// inside the card. It is now a five-column grid — day · Closed · opens · "to" · closes — where the two
// time selects share the remaining width and may shrink (minWidth 0), so a day is always ONE row.
// Measured budget at 500px (≈410px inside the card): 64 + ~62 + 14 + 2 × ≥90 + 4 × 8 ≈ 352px.
export const HOURS_ROW_COLUMNS = 'minmax(64px, 92px) auto minmax(0, 1fr) auto minmax(0, 1fr)'
const rowSel: React.CSSProperties = { ...sel, minWidth: 0, width: '100%', maxWidth: 160, padding: '8px 6px' }

export function TradingHoursEditor() {
  const vc = useVerticalCopy()
  const [days, setDays] = useState<EditorDay[] | null>(null)
  const [timezone, setTimezone] = useState<string>('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [saved, setSaved] = useState(false)

  // M23 — read again after any save and on coming back, but never over hours being edited: `touched` holds until Save.
  const { refreshBusiness } = useBusinessContext()
  const touched = useRef(false)
  const read = useRead<{ hours?: HoursRow[]; timezone?: string | null }>('/api/settings/trading-hours', { what: 'your trading hours', quiet: true })
  const loadError = days ? '' : read.error ?? ''
  useEffect(() => {
    if (!read.data || touched.current) return
    setDays(rowsToEditorDays(read.data.hours ?? []))
    setTimezone(read.data.timezone ?? '')
  }, [read.data])

  function patch(dow: number, change: Partial<EditorDay>) {
    touched.current = true
    setSaved(false); setSaveError('')
    setDays(ds => ds?.map(d => d.day_of_week === dow ? { ...d, ...change } : d) ?? ds)
  }

  async function save() {
    if (!days) return
    const local = validateHoursPayload(days.map(d => ({ day_of_week: d.day_of_week, is_closed: d.is_closed, open: d.open, close: d.close })))
    if (!local.ok) { setSaveError(local.error); return }
    setSaving(true); setSaveError(''); setSaved(false)
    try {
      // Every screen that works from the hours (the roster, bookings, the menu) reads them again: saveFetch tells them.
      const r = await saveFetch('/api/settings/trading-hours', {
        inline: true,
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ days, timezone: timezone || undefined }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) { setSaveError(d.error ?? 'Could not save trading hours.'); return }
      touched.current = false
      setDays(rowsToEditorDays((d.hours ?? []) as HoursRow[]))
      if (d.timezone_changed) await refreshBusiness() // weeks and times everywhere follow the venue's zone
      setSaved(true)
      setTimeout(() => setSaved(false), 2500)
    } catch {
      setSaveError('Network error — your trading hours were not saved.')
    } finally {
      setSaving(false)
    }
  }

  const zones = timezone && !AU_TIMEZONES.some(z => z.value === timezone)
    ? [{ value: timezone, label: timezone }, ...AU_TIMEZONES]
    : AU_TIMEZONES

  return (
    <div id="trading-hours" data-tour="set_hours" style={{ marginTop: 8, paddingTop: 20, borderTop: '1px solid var(--divider)' }}>
      <p style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>Trading hours</p>
      <p style={{ fontSize: 12, color: 'var(--text-tertiary)', marginBottom: 12 }}>
        {/* FIX-ROUND-8 P4 (audit 6 W8) — business-type wording (lib/industry/vertical-copy.ts); missing industry = retail. */}
        {vc.tradingHoursShownOn}, and used by Aria to tell a closed day from a quiet one.
      </p>
      {loadError && (
        <p style={{ fontSize: 12, color: '#ef4444', marginBottom: 10 }}>
          {loadError}{' '}
          <button onClick={() => void read.reload()} style={{ background: 'none', border: 'none', color: 'var(--violet)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12 }}>Try again</button>
        </p>
      )}
      {!days && !loadError && <p style={{ fontSize: 13, color: 'var(--text-tertiary)' }}>Loading…</p>}
      {days && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {days.map(d => (
            <div key={d.day_of_week} data-hours-row style={{ display: 'grid', gridTemplateColumns: HOURS_ROW_COLUMNS, alignItems: 'center', columnGap: 8, maxWidth: 560 }}>
              <span style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{DAY_NAMES[d.day_of_week]}</span>
              <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                <input type="checkbox" checked={d.is_closed} onChange={e => patch(d.day_of_week, { is_closed: e.target.checked })} />
                Closed
              </label>
              {d.is_closed ? (
                <span style={{ fontSize: 12, color: 'var(--text-tertiary)', gridColumn: '3 / 6' }}>Closed all day</span>
              ) : (
                <>
                  <select aria-label={`${DAY_NAMES[d.day_of_week]} opening time`} style={rowSel} value={d.open} onChange={e => patch(d.day_of_week, { open: e.target.value })}>
                    {!d.open && <option value="">Opens…</option>}
                    {d.open && !TIMES.some(t => t.value === d.open) && <option value={d.open}>{d.open}</option>}
                    {TIMES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                  <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>to</span>
                  <select aria-label={`${DAY_NAMES[d.day_of_week]} closing time`} style={rowSel} value={d.close} onChange={e => patch(d.day_of_week, { close: e.target.value })}>
                    {!d.close && <option value="">Closes…</option>}
                    {d.close && !TIMES.some(t => t.value === d.close) && <option value={d.close}>{d.close}</option>}
                    {TIMES.map(t => <option key={t.value} value={t.value}>{t.label}{d.open && t.value < d.open && t.value <= '06:00' ? ', next morning' : ''}</option>)}
                  </select>
                </>
              )}
            </div>
          ))}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 6, flexWrap: 'wrap' }}>
            <span style={{ width: 92, fontSize: 13, fontWeight: 600 }}>Time zone</span>
            <select aria-label="Venue time zone" style={{ ...sel, minWidth: 200 }} value={timezone} onChange={e => { touched.current = true; setTimezone(e.target.value); setSaved(false) }}>
              {!timezone && <option value="">Not set (Melbourne is assumed)</option>}
              {zones.map(z => <option key={z.value} value={z.value}>{z.label}</option>)}
            </select>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', paddingTop: 8 }}>
            <button onClick={save} disabled={saving}
              style={{ padding: '9px 20px', borderRadius: 9, border: 'none', background: 'var(--violet)', color: '#fff', fontSize: 13, fontWeight: 700, cursor: saving ? 'not-allowed' : 'pointer', fontFamily: 'inherit', opacity: saving ? 0.6 : 1 }}>
              {saving ? 'Saving…' : 'Save trading hours'}
            </button>
            {saved && <span style={{ fontSize: 13, color: '#7FB897', fontWeight: 600 }}>✓ Trading hours saved</span>}
          </div>
          {saveError && <p style={{ fontSize: 12, color: '#ef4444', margin: 0 }}>{saveError}</p>}
        </div>
      )}
    </div>
  )
}
