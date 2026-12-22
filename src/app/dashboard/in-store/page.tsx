'use client'
import { saveFetch } from '@/lib/api/save-fetch'
import { useState, useEffect, useCallback, useRef } from 'react'
import QRCode from 'qrcode'
import { kioskEntryUrl } from '@/lib/kiosk/kiosk-url'
import { AriaSays } from '@/components/dashboard/AriaSays'
import { markdownToPlainLines } from '@/lib/aria/markdown-lite'
import { useVerticalCopy } from '@/lib/industry/use-industry'

interface KioskConfig {
  kiosk_name: string | null
  greeting: string | null
  personality: 'friendly' | 'witty' | 'professional' | null
  voice_enabled: boolean | null
  loyalty_enabled: boolean | null
  recipe_suggestions: boolean | null
  enabled: boolean | null
  scan_and_go_enabled: boolean | null
}

interface Insights {
  metrics: {
    conversations: number
    questions_answered: number
    items_recommended: number
    recipes_suggested: number
    emails_captured: number
    missed_demand_value_aud: number
  }
  top_asked: Array<{ name: string; count: number }>
  missed_demand: Array<{ name: string; count: number; estimated_value_aud: number }>
  aria_insight: string | null
}

const C = {
  bg: '#0d0d14', card: '#13131a', border: 'rgba(255,255,255,0.07)',
  text: '#e8ede7', muted: 'rgba(255,255,255,0.5)', dim: 'rgba(255,255,255,0.5)',
  green: '#7FB897', sage: '#2D5240', amber: '#F59E0B', red: '#EF4444', violet: '#7FB897',
}

const inp: React.CSSProperties = {
  background: 'rgba(255,255,255,0.04)', border: '1px solid ' + C.border,
  borderRadius: 8, padding: '9px 12px', color: C.text, fontSize: 13,
  width: '100%', outline: 'none', fontFamily: 'inherit', boxSizing: 'border-box',
}

