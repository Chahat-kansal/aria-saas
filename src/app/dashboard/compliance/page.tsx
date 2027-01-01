'use client'
import { saveFetch } from '@/lib/api/save-fetch'
import Link from 'next/link'
import CatchInput from '@/components/catch/CatchInput'
import { useState, useEffect, useCallback, useRef } from 'react'
import { useBusinessContext } from '@/components/providers/BusinessProvider'
import { Licences } from '@/components/licence/Licences'
import { AlcoholHoursCard } from '@/components/licence/AlcoholHoursCard'
import { kindOf } from '@/lib/licence/papers'
import { buildSurchargeBanCard } from '@/lib/aria/compute/surcharge-card'

interface BasDraft {
  id: string; quarter: string | null; period_start: string; period_end: string
  due_date: string | null; status: string | null
  g1_total_sales: number | null; field_1a_gst_on_sales: number | null
  field_1b_gst_credits: number | null; net_gst: number | null
  w1_total_salary_wages: number | null; w2_amounts_withheld: number | null
  total_super: number | null; total_payable: number | null; notes: string | null
}
interface TaxCalendarEntry { label: string; type: string; date: string; days_until: number }
interface BasData {
  quarter: string; period_start: string; period_end: string
  due_date: string; days_until_due: number
  draft: BasDraft | null; total_expenses: number; gst_on_expenses: number
  prior_gst: number | null; tax_calendar: TaxCalendarEntry[]
}

interface CheckItem {
  id: string; title: string; description: string; category: string
  due_date?: string | null; expiry_date?: string | null
  status: 'pending' | 'done' | 'overdue' | 'na'
  evidence_note?: string | null; evidence_url?: string | null
  document_url?: string | null; reminder_enabled?: boolean
  priority: 'high' | 'medium' | 'low'
}

const CATEGORY_ICONS: Record<string, string> = {
  food_safety: '🍽️', liquor: '🍺', employment: '👷', fire: '🔥',
  tax: '💰', insurance: '🛡️', privacy: '🔐', health: '🏥', general: '📋',
}
const STATUS_CONFIG: Record<string, { bg: string; color: string; label: string }> = {
  pending: { bg: 'rgba(245,158,11,0.1)', color: '#F59E0B', label: 'Pending' },
  done:    { bg: 'rgba(34,197,94,0.1)',  color: '#22C55E', label: 'Done' },
  overdue: { bg: 'rgba(239,68,68,0.1)',  color: '#F87171', label: 'Overdue' },
  na:      { bg: 'rgba(107,114,128,0.1)', color: '#9CA3AF', label: 'N/A' },
}
const PRIORITY_DOT: Record<string, string> = { high: '#EF4444', medium: '#F59E0B', low: '#22C55E' }
const C = {
  bg: 'var(--bg-base)', card: 'var(--bg-surface)', text: 'var(--text-primary)',
  muted: 'var(--text-secondary)', dim: 'var(--text-tertiary)', border: 'rgba(255,255,255,0.07)',
  green: '#22C55E', red: '#EF4444', amber: '#F59E0B',
}
const BTN: React.CSSProperties = { padding: '6px 16px', borderRadius: 8, border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12, fontWeight: 600 }
const PILL: React.CSSProperties = { padding: '2px 8px', borderRadius: 99, fontSize: 10, fontWeight: 700 }

function daysUntil(d: string | null | undefined): number | null {
  if (!d) return null
  return Math.ceil((new Date(d).getTime() - Date.now()) / 86400000)
}

function CircleScore({ pct, attention }: { pct: number; attention: number }) {
  const r = 48; const circ = 2 * Math.PI * r
  const col = pct > 80 ? C.green : pct >= 60 ? C.amber : C.red
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
      <div style={{ position: 'relative', width: 120, height: 120 }}>
        <svg width={120} height={120} style={{ transform: 'rotate(-90deg)' }}>
          <circle cx={60} cy={60} r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={10} />
          <circle cx={60} cy={60} r={r} fill="none" stroke={col} strokeWidth={10}
            strokeDasharray={`${(pct / 100) * circ} ${circ}`} strokeLinecap="round"
            style={{ transition: 'stroke-dasharray 0.6s' }} />
        </svg>
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
          <span style={{ fontSize: 26, fontWeight: 800, color: col }}>{pct}%</span>
          <span style={{ fontSize: 11, color: C.muted }}>Compliant</span>
        </div>
      </div>
      {attention > 0 && <p style={{ fontSize: 12, color: C.muted, margin: 0 }}>{attention} item{attention !== 1 ? 's' : ''} need attention</p>}
    </div>
  )
}

