'use client'
import MarkSetting from '@/components/brand/MarkSetting'
import { useFill, useRead } from '@/lib/query/use-read'
import { useBusinessContext } from '@/components/providers/BusinessProvider'
import { saveFetch } from '@/lib/api/save-fetch'
import { useState, useEffect } from 'react'
import LogoEditor from '@/components/brand/LogoEditor'
import LookPicker from '@/components/dashboard/next/LookPicker'
import { useStepUp } from '@/components/security/useStepUp'
import { TradingHoursEditor } from '@/components/settings/TradingHoursEditor'
import ConnectVoiceCard from '@/components/voice/ConnectVoiceCard'
import VoiceSettings from '@/components/voice/VoiceSettings'
import { useTabPill } from '@/components/motion/TabPill'
import { ProgressButton } from '@/components/motion/ProgressButton'
import { HoldToConfirm } from '@/components/motion/HoldToConfirm'

interface Business { id: string; name: string; industry: string; abn?: string; city?: string; address?: string; phone?: string; google_place_id?: string | null; google_average_rating?: number | null; google_total_reviews?: number | null; google_reviews_last_synced?: string | null }
interface Outlet { id: string; name: string; address: string | null; phone: string | null; is_active: boolean; is_global: boolean; }

const inp: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', background: 'var(--bg-input)', border: '1px solid var(--divider)',
  borderRadius: 8, padding: '10px 12px', fontSize: 13, color: 'var(--text-primary)',
  outline: 'none', fontFamily: "'Manrope',sans-serif",
}
const lbl: React.CSSProperties = { display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 5, textTransform: 'uppercase', letterSpacing: '0.06em' }

// VOICE-1 P5 — 'Voice' appended (index 5); every existing tab keeps its index.
const TABS = ['Business Profile', 'Notifications', 'Privacy & Data', 'Locations', 'Features', 'Voice']

interface FeatureRow { key: string; label: string; description: string; enabled: boolean }