export default function InStoreDashboardPage() {
  // FIX-ROUND-4B — business-type wording (lib/industry/vertical-copy.ts); missing industry = retail.
  const vc = useVerticalCopy()
  const [config, setConfig] = useState<KioskConfig | null>(null)
  const [bid, setBid] = useState<string>('')
  const [insights, setInsights] = useState<Insights | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saveMsg, setSaveMsg] = useState('')
  const [qrDataUrl, setQrDataUrl] = useState('')
  // FIX-ROUND-5 P3 — the QR must carry a live ?t= token (issued by /api/dashboard/kiosk-share →
  // ensureActiveToken), or a customer scanning the poster lands on "Scan the QR in-store".
  const [kioskToken, setKioskToken] = useState<string | null>(null)
  const [tokenError, setTokenError] = useState('')
  const [daysLeft, setDaysLeft] = useState<number | null>(null)
  const printRef = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [cfgRes, insRes, shareRes] = await Promise.all([
        fetch('/api/instore/config').then(r => r.json()),
        fetch('/api/instore/insights').then(r => r.json()),
        fetch('/api/dashboard/kiosk-share').then(async r => ({ ok: r.ok, body: await r.json().catch(() => ({})) })).catch(() => ({ ok: false, body: {} as Record<string, unknown> })),
      ])
      if (cfgRes.config) setConfig(cfgRes.config)
      if (cfgRes.business_id) setBid(cfgRes.business_id)
      if (insRes.metrics) setInsights(insRes)
      const share = shareRes.body as { business_id?: string; token?: string | null; days_left?: number | null; error?: string }
      // The token is only good for the business it was issued to — never pair it with another id.
      if (shareRes.ok && share.token && (!cfgRes.business_id || share.business_id === cfgRes.business_id)) {
        setKioskToken(share.token); setDaysLeft(share.days_left ?? null); setTokenError('')
      } else {
        setKioskToken(null)
        setTokenError(share.error ?? 'Couldn\'t create today\'s kiosk code — reload to try again. Don\'t print a poster until the QR shows.')
      }
    } catch (e) {
      console.error(e)
    }
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  // Generate QR when business_id AND a live token are known (FIX-ROUND-5 P3: never the bare URL)
  useEffect(() => {
    const url = kioskEntryUrl(bid, kioskToken)
    if (!url) { setQrDataUrl(''); return }
    QRCode.toDataURL(url, { width: 360, margin: 2, color: { dark: '#0E1812', light: '#FFFFFF' } })
      .then(setQrDataUrl)
      .catch(() => { /* non-fatal */ })
  }, [bid, kioskToken])

  async function save() {
    if (!config) return
    setSaving(true)
    setSaveMsg('')
    try {
      if (!(await saveFetch('/api/instore/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config),
      })).ok) return
      setSaveMsg('Saved')
      setTimeout(() => setSaveMsg(''), 2000)
    } catch (e: unknown) {
      setSaveMsg('Error: ' + (e as Error).message)
    }
    setSaving(false)
  }

  function downloadQR() {
    if (!qrDataUrl) return
    const a = document.createElement('a')
    a.href = qrDataUrl
    a.download = 'aria-kiosk-qr.png'
    a.click()
  }

  function printPoster() {
    const w = window.open('', '_blank')
    if (!w || !qrDataUrl || !bid) return
    const kioskName = config?.kiosk_name ?? 'Ask us anything'
    w.document.write(`<!DOCTYPE html><html><head><title>Aria Kiosk Poster</title>
      <style>
        @page { size: A5; margin: 0; }
        body { margin: 0; padding: 40px; font-family: 'Inter', -apple-system, sans-serif; background: #fff; color: #0E1812; height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
        h1 { font-family: 'Fraunces', Georgia, serif; font-style: italic; font-size: 36px; margin: 0 0 8px; }
        p { font-size: 16px; color: #2D5240; margin: 0 0 20px; }
        img { width: 280px; height: 280px; margin: 16px 0; }
        .footer { font-size: 11px; color: #888; margin-top: 16px; }
      </style></head><body>
      <h1>${kioskName}</h1>
      <p>${vc.kioskPosterLine}</p>
      <img src="${qrDataUrl}" alt="Kiosk QR" />
      <p style="font-size: 12px; color: #555">ariaos.site/in-store/${bid.slice(0, 8)}…</p>
      <p class="footer">Powered by Aria</p>
      </body></html>`)
    w.document.close()
    setTimeout(() => w.print(), 400)
  }

  if (loading) return <div style={{ padding: 32, color: C.muted }}>Loading…</div>

  const kioskUrl = kioskEntryUrl(bid, kioskToken) ?? ''

  return (
    <div style={{ padding: '24px 28px', maxWidth: 1100, color: C.text, fontFamily: 'Inter, sans-serif' }}>
      <AriaSays businessId={bid || null} page="in-store" />

      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0, fontFamily: 'var(--font-fraunces, Fraunces), serif', fontStyle: 'italic' }}>Aria In-Store Kiosk</h1>
        <p style={{ fontSize: 13, color: C.muted, margin: '4px 0 0' }}>A conversational AI customers talk to in the shop — tablet or their phone via QR.</p>
      </div>

      {/* ── Metrics row ───────────────────────────────────────────── */}
      {insights && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12, marginBottom: 28 }}>
          {[
            { label: 'Conversations', value: insights.metrics.conversations, color: C.green },
            { label: 'Questions answered', value: insights.metrics.questions_answered, color: C.text },
            { label: 'Items recommended', value: insights.metrics.items_recommended, color: C.text },
            { label: vc.kioskIdeasMetric, value: insights.metrics.recipes_suggested, color: C.green },
            { label: 'Emails captured', value: insights.metrics.emails_captured, color: C.green },
            // FIX-HONESTY-1 — with no kiosk conversations there is nothing to have missed: —, not A$0.
            { label: 'Missed demand', value: insights.metrics.conversations > 0 ? 'A$' + insights.metrics.missed_demand_value_aud.toFixed(0) : '—', color: insights.metrics.missed_demand_value_aud > 0 ? C.red : C.dim },
          ].map(m => (
            <div key={m.label} style={{ background: C.card, border: '1px solid ' + C.border, borderRadius: 10, padding: 14 }}>
              <p style={{ fontSize: 11, color: C.muted, margin: 0, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{m.label}</p>
              <p style={{ fontSize: 22, fontWeight: 700, color: m.color, margin: '6px 0 0', fontFamily: 'var(--font-fraunces, Fraunces), serif', fontStyle: 'italic' }}>{m.value}</p>
            </div>
          ))}
        </div>
      )}

      {/* ── Two-column: config + QR ──────────────────────────────── */}
      <div className="m-stack" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 20, marginBottom: 28 }}>
        {/* Config */}
        <section style={{ background: C.card, border: '1px solid ' + C.border, borderRadius: 12, padding: 20 }}>
          <h2 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 16px' }}>Kiosk settings</h2>

          <label style={{ display: 'block', marginBottom: 14 }}>
            <span style={{ fontSize: 12, color: C.muted, display: 'block', marginBottom: 6 }}>Kiosk name</span>
            <input value={config?.kiosk_name ?? ''} onChange={e => setConfig(c => c ? { ...c, kiosk_name: e.target.value } : c)} style={inp} placeholder="Aria" />
          </label>

          <label style={{ display: 'block', marginBottom: 14 }}>
            <span style={{ fontSize: 12, color: C.muted, display: 'block', marginBottom: 6 }}>Greeting</span>
            <textarea value={config?.greeting ?? ''} onChange={e => setConfig(c => c ? { ...c, greeting: e.target.value } : c)} rows={2}
              style={{ ...inp, fontFamily: 'inherit', resize: 'vertical' }} placeholder="Hi! Ask me anything." />
          </label>

          <label style={{ display: 'block', marginBottom: 14 }}>
            <span style={{ fontSize: 12, color: C.muted, display: 'block', marginBottom: 6 }}>Personality</span>
            <select value={config?.personality ?? 'friendly'} onChange={e => setConfig(c => c ? { ...c, personality: e.target.value as KioskConfig['personality'] } : c)} style={inp}>
              <option value="friendly">Friendly — warm, upbeat (default)</option>
              <option value="witty">Witty — more jokes, light</option>
              <option value="professional">Professional — minimal humour</option>
            </select>
          </label>

          {[
            { key: 'voice_enabled' as const, label: 'Voice input + speech output' },
            { key: 'loyalty_enabled' as const, label: 'Loyalty signup' },
            { key: 'recipe_suggestions' as const, label: vc.kioskIdeasToggle },
            { key: 'enabled' as const, label: 'Kiosk enabled' },
          ].map(t => (
            <label key={t.key} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, cursor: 'pointer' }}>
              <input type="checkbox" checked={config?.[t.key] !== false}
                onChange={e => setConfig(c => c ? { ...c, [t.key]: e.target.checked } : c)} />
              <span style={{ fontSize: 13, color: C.text }}>{t.label}</span>
            </label>
          ))}

          {/* Scan-and-Go — opt-in (default off; needs product barcodes) */}
          <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginTop: 6, cursor: 'pointer', padding: '10px 12px', borderRadius: 10, border: '1px solid ' + C.border, background: 'rgba(127,184,151,0.04)' }}>
            <input type="checkbox" checked={config?.scan_and_go_enabled === true} style={{ marginTop: 2 }}
              onChange={e => setConfig(c => c ? { ...c, scan_and_go_enabled: e.target.checked } : c)} />
            <span>
              <span style={{ display: 'block', fontSize: 13, fontWeight: 700, color: C.text }}>Enable Scan-and-Go self-checkout</span>
              <span style={{ display: 'block', fontSize: 12, color: C.dim, marginTop: 2, lineHeight: 1.5 }}>Customers scan items with their phone and show one code at the till. Needs product barcodes set up first. When on, your in-shop QR shows a chooser (Ask Aria · Skip the queue).</span>
            </span>
          </label>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 16 }}>
            <button onClick={save} disabled={saving} style={{ padding: '10px 18px', background: C.sage, color: C.green, border: 'none', borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: 'pointer', opacity: saving ? 0.6 : 1 }}>
              {saving ? 'Saving…' : 'Save'}
            </button>
            {saveMsg && <span style={{ fontSize: 12, color: C.green }}>{saveMsg}</span>}
          </div>
        </section>

        {/* QR */}
        <section style={{ background: C.card, border: '1px solid ' + C.border, borderRadius: 12, padding: 20 }}>
          <h2 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 16px' }}>QR code + kiosk URL</h2>
          <div ref={printRef} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '12px 0' }}>
            {qrDataUrl ? (
              <img src={qrDataUrl} alt="Kiosk QR" style={{ width: 200, height: 200, borderRadius: 8, background: '#fff', padding: 8 }} />
            ) : (
              <div style={{ width: 200, height: 200, background: 'rgba(255,255,255,0.04)', borderRadius: 8 }} />
            )}
            <p style={{ fontSize: 11, color: C.muted, margin: '12px 0 4px' }}>Kiosk URL</p>
            <code style={{ fontSize: 12, color: C.green, background: 'rgba(127,184,151,0.08)', padding: '4px 10px', borderRadius: 6, wordBreak: 'break-all', textAlign: 'center', maxWidth: '100%' }}>{kioskUrl || '—'}</code>
            {tokenError && <p style={{ fontSize: 12, color: '#ef4444', margin: '10px 0 0', textAlign: 'center', lineHeight: 1.5 }}>{tokenError}</p>}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
            <button onClick={downloadQR} disabled={!qrDataUrl} style={{ flex: 1, padding: '8px', borderRadius: 8, background: 'transparent', border: '1px solid ' + C.border, color: C.text, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>Download QR</button>
            <button onClick={printPoster} disabled={!qrDataUrl} style={{ flex: 1, padding: '8px', borderRadius: 8, background: 'transparent', border: '1px solid ' + C.border, color: C.text, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>Print poster (A5)</button>
            {kioskUrl
              ? <a href={kioskUrl} target="_blank" rel="noopener noreferrer" style={{ flex: 1, padding: '8px', borderRadius: 8, background: C.sage, color: C.green, fontSize: 12, fontWeight: 700, textAlign: 'center', textDecoration: 'none' }}>Open kiosk →</a>
              : <span style={{ flex: 1, padding: '8px', borderRadius: 8, background: 'rgba(255,255,255,0.04)', color: C.dim, fontSize: 12, fontWeight: 700, textAlign: 'center' }}>Open kiosk →</span>}
          </div>
          {daysLeft != null && daysLeft <= 2 && (
            <p style={{ fontSize: 12, color: '#F59E0B', margin: '12px 0 0', lineHeight: 1.5 }}>⚠ Your current poster expires in {daysLeft} day{daysLeft === 1 ? '' : 's'} — reprint it so customers can keep scanning.</p>
          )}
          {/* FIX-ROUND-5 P3 — the printed QR carries a 5-day code (lib/kiosk/tokens.ts), same as the Share page says.
              A counter tablet needs the tablet link (?key=), which lives on the Share page — this URL expires. */}
          <p style={{ fontSize: 11, color: C.dim, margin: '12px 0 0', lineHeight: 1.5 }}>A new code is made every day and each printed copy works for 5 days — reprint it at least every 5 days, or it will stop working. For a counter tablet, use the tablet link on <a href="/dashboard/share" style={{ color: C.green }}>Share</a>.</p>
        </section>
      </div>

      {/* ── Demand insights ──────────────────────────────────────── */}
      {insights && (
        <section style={{ background: C.card, border: '1px solid ' + C.border, borderRadius: 12, padding: 20, marginBottom: 24 }}>
          <h2 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 4px' }}>What customers asked for</h2>
          <p style={{ fontSize: 12, color: C.muted, margin: '0 0 18px' }}>Last 7 days from in-store conversations</p>

          {insights.aria_insight && (
            <div style={{ padding: '12px 14px', background: 'rgba(127,184,151,0.08)', border: '1px solid ' + C.border, borderRadius: 10, marginBottom: 18, fontSize: 13, color: C.text, lineHeight: 1.5 }}>
              <span style={{ color: C.green, fontWeight: 700, marginRight: 6 }}>✦ Aria</span>{markdownToPlainLines(String(insights.aria_insight ?? ''))}
            </div>
          )}

          <div className="m-stack" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 20 }}>
            <div>
              <p style={{ fontSize: 11, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.05em', margin: '0 0 10px' }}>Most asked</p>
              {insights.top_asked.length === 0 ? (
                <p style={{ fontSize: 12, color: C.dim }}>No questions yet this week.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {insights.top_asked.slice(0, 8).map(t => {
                    const max = Math.max(...insights.top_asked.map(x => x.count))
                    return (
                      <div key={t.name} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span style={{ fontSize: 12, color: C.text, minWidth: 140 }}>{t.name}</span>
                        <div style={{ flex: 1, height: 6, background: 'rgba(255,255,255,0.06)', borderRadius: 3, overflow: 'hidden' }}>
                          <div style={{ width: ((t.count / max) * 100) + '%', height: '100%', background: C.green }} />
                        </div>
                        <span style={{ fontSize: 12, color: C.muted, minWidth: 28, textAlign: 'right' }}>{t.count}</span>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            <div>
              <p style={{ fontSize: 11, color: C.red, textTransform: 'uppercase', letterSpacing: '0.05em', margin: '0 0 10px' }}>Missed demand — you don't stock these</p>
              {insights.missed_demand.length === 0 ? (
                <p style={{ fontSize: 12, color: C.dim }}>No missed demand detected.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {insights.missed_demand.slice(0, 6).map(m => (
                    <div key={m.name} style={{ padding: '10px 12px', background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.18)', borderRadius: 8 }}>
                      <p style={{ fontSize: 13, fontWeight: 600, margin: 0, color: C.text }}>{m.name}</p>
                      <p style={{ fontSize: 11, color: C.muted, margin: '2px 0 0' }}>{m.count} customer{m.count === 1 ? '' : 's'} asked · ~A${m.estimated_value_aud}/wk demand</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  )
}