export default function CompliancePage() {
  const { business } = useBusinessContext()
  const [items, setItems] = useState<CheckItem[]>([])
  const [loading, setLoading] = useState(true)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [editNote, setEditNote] = useState<Record<string, string>>({})
  const [editUrl, setEditUrl] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState<string | null>(null)
  const [uploading, setUploading] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | 'pending' | 'overdue' | 'done'>('all')
  const [activeTab, setActiveTab] = useState<'checklist' | 'calendar' | 'bas'>('checklist')
  const [calDate, setCalDate] = useState(new Date())
  const [calSelected, setCalSelected] = useState<number | null>(null)
  const [basData, setBasData] = useState<BasData | null>(null)
  // The venue's own surcharge setting. null until read — the card treats that as "does not
  // surcharge", which is the calm default rather than the loud one.
  const [surchargeOn, setSurchargeOn] = useState<boolean | null>(null)
  const [surchargeRate, setSurchargeRate] = useState<number | null>(null)
  const [basLoading, setBasLoading] = useState(false)
  const [basCopied, setBasCopied] = useState(false)
  const fileRefs = useRef<Record<string, HTMLInputElement | null>>({})

  const load = useCallback(async () => {
    if (!business?.id) return
    setLoading(true)
    try {
      const res = await fetch('/api/compliance?business_id=' + business.id)
      const d = await res.json()
      let loaded: CheckItem[] = d.items ?? []
      if (!loaded.some(i => !kindOf(i.category)) && business.industry) {
        const sr = await fetch(`/api/compliance?business_id=${business.id}&action=seed&industry=${encodeURIComponent(business.industry)}`)
        const sd = await sr.json()
        loaded = [...loaded, ...(sd.items ?? [])]
      }
      const now = new Date()
      const processed = loaded.map(item =>
        item.status === 'pending' && item.due_date && new Date(item.due_date) < now
          ? { ...item, status: 'overdue' as const } : item
      )
      setItems(processed)
      const notes: Record<string, string> = {}
      const urls: Record<string, string> = {}
      processed.forEach(i => {
        if (i.evidence_note) notes[i.id] = i.evidence_note
        if (i.evidence_url) urls[i.id] = i.evidence_url
      })
      setEditNote(notes); setEditUrl(urls)
    } catch (e) { console.warn('[non-fatal]', e) }
    setLoading(false)
  }, [business?.id, business?.industry])

  useEffect(() => { load() }, [load])

  // M14 phase 6 — the venue's own surcharge position, for the card above. Deliberately its own
  // effect: if this read fails the compliance page is unaffected and the card falls back to the
  // calm "does not surcharge" wording, which is the honest default when nothing was read.
  useEffect(() => {
    if (!business?.id) return
    let cancelled = false
    fetch('/api/pricing/card-cost')
      .then(r => r.ok ? r.json() : null)
      .then((d: { assessment?: { action_required?: boolean; surcharge_today_pct?: number | null } } | null) => {
        if (cancelled || !d?.assessment) return
        setSurchargeOn(Boolean(d.assessment.action_required))
        setSurchargeRate(d.assessment.surcharge_today_pct ?? null)
      })
      .catch(() => { /* non-fatal — the card has a correct default */ })
    return () => { cancelled = true }
  }, [business?.id])

  useEffect(() => {
    if (!business?.id) return
    setBasLoading(true)
    fetch('/api/compliance/bas?business_id=' + business.id)
      .then(r => r.json())
      .then(d => { if (!d.error) setBasData(d) })
      .catch(() => null)
      .finally(() => setBasLoading(false))
  }, [business?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  async function patch(id: string, payload: Record<string, unknown>) {
    setSaving(id)
    await saveFetch('/api/compliance', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, ...payload }),
    }).catch(() => null)
    setSaving(null)
  }

  async function updateStatus(id: string, status: CheckItem['status']) {
    setItems(prev => prev.map(i => i.id === id ? { ...i, status } : i))
    await patch(id, { status })
  }

  async function saveEvidence(id: string) {
    await patch(id, { evidence_note: editNote[id] ?? null, evidence_url: editUrl[id] ?? null })
    setItems(prev => prev.map(i => i.id === id ? { ...i, evidence_note: editNote[id], evidence_url: editUrl[id] } : i))
  }

  async function uploadDoc(id: string, file: File) {
    setUploading(id)
    try {
      const form = new FormData()
      form.append('file', file); form.append('itemId', id)
      const res = await saveFetch('/api/compliance/upload', { method: 'POST', body: form })
      const { url } = await res.json()
      if (url) setItems(prev => prev.map(i => i.id === id ? { ...i, document_url: url } : i))
    } catch (e) { console.warn('[non-fatal]', e) }
    setUploading(null)
  }

  async function toggleReminder(id: string, enabled: boolean) {
    setItems(prev => prev.map(i => i.id === id ? { ...i, reminder_enabled: enabled } : i))
    await patch(id, { reminder_enabled: enabled })
  }

  // M277 — licences, insurance and the lease have their own list above; the checklist and its score are the rest.
  const papers = items.filter(i => kindOf(i.category)), checks = items.filter(i => !kindOf(i.category))
  const done = checks.filter(i => i.status === 'done').length
  const overdue = checks.filter(i => i.status === 'overdue').length
  const pending = checks.filter(i => i.status === 'pending').length
  const progress = checks.length > 0 ? Math.round((done / checks.length) * 100) : 0
  const attention = pending + overdue
  const filtered = checks.filter(i => filter === 'all' || i.status === filter)
  const byCategory = filtered.reduce((acc: Record<string, CheckItem[]>, item) => {
    const cat = item.category ?? 'general'
    if (!acc[cat]) acc[cat] = []
    acc[cat].push(item); return acc
  }, {})

  const calYear = calDate.getFullYear(); const calMonth = calDate.getMonth()
  const firstDay = new Date(calYear, calMonth, 1).getDay()
  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate()
  const byDay: Record<number, CheckItem[]> = {}
  items.forEach(item => {
    if (!item.expiry_date) return
    const d = new Date(item.expiry_date)
    if (d.getFullYear() === calYear && d.getMonth() === calMonth) {
      const day = d.getDate()
      if (!byDay[day]) byDay[day] = []
      byDay[day].push(item)
    }
  })
  const cells = [...Array(firstDay).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)]
  const dotCol = (item: CheckItem) => {
    const d = daysUntil(item.expiry_date)
    return d === null ? C.dim : d < 0 ? C.red : d <= 30 ? C.amber : C.green
  }

  return (
    <div style={{ minHeight: '100%', background: C.bg, color: C.text, fontFamily: "'Inter',sans-serif", padding: '24px clamp(16px, 4vw, 28px)' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 20 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: 4 }}>Compliance</h1>
          <p style={{ fontSize: 13, color: C.muted }}>Stay on top of licenses, certifications, and legal obligations.</p>
          <a href="/dashboard/compliance/decisions" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, fontSize: 15, color: C.text, textUnderlineOffset: 3 }}>What Aria decides about people</a>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {([
            { id: 'checklist', label: '✅ Checklist' },
            { id: 'calendar',  label: '📅 Calendar' },
            { id: 'bas',       label: '📋 BAS' },
          ] as const).map(t => (
            <button key={t.id} onClick={() => setActiveTab(t.id)}
              style={{ ...BTN, background: activeTab === t.id ? '#7FB897' : 'rgba(255,255,255,0.06)', color: activeTab === t.id ? '#0E1611' : C.muted, border: '1px solid ' + (activeTab === t.id ? 'transparent' : C.border) }}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {business?.id && !loading && <Licences businessId={business.id} timezone={business.timezone} rows={papers} onChanged={load} />}
      {business?.id && <p style={{ margin: '0 0 16px' }}><Link href="/dashboard/compliance/food" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, color: C.text, fontSize: 15, fontWeight: 600, textDecoration: 'underline' }}>Food safety record: temperatures, cooling, cleaning and deliveries</Link></p>}
      {business?.id && <AlcoholHoursCard />}

      {checks.length > 0 && (
        <div style={{ display: 'flex', gap: 16, marginBottom: 24, alignItems: 'center' }}>
          <div style={{ background: C.card, border: '1px solid ' + C.border, borderRadius: 16, padding: '16px 24px' }}>
            <CircleScore pct={progress} attention={attention} />
          </div>
          <div className="m-stat-row" style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 12, flex: 1 }}>
            {[{ label: 'Complete', value: done, color: C.green }, { label: 'Pending', value: pending, color: C.amber }, { label: 'Overdue', value: overdue, color: C.red }].map(s => (
              <div key={s.label} style={{ background: C.card, border: '1px solid ' + C.border, borderRadius: 12, padding: '16px 20px' }}>
                <div style={{ fontSize: 11, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>{s.label}</div>
                <div style={{ fontSize: 28, fontWeight: 700, color: s.color }}>{s.value}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── M14 phase 6 — THE SURCHARGE CARD, on the surface every AU venue already visits for
             deadlines. Deterministic: no model call, no fetch, no failure mode. It reads the
             venue's own surcharge setting and says the one thing that is true for it — which for
             most venues is that their card costs FALL, not that a deadline is coming. It stops
             rendering by itself once the change is a month old. ── */}
      {(() => {
        const card = buildSurchargeBanCard(
          surchargeOn == null ? null : { action_required: surchargeOn, surcharge_today_pct: surchargeRate },
        )
        if (card.days_until < -30) return null
        const warn = card.severity === 'warning'
        return (
          <div style={{
            background: warn ? 'rgba(245,158,11,0.06)' : 'rgba(45,82,64,0.06)',
            border: '1px solid ' + (warn ? 'rgba(245,158,11,0.3)' : 'rgba(45,82,64,0.18)'),
            borderRadius: 16, padding: '18px 22px', marginBottom: 24,
          }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: warn ? '#B45309' : C.text, marginBottom: 6 }}>
              💳 {card.title}
            </div>
            <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: C.text, opacity: 0.8 }}>{card.body}</p>
            <a href={card.cta_href} style={{ display: 'inline-block', marginTop: 10, fontSize: 13, fontWeight: 600, color: '#2D5240' }}>
              {card.cta_label} →
            </a>
          </div>
        )
      })()}

      {/* ── AU Tax Calendar — always visible ── */}
      {basData?.tax_calendar && basData.tax_calendar.length > 0 && (
        <div style={{ background: C.card, border: '1px solid ' + C.border, borderRadius: 16, padding: '18px 22px', marginBottom: 24 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: C.text, marginBottom: 14 }}>🗓️ AU Tax calendar</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 10 }}>
            {basData.tax_calendar.map((e, i) => {
              const urgent = e.days_until <= 14
              const overdue = e.days_until < 0
              const col = overdue ? C.red : urgent ? C.amber : C.green
              return (
                <div key={i} style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid ' + (urgent ? col + '40' : C.border), borderRadius: 10, padding: '10px 14px' }}>
                  <div style={{ fontSize: 10, color: C.dim, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>{e.type === 'super' ? 'Super' : 'BAS/PAYG'}</div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: C.text, marginBottom: 3 }}>{e.label}</div>
                  <div style={{ fontSize: 11, color: C.muted }}>{new Date(e.date).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}</div>
                  <div style={{ fontSize: 12, fontWeight: 700, color: col, marginTop: 4 }}>
                    {overdue ? `${Math.abs(e.days_until)}d overdue` : e.days_until === 0 ? 'Due today' : `${e.days_until}d`}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {activeTab === 'checklist' ? (
        <>
          <div style={{ display: 'flex', gap: 6, marginBottom: 20 }}>
            {(['all', 'pending', 'overdue', 'done'] as const).map(f => (
              <button key={f} onClick={() => setFilter(f)}
                style={{ ...BTN, border: '1px solid ' + (filter === f ? 'rgba(127,184,151,0.4)' : C.border), background: filter === f ? 'rgba(127,184,151,0.12)' : 'transparent', color: filter === f ? '#7FB897' : C.muted, textTransform: 'capitalize' }}>
                {f} {f !== 'all' && `(${checks.filter(i => i.status === f).length})`}
              </button>
            ))}
          </div>
          {loading ? (
            <div style={{ color: C.muted, textAlign: 'center', padding: '40px 0' }}>Loading checklist...</div>
          ) : checks.length === 0 ? (
            <div style={{ background: C.card, border: '1px solid ' + C.border, borderRadius: 12, padding: 40, textAlign: 'center' }}>
              <p style={{ fontSize: 32, marginBottom: 12 }}>✅</p>
              <p style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>No compliance items</p>
              <p style={{ fontSize: 13, color: C.muted }}>Your checklist will appear here once configured.</p>
            </div>
          ) : Object.entries(byCategory).map(([cat, catItems]) => (
            <div key={cat} style={{ marginBottom: 20 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                <span style={{ fontSize: 16 }}>{CATEGORY_ICONS[cat] ?? '📋'}</span>
                <h2 style={{ fontSize: 13, fontWeight: 700, color: C.text, textTransform: 'capitalize' }}>{cat.replace(/_/g, ' ')}</h2>
                <span style={{ fontSize: 11, color: C.dim }}>({catItems.length})</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {catItems.map(item => {
                  const isExp = expanded === item.id
                  const days = daysUntil(item.due_date)
                  const exDays = daysUntil(item.expiry_date)
                  return (
                    <div key={item.id} style={{ background: C.card, border: '1px solid ' + (item.status === 'overdue' ? 'rgba(239,68,68,0.25)' : C.border), borderRadius: 12, overflow: 'hidden' }}>
                      <div className="m-card-row" onClick={() => setExpanded(isExp ? null : item.id)} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 16px', cursor: 'pointer' }}>
                        <div style={{ width: 8, height: 8, borderRadius: '50%', background: PRIORITY_DOT[item.priority] ?? C.muted, flexShrink: 0 }} />
                        <div className="m-card-words" style={{ flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <p style={{ fontSize: 13, fontWeight: 600, color: C.text, margin: 0 }}>{item.title}</p>
                            {days !== null && days <= 30 && item.status !== 'done' && (
                              <span style={{ ...PILL, background: days < 0 ? 'rgba(239,68,68,0.15)' : 'rgba(245,158,11,0.15)', color: days < 0 ? C.red : C.amber }}>
                                {days < 0 ? `${Math.abs(days)}d overdue` : days === 0 ? 'Due today' : `${days}d left`}
                              </span>
                            )}
                            {exDays !== null && exDays <= 90 && item.status !== 'done' && (
                              <span style={{ ...PILL, background: exDays < 0 ? 'rgba(239,68,68,0.15)' : 'rgba(245,158,11,0.15)', color: exDays < 0 ? C.red : C.amber }}>
                                {exDays < 0 ? `Expired ${Math.abs(exDays)}d ago` : `Expires in ${exDays}d`}
                              </span>
                            )}
                            {item.document_url && <span style={{ ...PILL, background: 'rgba(34,197,94,0.1)', color: C.green }}>📄 Doc</span>}
                            {!!(item.evidence_note || item.evidence_url) && <span style={{ ...PILL, background: 'rgba(34,197,94,0.1)', color: C.green }}>📎 Evidence</span>}
                          </div>
                          {item.due_date && <p style={{ fontSize: 11, color: C.dim, marginTop: 2, marginBottom: 0 }}>Due: {new Date(item.due_date).toLocaleDateString('en-AU')}</p>}
                        </div>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                          {(['done', 'pending', 'na'] as const).map(s => (
                            <button key={s} onClick={e => { e.stopPropagation(); updateStatus(item.id, s) }} disabled={saving === item.id}
                              style={{ ...PILL, border: '1px solid ' + (item.status === s ? STATUS_CONFIG[s].color + '60' : C.border), background: item.status === s ? STATUS_CONFIG[s].bg : 'transparent', color: item.status === s ? STATUS_CONFIG[s].color : C.dim, cursor: 'pointer', fontFamily: 'inherit' }}>
                              {STATUS_CONFIG[s].label}
                            </button>
                          ))}
                        </div>
                      </div>
                      {isExp && (
                        <div style={{ padding: '0 16px 16px', borderTop: '1px solid ' + C.border }}>
                          <p style={{ fontSize: 12, color: C.muted, lineHeight: 1.6, marginTop: 10, marginBottom: 12 }}>{item.description}</p>
                          <p style={{ fontSize: 11, color: C.dim, marginBottom: 6, fontWeight: 600 }}>Evidence notes</p>
                          <textarea value={editNote[item.id] ?? ''} rows={2}
                            onChange={e => setEditNote(p => ({ ...p, [item.id]: e.target.value }))}
                            placeholder="Certificate number, renewal date, officer name..."
                            style={{ width: '100%', padding: '8px 10px', background: 'rgba(255,255,255,0.04)', border: '1px solid ' + C.border, borderRadius: 8, color: C.text, fontSize: 12, fontFamily: 'inherit', resize: 'vertical', outline: 'none', boxSizing: 'border-box', marginBottom: 10 }} />
                          <p style={{ fontSize: 11, color: C.dim, marginBottom: 6, fontWeight: 600 }}>Evidence URL</p>
                          <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                            <input type="url" value={editUrl[item.id] ?? ''}
                              onChange={e => setEditUrl(p => ({ ...p, [item.id]: e.target.value }))}
                              placeholder="https://drive.google.com/..."
                              style={{ flex: 1, padding: '8px 10px', background: 'rgba(255,255,255,0.04)', border: '1px solid ' + C.border, borderRadius: 8, color: C.text, fontSize: 12, fontFamily: 'inherit', outline: 'none' }} />
                            {item.evidence_url && (
                              <a href={item.evidence_url} target="_blank" rel="noopener noreferrer"
                                style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid rgba(34,197,94,0.3)', background: 'rgba(34,197,94,0.08)', color: C.green, fontSize: 11, fontWeight: 600, textDecoration: 'none', display: 'flex', alignItems: 'center' }}>View ↗</a>
                            )}
                          </div>
                          <p style={{ fontSize: 11, color: C.dim, marginBottom: 6, fontWeight: 600 }}>Compliance document</p>
                          <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                            <CatchInput label="Compliance document" busy={uploading === item.id} ref={el => { fileRefs.current[item.id] = el }} style={{ display: 'none' }}
                              onChange={e => { const f = e.target.files?.[0]; if (f) uploadDoc(item.id, f) }} />
                            <button onClick={() => fileRefs.current[item.id]?.click()} disabled={uploading === item.id}
                              style={{ ...BTN, background: 'rgba(255,255,255,0.06)', color: C.muted, border: '1px solid ' + C.border, opacity: uploading === item.id ? 0.6 : 1 }}>
                              {uploading === item.id ? 'Uploading...' : '⬆ Upload document'}
                            </button>
                            {item.document_url && (
                              <a href={item.document_url} target="_blank" rel="noopener noreferrer"
                                style={{ ...BTN, border: '1px solid rgba(34,197,94,0.3)', background: 'rgba(34,197,94,0.08)', color: C.green, textDecoration: 'none', display: 'flex', alignItems: 'center' }}>📄 View document</a>
                            )}
                          </div>
                          {item.expiry_date && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12, padding: '10px 12px', background: 'rgba(255,255,255,0.03)', borderRadius: 8, border: '1px solid ' + C.border }}>
                              <span style={{ fontSize: 12, color: C.muted }}>Expires: <strong style={{ color: C.text }}>{new Date(item.expiry_date).toLocaleDateString('en-AU')}</strong></span>
                              <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
                                <span style={{ fontSize: 11, color: C.dim }}>Auto-reminder</span>
                                <div onClick={() => toggleReminder(item.id, !item.reminder_enabled)}
                                  style={{ width: 36, height: 20, borderRadius: 10, background: item.reminder_enabled ? '#7FB897' : 'rgba(255,255,255,0.1)', cursor: 'pointer', position: 'relative', transition: 'background 0.2s' }}>
                                  <div style={{ width: 14, height: 14, borderRadius: '50%', background: '#fff', position: 'absolute', top: 3, left: item.reminder_enabled ? 19 : 3, transition: 'left 0.2s' }} />
                                </div>
                              </div>
                            </div>
                          )}
                          <button onClick={() => saveEvidence(item.id)} disabled={saving === item.id}
                            style={{ ...BTN, background: '#7FB897', color: '#0E1611', opacity: saving === item.id ? 0.6 : 1 }}>
                            {saving === item.id ? 'Saving...' : 'Save evidence'}
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </>
      ) : activeTab === 'calendar' ? (
        <div style={{ background: C.card, border: '1px solid ' + C.border, borderRadius: 16, padding: 24 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
            <button onClick={() => setCalDate(new Date(calYear, calMonth - 1, 1))}
              style={{ ...BTN, background: 'rgba(255,255,255,0.06)', color: C.muted, border: '1px solid ' + C.border }}>←</button>
            <span style={{ fontWeight: 700, fontSize: 15, color: C.text }}>
              {calDate.toLocaleDateString('en-AU', { month: 'long', year: 'numeric' })}
            </span>
            <button onClick={() => setCalDate(new Date(calYear, calMonth + 1, 1))}
              style={{ ...BTN, background: 'rgba(255,255,255,0.06)', color: C.muted, border: '1px solid ' + C.border }}>→</button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,minmax(0,1fr))', gap: 4, marginBottom: 16 }}>
            {['Su','Mo','Tu','We','Th','Fr','Sa'].map(d => (
              <div key={d} style={{ textAlign: 'center', fontSize: 10, color: C.dim, padding: '4px 0', fontWeight: 600 }}>{d}</div>
            ))}
            {cells.map((day, i) => (
              <div key={i} onClick={() => { if (day !== null && byDay[day]) setCalSelected(day) }}
                style={{ minHeight: 40, borderRadius: 8, background: day !== null && byDay[day] ? 'rgba(127,184,151,0.1)' : 'transparent', border: '1px solid ' + (day !== null && calSelected === day ? 'rgba(127,184,151,0.5)' : 'transparent'), cursor: day !== null && byDay[day] ? 'pointer' : 'default', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 3, padding: 4 }}>
                {day !== null && <span style={{ fontSize: 11, color: C.muted }}>{day}</span>}
                {day !== null && byDay[day] && (
                  <div style={{ display: 'flex', gap: 2, flexWrap: 'wrap', justifyContent: 'center' }}>
                    {byDay[day].slice(0, 3).map((item, j) => (
                      <div key={j} style={{ width: 6, height: 6, borderRadius: '50%', background: dotCol(item) }} />
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
          {calSelected !== null && byDay[calSelected] && (
            <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid ' + C.border, borderRadius: 10, padding: 14 }}>
              <p style={{ fontSize: 11, color: C.dim, marginBottom: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                {new Date(calYear, calMonth, calSelected).toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' })}
              </p>
              {byDay[calSelected].map(item => (
                <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                  <div style={{ width: 8, height: 8, borderRadius: '50%', background: dotCol(item), flexShrink: 0 }} />
                  <span style={{ fontSize: 13, color: C.text, fontWeight: 500 }}>{item.title}</span>
                  <span style={{ fontSize: 11, color: C.dim, marginLeft: 'auto' }}>{CATEGORY_ICONS[item.category] ?? '📋'} {item.category.replace(/_/g, ' ')}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* ── BAS tab ── */
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {basLoading ? (
            <div style={{ color: C.muted, textAlign: 'center', padding: '40px 0' }}>Loading BAS data…</div>
          ) : !basData ? (
            <div style={{ background: C.card, border: '1px solid ' + C.border, borderRadius: 12, padding: 32, textAlign: 'center' }}>
              <p style={{ fontSize: 13, color: C.muted }}>BAS data not available. The BAS draft is generated automatically near quarter-end by Aria.</p>
            </div>
          ) : (
            <>
              {/* Quarter header */}
              <div style={{ background: C.card, border: '1px solid ' + C.border, borderRadius: 12, padding: '14px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: C.text }}>{basData.draft?.quarter ?? basData.quarter}</div>
                  <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>
                    {new Date(basData.period_start).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })} – {new Date(basData.period_end).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}
                    {' · '}Due {new Date(basData.due_date).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  {basData.days_until_due <= 14 && basData.days_until_due > 0 && (
                    <span style={{ fontSize: 11, fontWeight: 700, color: C.amber, background: 'rgba(245,158,11,0.1)', padding: '3px 10px', borderRadius: 6 }}>
                      Due in {basData.days_until_due}d
                    </span>
                  )}
                  {basData.draft?.status && (
                    <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 6, background: basData.draft.status === 'lodged' ? 'rgba(34,197,94,0.1)' : 'rgba(245,158,11,0.1)', color: basData.draft.status === 'lodged' ? C.green : C.amber }}>
                      {basData.draft.status === 'lodged' ? '✓ Lodged' : 'Draft'}
                    </span>
                  )}
                </div>
              </div>

              {/* BAS fields */}
              <div style={{ background: C.card, border: '1px solid ' + C.border, borderRadius: 12, padding: '18px 22px' }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: C.text, marginBottom: 14 }}>BAS fields</div>
                {([
                  { code: 'G1',  label: 'Total sales (G1)',          val: basData.draft?.g1_total_sales,       note: 'All sales including GST' },
                  { code: '1A',  label: 'GST on sales (1A)',         val: basData.draft?.field_1a_gst_on_sales, note: 'GST collected from customers' },
                  { code: '1B',  label: 'GST credits (1B)',          val: basData.draft?.field_1b_gst_credits ?? basData.gst_on_expenses, note: 'GST paid on business purchases' },
                  { code: 'NET', label: 'Net GST payable',           val: basData.draft?.net_gst,              note: '1A minus 1B', highlight: true },
                  { code: 'W1',  label: 'Total wages (W1)',          val: basData.draft?.w1_total_salary_wages, note: 'Gross wages + allowances' },
                  { code: 'W2',  label: 'PAYG withheld (W2)',        val: basData.draft?.w2_amounts_withheld,  note: 'Tax withheld from wages' },
                  { code: 'S',   label: 'Super guarantee',           val: basData.draft?.total_super,          note: 'Quarterly SGC obligation' },
                  { code: 'TOT', label: 'Total payable to ATO',      val: basData.draft?.total_payable,        note: '1A + W2 etc.', highlight: true },
                ] as Array<{ code: string; label: string; val: number | null | undefined; note: string; highlight?: boolean }>).map(f => (
                  <div key={f.code} style={{ display: 'flex', alignItems: 'center', padding: '9px 0', borderTop: '1px solid ' + C.border }}>
                    <span style={{ width: 36, fontSize: 10, fontWeight: 700, color: C.dim, fontFamily: 'monospace' }}>{f.code}</span>
                    <span style={{ flex: 1, fontSize: 13, color: f.highlight ? C.text : C.muted, fontWeight: f.highlight ? 600 : 400 }}>{f.label}</span>
                    <span style={{ fontSize: f.highlight ? 15 : 13, fontWeight: 700, color: f.highlight ? C.text : C.muted, fontFamily: 'monospace', minWidth: 90, textAlign: 'right' }}>
                      {f.val != null ? '$' + Number(f.val).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'}
                    </span>
                    <span style={{ fontSize: 10, color: C.dim, marginLeft: 12, minWidth: 150, textAlign: 'right' }}>{f.note}</span>
                  </div>
                ))}
              </div>

              {/* Copy for ATO button */}
              <button
                onClick={() => {
                  const d = basData.draft
                  const fmt = (v: number | null | undefined) => v != null ? '$' + Number(v).toLocaleString('en-AU', { minimumFractionDigits: 2 }) : '—'
                  const text = [
                    'BAS ' + (d?.quarter ?? basData.quarter),
                    'Period: ' + new Date(basData.period_start).toLocaleDateString('en-AU') + ' – ' + new Date(basData.period_end).toLocaleDateString('en-AU'),
                    'Due: ' + new Date(basData.due_date).toLocaleDateString('en-AU'),
                    '',
                    'G1  Total sales:              ' + fmt(d?.g1_total_sales),
                    '1A  GST on sales:             ' + fmt(d?.field_1a_gst_on_sales),
                    '1B  GST credits:              ' + fmt(d?.field_1b_gst_credits ?? basData.gst_on_expenses),
                    '    Net GST payable:          ' + fmt(d?.net_gst),
                    '',
                    'W1  Total wages:              ' + fmt(d?.w1_total_salary_wages),
                    'W2  PAYG withheld:            ' + fmt(d?.w2_amounts_withheld),
                    'S   Super guarantee:          ' + fmt(d?.total_super),
                    '',
                    'TOTAL PAYABLE TO ATO:         ' + fmt(d?.total_payable),
                    '',
                    'Generated by Aria OS — verify with your accountant before lodging.',
                  ].join('\n')
                  navigator.clipboard.writeText(text).then(() => { setBasCopied(true); setTimeout(() => setBasCopied(false), 2000) }).catch(() => null)
                }}
                style={{ ...BTN, background: '#7FB897', color: '#0E1611', alignSelf: 'flex-start', fontSize: 13, padding: '8px 20px' }}
              >
                {basCopied ? '✓ Copied!' : '📋 Copy for ATO portal'}
              </button>

              {basData.draft?.notes && (
                <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid ' + C.border, borderRadius: 10, padding: '12px 16px', fontSize: 12, color: C.muted }}>
                  <strong style={{ color: C.text }}>Notes: </strong>{basData.draft.notes}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