export default function DashboardSettingsPage() {
  const [tab,     setTab]     = useState(0)
  // MICRO-10 04 — the active tab's underline glides to the tab you pick.
  const tabPill = useTabPill<HTMLDivElement>(tab, 'underline')
  const [name,    setName]    = useState('')
  const [abn,     setAbn]     = useState('')
  const [city,    setCity]    = useState('')
  const [address, setAddress] = useState('')
  const [phone,   setPhone]   = useState('')
  const [saving,  setSaving]  = useState(false)
  const [saved,   setSaved]   = useState(false)
  const [googlePlaceId, setGooglePlaceId] = useState('')
  const [syncing,    setSyncing]    = useState(false)
  const [syncResult, setSyncResult] = useState('')
  const [notifEmail, setNotifEmail] = useState(true)
  const [notifSMS,   setNotifSMS]   = useState(false)
  const [ownerPhone, setOwnerPhone] = useState('')
  const [downloading,   setDownloading]   = useState(false)
  const { stepUpFetch, sheet: stepUpSheet } = useStepUp('Downloading all your data — confirm it\'s you.')
  const [deleteConfirm, setDeleteConfirm] = useState('')
  const [deleting,      setDeleting]      = useState(false)
  const [deleteError,   setDeleteError]   = useState('')
  const [showAddOutlet, setShowAddOutlet] = useState(false)
  const [outletForm,    setOutletForm]    = useState({ name: '', address: '', phone: '', is_active: true })
  const [editingOutlet, setEditingOutlet] = useState<string | null>(null)
  const [savingOutlet,  setSavingOutlet]  = useState(false)
  const [togglingKey,     setTogglingKey]     = useState<string | null>(null)

  // M23 — every list here is the server's, read again after a save. "Lists reverting": a refused switch used to stay flipped
  // on screen (saveFetch never throws, so the old undo in .catch never ran) and went back the next time the page opened.
  const { refreshBusiness } = useBusinessContext()
  const bizR = useRead<{ business?: Business & Record<string, unknown> } & Partial<Business>>('/api/settings/business', { what: 'your settings' })
  const biz = (bizR.data?.business ?? (bizR.data?.id ? bizR.data : null)) as (Business & { owner_phone?: string | null; alert_sms_enabled?: boolean | null }) | null
  const outletsR = useRead<{ outlets?: Outlet[] }>('/api/pos/outlets', { what: 'your locations' }), outlets = outletsR.data?.outlets ?? [], outletsLoading = outletsR.loading
  const featuresR = useRead<{ features?: FeatureRow[] }>(tab === 4 ? '/api/settings/features' : null, { what: 'your features' }), featuresLoading = featuresR.loading
  /** What was just tapped, shown at once; taken away when the server has answered, so its own list is what stays. */
  const [flipping, setFlipping] = useState<Record<string, boolean>>({})
  const features = (featuresR.data?.features ?? []).map(f => (f.key in flipping ? { ...f, enabled: flipping[f.key] } : f))

  async function saveNewOutlet() {
    if (!outletForm.name.trim()) return
    setSavingOutlet(true)
    const res = await saveFetch('/api/pos/outlets', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: outletForm.name.trim(), address: outletForm.address || null, phone: outletForm.phone || null, is_active: true }) })
    const d = await res.json()
    if (d.outlet) { await outletsR.reload(); setShowAddOutlet(false); setOutletForm({ name: '', address: '', phone: '', is_active: true }) }
    setSavingOutlet(false)
  }

  async function updateOutletPatch(id: string, form: typeof outletForm) {
    setSavingOutlet(true)
    const saved = (await saveFetch(`/api/pos/outlets?id=${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: form.name.trim(), address: form.address || null, phone: form.phone || null, is_active: form.is_active }) })).ok
    setSavingOutlet(false)
    if (!saved) return
    await outletsR.reload()
    setEditingOutlet(null)
  }

  async function toggleOutletActive(id: string, next: boolean) {
    setFlipping(f => ({ ...f, [id]: next }))
    await saveFetch(`/api/pos/outlets?id=${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ is_active: next }) })
    await outletsR.reload()
    setFlipping(({ [id]: _done, ...rest }) => rest)
  }

  async function toggleFeature(key: string, next: boolean) {
    setTogglingKey(key)
    setFlipping(f => ({ ...f, [key]: next }))
    await saveFetch('/api/settings/features', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ choices: { [key]: next } }),
    })
    await featuresR.reload()
    setFlipping(({ [key]: _done, ...rest }) => rest)
    setTogglingKey(null)
  }

  useEffect(() => {
    // FIX-ROUND-5 P1 — every "Set your trading hours" link lands here with ?guide=set_hours:
    // open the Business Profile tab and bring the hours editor into view.
    if (new URLSearchParams(window.location.search).get('guide') === 'set_hours') {
      setTab(0)
      setTimeout(() => document.getElementById('trading-hours')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 300)
    }
  }, [])

  // LIVE-REPAIR-3 C5 — the saved SMS settings are loaded too, so a save never overwrites them with blanks.
  const form = { name, abn, city, address, phone, googlePlaceId, ownerPhone, notifSMS }
  useFill<typeof form>(biz && { name: biz.name ?? '', abn: biz.abn ?? '', city: biz.city ?? '', address: biz.address ?? '', phone: biz.phone ?? '', googlePlaceId: biz.google_place_id ?? '', ownerPhone: biz.owner_phone ?? '', notifSMS: !!biz.alert_sms_enabled },
    form, f => { setName(f.name); setAbn(f.abn); setCity(f.city); setAddress(f.address); setPhone(f.phone); setGooglePlaceId(f.googlePlaceId); setOwnerPhone(f.ownerPhone); setNotifSMS(f.notifSMS) })

  async function save() {
    setSaving(true)
    // Before the details have loaded the boxes are empty, and saving them would blank the business.
    if (!biz) { setSaving(false); return }
    const kept = (await saveFetch('/api/settings/business', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, abn, city, address, phone, google_place_id: googlePlaceId || null, owner_phone: ownerPhone || null, alert_sms_enabled: notifSMS }),
    })).ok
    if (kept) await refreshBusiness() // the name and address in the menu and on every other screen
    setSaving(false)
    if (!kept) return // it said "✓ Saved" whatever the server answered
    setSaved(true)
    setTimeout(() => setSaved(false), 2500)
  }

  async function downloadData() {
    setDownloading(true)
    // MICRO-10 06 — reports whether the file was produced, so the button can show ✓ or ✕.
    let ok = false
    try {
      // AUTH-HARDEN-1 P3 — the export asks the owner to confirm it's them (passkey/code/password).
      const res = await stepUpFetch('/api/account/export')
      if (!res.ok) { setDownloading(false); return false }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'aria-data-export.json'
      a.click()
      URL.revokeObjectURL(url)
      ok = true
    } catch { /* silent */ }
    setDownloading(false)
    return ok
  }

  async function deleteAccount() {
    if (deleteConfirm !== 'DELETE MY DATA') return
    setDeleting(true)
    setDeleteError('')
    try {
      const res = await fetch('/api/account/delete', {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: 'DELETE MY DATA' }),
      })
      if (res.ok) { window.location.href = '/goodbye'; return }
      const d = await res.json().catch(() => ({}))
      setDeleteError(d.error ?? 'Deletion failed. Please try again.')
    } catch { setDeleteError('Network error. Please try again.') }
    setDeleting(false)
  }

  async function syncReviews() {
    setSyncing(true)
    setSyncResult('')
    const res = await saveFetch('/api/aria/sync-reviews', {
      inline: true,
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ business_id: biz?.id, place_id: googlePlaceId }),
    }).then(r => r.json()).catch(() => ({ error: 'Network error' }))
    if (res.error === 'not_configured') {
      setSyncResult('⚠️ Google Places API key not configured in Vercel yet')
    } else if (res.ok) {
      setSyncResult(`✅ Synced ${res.reviews_synced} new review${res.reviews_synced !== 1 ? 's' : ''} (${res.total_on_google ?? '?'} total on Google, avg ${res.rating ?? '?'}★)`)
    } else {
      setSyncResult(`❌ ${res.error ?? res.message ?? 'Sync failed'}`)
    }
    setSyncing(false)
  }

  return (
    <div className="aria-settings-root" style={{ minHeight: '100%', background: 'var(--bg-base)', color: 'var(--text-primary)', fontFamily: "'Manrope',sans-serif", padding: '28px 32px', maxWidth: 740, margin: '0 auto' }}>
      {/* FIX-HONESTY-1 — example values (a sample ABN, "123 Collins St", Google's documentation Place ID)
          were styled almost like typed text, so an owner read them as details already saved. They are
          now prefixed "e.g." and drawn faint and italic, the way an example should look. */}
      <style>{'.aria-settings-root input::placeholder, .aria-settings-root textarea::placeholder { color: rgba(255,255,255,0.28); font-style: italic; opacity: 1; }'}</style>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 24px' }}>Settings</h1>
      <LookPicker />
      {stepUpSheet}

      {/* Tab bar */}
      <div ref={tabPill} className="m-tab-scroll" style={{ display: 'flex', gap: 2, marginBottom: 28, borderBottom: '1px solid var(--divider)' }}>
        {TABS.map((t, i) => (
          <button key={t} onClick={() => setTab(i)} aria-pressed={tab === i}
            style={{ padding: '9px 16px', border: 'none', background: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: tab === i ? 700 : 400, color: tab === i ? 'var(--text-primary)' : 'var(--text-secondary)', borderBottom: tab === i ? '2px solid var(--violet)' : '2px solid transparent', marginBottom: -1 }}>
            {t}
          </button>
        ))}
      </div>

      {tab === 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div>
            <label style={lbl}>Business name</label>
            <input style={inp} value={name} onChange={e => setName(e.target.value)} placeholder="Your business name" />
          </div>
          <LogoEditor />
          <MarkSetting />
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 14 }}>
            <div>
              <label style={lbl}>ABN</label>
              <input style={inp} value={abn} onChange={e => setAbn(e.target.value)} placeholder="e.g. 12 345 678 901" />
            </div>
            <div>
              <label style={lbl}>Phone</label>
              <input style={inp} value={phone} onChange={e => setPhone(e.target.value)} placeholder="e.g. 03 9000 0000" />
            </div>
          </div>
          <div>
            <label style={lbl}>City / Suburb</label>
            <input style={inp} value={city} onChange={e => setCity(e.target.value)} placeholder="e.g. Melbourne" />
          </div>
          <div>
            <label style={lbl}>Address</label>
            <input style={inp} value={address} onChange={e => setAddress(e.target.value)} placeholder="e.g. 123 Collins St, Melbourne VIC 3000" />
          </div>
          {/* FIX-ROUND-5 P1 — trading hours (business_hours), saved by its own button. */}
          <TradingHoursEditor />
          {/* Google Reviews */}
          <div style={{ marginTop: 8, paddingTop: 20, borderTop: '1px solid var(--divider)' }}>
            <p style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>Google Reviews</p>
            <p style={{ fontSize: 12, color: 'var(--text-tertiary)', marginBottom: 12 }}>
              Enter your Google Place ID so Aria can monitor and respond to your reviews.{' '}
              <a href="https://developers.google.com/maps/documentation/javascript/examples/places-placeid-finder"
                target="_blank" rel="noopener" style={{ color: 'var(--violet)' }}>
                Find your Place ID
              </a>
            </p>
            <input
              data-tour="connect_google"
              value={googlePlaceId}
              onChange={e => setGooglePlaceId(e.target.value)}
              placeholder="e.g. ChIJ… (copy it from Google)"
              style={inp}
            />
            {googlePlaceId && (
              <button
                onClick={syncReviews}
                disabled={syncing}
                style={{ marginTop: 10, padding: '8px 16px', borderRadius: 8, border: 'none',
                  background: syncing ? 'var(--bg-elevated)' : '#4285F4',
                  color: syncing ? 'var(--text-tertiary)' : '#fff',
                  fontSize: 12, fontWeight: 700, cursor: syncing ? 'not-allowed' : 'pointer',
                  fontFamily: 'inherit' }}>
                {syncing ? '⏳ Syncing…' : '🔄 Sync Reviews Now'}
              </button>
            )}
            {syncResult && (
              <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 8 }}>{syncResult}</p>
            )}
          </div>

          {biz?.industry && (
            <div style={{ padding: '10px 14px', background: 'var(--bg-elevated)', borderRadius: 8, fontSize: 12, color: 'var(--text-secondary)' }}>
              Industry: <strong style={{ color: 'var(--text-primary)' }}>{biz.industry}</strong> · To change industry, contact support.
            </div>
          )}
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', paddingTop: 8 }}>
            <button onClick={save} disabled={saving}
              style={{ padding: '10px 24px', borderRadius: 9, border: 'none', background: 'var(--violet)', color: '#fff', fontSize: 13, fontWeight: 700, cursor: saving ? 'not-allowed' : 'pointer', fontFamily: 'inherit' }}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
            {saved && <span style={{ fontSize: 13, color: '#7FB897', fontWeight: 600 }}>✓ Saved</span>}
          </div>
        </div>
      )}

      {tab === 2 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
          <p style={{ fontSize: 12, color: 'var(--text-tertiary)', lineHeight: 1.6 }}>
            Your data is stored securely in Australia. Aria never sells your data to third parties.
          </p>

          {/* Download */}
          <div style={{ padding: '18px 20px', background: 'var(--bg-elevated)', borderRadius: 10, border: '1px solid var(--divider)' }}>
            <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>Download my data</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 14, lineHeight: 1.6 }}>
              Export all your business data, customers, sales, and Aria conversations as a JSON file.
            </div>
            {/* MICRO-10 06 — the button becomes the progress: spinner while preparing, then ✓ or ✕. */}
            <ProgressButton onRun={downloadData} disabled={downloading} workingLabel="Preparing…" successLabel="Downloaded" errorLabel="Didn’t download"
              style={{ padding: '9px 20px', borderRadius: 8, border: '1px solid var(--divider)', background: 'var(--bg-base)', color: 'var(--text-primary)', fontSize: 13, fontWeight: 600, cursor: downloading ? 'not-allowed' : 'pointer', fontFamily: 'inherit', opacity: downloading ? 0.6 : 1 }}>
              {downloading ? '⏳ Preparing…' : '⬇ Download my data'}
            </ProgressButton>
          </div>

          {/* Delete */}
          <div style={{ padding: '18px 20px', background: 'rgba(239,68,68,0.04)', borderRadius: 10, border: '1px solid rgba(239,68,68,0.2)' }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: '#ef4444', marginBottom: 4 }}>Delete my account</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 14, lineHeight: 1.6 }}>
              This is permanent and cannot be undone. All businesses, customers, sales history, and Aria data will be deleted immediately.
            </div>
            <label style={{ ...lbl, marginBottom: 6 }}>Type DELETE MY DATA to confirm</label>
            <input style={{ ...inp, marginBottom: 12 }} value={deleteConfirm}
              onChange={e => setDeleteConfirm(e.target.value)}
              placeholder="DELETE MY DATA" />
            {deleteError && <p style={{ fontSize: 12, color: '#ef4444', marginBottom: 10 }}>{deleteError}</p>}
            {/* MICRO-10 02 — an EXTRA deliberate step on top of the typed confirmation, never instead of it:
                the button stays disabled until DELETE MY DATA is typed, then must be held (or tapped twice). */}
            <HoldToConfirm onConfirm={() => void deleteAccount()} armedLabel="Tap again to delete"
              hint="Press and hold to delete, or tap twice."
              disabled={deleting || deleteConfirm !== 'DELETE MY DATA'}
              style={{ padding: '9px 20px', borderRadius: 8, border: 'none', background: deleteConfirm === 'DELETE MY DATA' ? '#ef4444' : 'var(--bg-elevated)', color: deleteConfirm === 'DELETE MY DATA' ? '#fff' : 'var(--text-tertiary)', fontSize: 13, fontWeight: 700, cursor: (deleting || deleteConfirm !== 'DELETE MY DATA') ? 'not-allowed' : 'pointer', fontFamily: 'inherit', transition: 'background 200ms' }}>
              {deleting ? 'Deleting…' : 'Hold to delete account'}
            </HoldToConfirm>
          </div>
        </div>
      )}

      {tab === 3 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {outletsLoading ? <p style={{ fontSize: 13, color: 'var(--text-tertiary)' }}>Loading…</p> : (
            <>
              {outlets.map(o => (
                <div key={o.id} style={{ padding: '14px 16px', borderRadius: 10, border: '1px solid var(--divider)', background: 'var(--bg-elevated)' }}>
                  {editingOutlet === o.id ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div><label style={lbl}>Name *</label><input style={inp} value={outletForm.name} onChange={e => setOutletForm(f => ({ ...f, name: e.target.value }))} placeholder="Location name" /></div>
                      <div><label style={lbl}>Address</label><input style={inp} value={outletForm.address} onChange={e => setOutletForm(f => ({ ...f, address: e.target.value }))} placeholder="e.g. 123 Bay St, Brighton VIC 3186" /></div>
                      <div><label style={lbl}>Phone</label><input style={inp} value={outletForm.phone} onChange={e => setOutletForm(f => ({ ...f, phone: e.target.value }))} placeholder="e.g. 03 9000 0000" /></div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button onClick={() => updateOutletPatch(o.id, outletForm)} disabled={savingOutlet || !outletForm.name.trim()}
                          style={{ padding: '7px 16px', borderRadius: 8, border: 'none', background: 'var(--violet)', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', opacity: savingOutlet || !outletForm.name.trim() ? 0.5 : 1 }}>
                          {savingOutlet ? '…' : 'Save'}
                        </button>
                        <button onClick={() => setEditingOutlet(null)} style={{ padding: '7px 14px', borderRadius: 8, border: '1px solid var(--divider)', background: 'transparent', color: 'var(--text-tertiary)', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' }}>Cancel</button>
                      </div>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <div style={{ flex: 1 }}>
                        <p style={{ fontSize: 14, fontWeight: 700, margin: 0 }}>{o.name}{o.is_global ? ' (Default)' : ''}</p>
                        {o.address && <p style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '2px 0 0' }}>{o.address}</p>}
                        {o.phone && <p style={{ fontSize: 12, color: 'var(--text-tertiary)', margin: '1px 0 0' }}>{o.phone}</p>}
                      </div>
                      <button onClick={() => toggleOutletActive(o.id, !o.is_active)} title="Toggle active"
                        style={{ fontSize: 10, padding: '3px 8px', borderRadius: 99, border: 'none', background: (flipping[o.id] ?? o.is_active) ? 'rgba(0,176,64,0.12)' : 'rgba(120,120,120,0.12)', color: (flipping[o.id] ?? o.is_active) ? '#00B140' : 'var(--text-tertiary)', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
                        {(flipping[o.id] ?? o.is_active) ? '● Active' : '○ Inactive'}
                      </button>
                      <button onClick={() => { setEditingOutlet(o.id); setOutletForm({ name: o.name, address: o.address ?? '', phone: o.phone ?? '', is_active: o.is_active }); }}
                        style={{ fontSize: 12, background: 'none', border: 'none', color: 'var(--violet)', cursor: 'pointer', fontFamily: 'inherit', padding: '4px 8px' }}>
                        ✏️ Edit
                      </button>
                    </div>
                  )}
                </div>
              ))}
              {!showAddOutlet ? (
                <button onClick={() => { setShowAddOutlet(true); setOutletForm({ name: '', address: '', phone: '', is_active: true }); }}
                  style={{ padding: '10px 20px', borderRadius: 9, border: '1px dashed var(--divider)', background: 'transparent', color: 'var(--violet)', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
                  + Add location
                </button>
              ) : (
                <div style={{ padding: '16px', borderRadius: 10, border: '1px solid var(--divider)', background: 'var(--bg-elevated)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <p style={{ fontSize: 13, fontWeight: 700, margin: 0 }}>New location</p>
                  <div><label style={lbl}>Name *</label><input style={inp} value={outletForm.name} onChange={e => setOutletForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Brighton CBD" /></div>
                  <div><label style={lbl}>Address</label><input style={inp} value={outletForm.address} onChange={e => setOutletForm(f => ({ ...f, address: e.target.value }))} placeholder="e.g. 123 Bay St, Brighton VIC 3186" /></div>
                  <div><label style={lbl}>Phone</label><input style={inp} value={outletForm.phone} onChange={e => setOutletForm(f => ({ ...f, phone: e.target.value }))} placeholder="e.g. 03 9000 0000" /></div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button onClick={saveNewOutlet} disabled={savingOutlet || !outletForm.name.trim()}
                      style={{ padding: '8px 20px', borderRadius: 9, border: 'none', background: 'var(--violet)', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', opacity: savingOutlet || !outletForm.name.trim() ? 0.5 : 1 }}>
                      {savingOutlet ? 'Adding…' : 'Add location'}
                    </button>
                    <button onClick={() => setShowAddOutlet(false)} style={{ padding: '8px 16px', borderRadius: 9, border: '1px solid var(--divider)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit' }}>Cancel</button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {tab === 1 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {([
            { key: 'email', label: 'Email alerts', desc: 'Low stock alerts, reorder agent summaries, daily briefings', val: notifEmail, set: setNotifEmail },
            { key: 'sms', label: 'SMS alerts', desc: 'Critical alerts only (out of stock, large variance)', val: notifSMS, set: setNotifSMS },
          ] as const).map(item => (
            <div key={item.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 0', borderBottom: '1px solid var(--divider)' }}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 600 }}>{item.label}</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>{item.desc}</div>
              </div>
              <button onClick={() => item.set((v: boolean) => !v)} style={{
                width: 44, height: 24, borderRadius: 12, border: 'none', cursor: 'pointer',
                background: item.val ? 'var(--violet)' : 'var(--bg-elevated)', position: 'relative', transition: 'background 200ms',
              }}>
                <div style={{ position: 'absolute', top: 3, left: item.val ? 23 : 3, width: 18, height: 18, borderRadius: '50%', background: '#fff', transition: 'left 200ms' }} />
              </button>
            </div>
          ))}
          <p style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>SMS alerts require your mobile number below.</p>
      <div style={{ marginTop: 12 }}>
        <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Mobile for SMS alerts</label>
        <input type="tel" value={ownerPhone} onChange={e => setOwnerPhone(e.target.value)}
          placeholder="+61400000000" style={{ width: '100%', padding: '9px 12px', borderRadius: 9, border: '1px solid rgba(255,255,255,0.1)', background: 'var(--bg-base)', color: 'var(--text-primary)', fontSize: 13, outline: 'none' }} />
      </div>
        </div>
      )}

      {tab === 5 && <ConnectVoiceCard />}
      {/* PARITY-13 P3 — voice choice and speed in Settings too (the same per-device prefs the Ask
          🎙️ popover writes). Renders nothing until a voice provider is connected. */}
      {tab === 5 && (
        <div style={{ marginTop: 16, display: 'flex', alignItems: 'center', gap: 10, minHeight: 44 }}>
          <span style={{ fontSize: 13, opacity: 0.8 }}>This device — voice, speed and dictation language:</span>
          <VoiceSettings />
        </div>
      )}

      {tab === 4 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <p style={{ fontSize: 12, color: 'var(--text-tertiary)', marginBottom: 16, lineHeight: 1.6 }}>
            Aria set a sensible default for these when you onboarded. Turn any of them on or off — a feature you turn off is hidden from your dashboard, not deleted, and you can turn it back on anytime.
          </p>
          {featuresLoading ? (
            <p style={{ fontSize: 13, color: 'var(--text-tertiary)' }}>Loading…</p>
          ) : (
            features.map(f => (
              <div key={f.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 0', borderBottom: '1px solid var(--divider)' }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>{f.label}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>{f.description}</div>
                </div>
                <button
                  onClick={() => toggleFeature(f.key, !f.enabled)}
                  disabled={togglingKey === f.key}
                  style={{
                    width: 44, height: 24, borderRadius: 12, border: 'none', cursor: togglingKey === f.key ? 'not-allowed' : 'pointer',
                    background: f.enabled ? 'var(--violet)' : 'var(--bg-elevated)', position: 'relative', transition: 'background 200ms',
                    opacity: togglingKey === f.key ? 0.6 : 1,
                  }}>
                  <div style={{ position: 'absolute', top: 3, left: f.enabled ? 23 : 3, width: 18, height: 18, borderRadius: '50%', background: '#fff', transition: 'left 200ms' }} />
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}