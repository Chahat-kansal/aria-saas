'use client'
import { useState, useEffect } from 'react'
import { useParams } from 'next/navigation'
import { ShopLogo } from '@/components/brand/ShopLogo'
import TurnstileWidget from '@/components/security/TurnstileWidget'

// Locked Pipel design (prompt 83) — light, ink-on-cream, hard 1.5px borders, Cormorant + Outfit.
const INK = '#0a0a0a', CREAM = '#fafafa', SURFACE = '#ffffff', INK_SOFT = '#5f5f5f', ACCENT = '#d9f54e'
const BORDER = `1.5px solid ${INK}`
const FONT = "var(--font-body, 'Outfit'), system-ui, sans-serif"

interface Config { program_enabled?: boolean | null; program_type?: string; points_per_dollar?: number; stamps_to_reward?: number; stamp_reward_text?: string; public_enrol_enabled?: boolean; tier_silver_points?: number; tier_gold_points?: number; tier_platinum_points?: number }

export default function LoyaltyEnrolPage() {
  const params = useParams()
  const bid = params?.business_id as string
  const [biz, setBiz] = useState<{ name: string; program_name?: string; logo_url?: string | null; slug?: string | null } | null>(null)
  const [config, setConfig] = useState<Config | null>(null)
  const [form, setForm] = useState({ name: '', email: '', phone: '', birthday: '' })
  const [offersOk, setOffersOk] = useState(false)
  const [turnstileToken, setTurnstileToken] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  const [mode, setMode] = useState<'join' | 'check'>('join')
  const [checkPhone, setCheckPhone] = useState('')
  const [checking, setChecking] = useState(false)
  const [balance, setBalance] = useState<{ name: string; points: number; visits: number } | null>(null)
  const [checkMsg, setCheckMsg] = useState('')
  const [needsCode, setNeedsCode] = useState(false)

  useEffect(() => {
    if (!bid) return
    setLoading(true); setFailed(false)
    fetch(`/api/public/loyalty/${bid}`).then(r => { if (r.status >= 500) throw new Error('server'); return r.json() })
      .then(d => { setBiz(d.business); setConfig(d.config); setLoading(false) })
      .catch(() => { setFailed(true); setLoading(false) })
  }, [bid, tries])

  const submit = async () => {
    if (!form.name || !form.phone) { setError('Name and phone are required'); return }
    setSubmitting(true); setError('')
    const r = await fetch(`/api/public/loyalty/${bid}/enrol`, { // a dropped connection left the button on "…" for good
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...form, offers_ok: offersOk, business_id: bid, turnstile_token: turnstileToken }),
    }).catch(() => null)
    const d = await r?.json().catch(() => null) ?? { error: 'We could not reach the server. Please try again.' }
    if (d.error) setError(d.error); else setDone(true)
    setSubmitting(false)
  }

  const check = async () => {
    if (!checkPhone.trim()) return
    setChecking(true); setCheckMsg(''); setBalance(null)
    try {
      const r = await fetch(`/api/public/loyalty/${bid}/balance?phone=${encodeURIComponent(checkPhone.trim())}`)
      // EXTERNAL-1 — points are private, so the number must be confirmed first. A signed-out member used to be
      // told "we couldn't find a member with that number".
      if (r.status === 401) { setNeedsCode(true); setChecking(false); return }
      const d = await r.json()
      if (d.found) setBalance({ name: d.name, points: d.points, visits: d.visits })
      else setCheckMsg("We couldn't find a member with that number. Join below!")
    } catch { setCheckMsg('Something went wrong — try again.') }
    setChecking(false)
  }

  const wrap = (children: React.ReactNode) => (
    <div style={{ minHeight: '100vh', background: CREAM, fontFamily: FONT, color: INK, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div style={{ width: '100%', maxWidth: 460 }}>{children}</div>
    </div>
  )

  if (loading) return wrap(<p style={{ textAlign: 'center', color: INK_SOFT }}>Loading…</p>)
  if (failed) return wrap(
    <div style={{ textAlign: 'center' }}>
      <p style={{ fontSize: 16, margin: '0 0 16px' }}>This page could not be loaded just now.</p>
      <button onClick={() => setTries(n => n + 1)} style={{ height: 48, padding: '0 28px', borderRadius: 12, border: BORDER, background: ACCENT, color: INK, fontWeight: 700, fontSize: 15, cursor: 'pointer', fontFamily: FONT }}>Try again</button>
    </div>
  )
  if (!biz) return wrap(<p style={{ textAlign: 'center', color: INK_SOFT, fontSize: 16, lineHeight: 1.5 }}>We could not find this shop. The link may be old. Please ask the staff for a new one.</p>)

  if (done) return wrap(
    <div style={{ background: SURFACE, border: BORDER, borderRadius: 22, padding: 28, textAlign: 'center', boxShadow: '4px 4px 0 #0a0a0a' }}>
      <div style={{ fontSize: 56, marginBottom: 12 }}>🎉</div>
      <h1 style={{ fontSize: 26, fontWeight: 800, margin: '0 0 8px', fontFamily: "var(--font-display, 'Cormorant'), Georgia, serif", fontStyle: 'italic' }}>You&apos;re in!</h1>
      <p style={{ color: INK_SOFT, fontSize: 15, lineHeight: 1.5 }}>Welcome to {biz.name}&apos;s loyalty programme. Give your mobile number at the counter to earn, or open your card and show it.</p>
      {biz.slug && <a href={'/' + biz.slug + '/onboarding?next=' + encodeURIComponent('/' + biz.slug + '/wallet')} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 50, marginTop: 18, borderRadius: 12, border: BORDER, background: ACCENT, color: INK, fontWeight: 700, fontSize: 15, textDecoration: 'none' }}>Open my card</a>}
    </div>
  )

  // Program exists but the owner hasn't switched it on yet — friendly holding state.
  if (!config || !config.public_enrol_enabled || config.program_enabled === false) return wrap(
    <div style={{ background: SURFACE, border: BORDER, borderRadius: 22, padding: 28, textAlign: 'center', boxShadow: '4px 4px 0 #0a0a0a' }}>
      <div style={{ width: 56, height: 56, borderRadius: 16, border: BORDER, background: ACCENT, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 14px', fontSize: 26 }}>★</div>
      <h1 style={{ fontSize: 24, fontWeight: 800, margin: '0 0 8px', fontFamily: "var(--font-display, 'Cormorant'), Georgia, serif", fontStyle: 'italic' }}>Loyalty rewards coming soon</h1>
      <p style={{ color: INK_SOFT, fontSize: 15, lineHeight: 1.5 }}>{biz.name} is setting up their rewards programme. Check back soon — or ask the team in store.</p>
    </div>
  )

  const isStamps = config.program_type === 'stamps'
  const enrolOpen = true // enrolment-off is handled by the coming-soon guard above
  const tiers = [
    { label: 'Silver', pts: config.tier_silver_points },
    { label: 'Gold', pts: config.tier_gold_points },
    { label: 'Platinum', pts: config.tier_platinum_points },
  ].filter(t => typeof t.pts === 'number' && (t.pts as number) > 0)

  const inp: React.CSSProperties = { width: '100%', padding: '12px 14px', borderRadius: 12, border: BORDER, background: SURFACE, color: INK, fontSize: 16, minHeight: 48, outline: 'none', boxSizing: 'border-box', fontFamily: FONT }

  return wrap(
    <div>
      {/* Hero */}
      <div style={{ background: SURFACE, border: BORDER, borderRadius: 22, padding: 24, textAlign: 'center', boxShadow: '4px 4px 0 #0a0a0a', marginBottom: 16 }}>
        <ShopLogo src={biz.logo_url} size={64} style={{ margin: '0 auto 12px' }} fallback={<div style={{ width: 56, height: 56, borderRadius: 16, border: BORDER, background: ACCENT, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 12px', fontSize: 26 }}>★</div>} />
        <h1 style={{ fontSize: 26, fontWeight: 800, margin: '0 0 6px', fontFamily: "var(--font-display, 'Cormorant'), Georgia, serif", fontStyle: 'italic' }}>{biz.program_name ?? biz.name + ' Rewards'}</h1>
        <p style={{ color: INK_SOFT, fontSize: 14, margin: 0 }}>
          {isStamps ? `Collect stamps — ${config.stamp_reward_text ?? 'a free reward'} after ${config.stamps_to_reward ?? 10} visits` : `Earn ${config.points_per_dollar ?? 1} ${Number(config.points_per_dollar ?? 1) === 1 ? 'point' : 'points'} per $1 spent`}
        </p>
        {tiers.length > 0 && (
          <div style={{ display: 'flex', gap: 8, marginTop: 16, justifyContent: 'center' }}>
            {tiers.map(t => (
              <div key={t.label} style={{ flex: 1, border: BORDER, borderRadius: 12, padding: '8px 4px', background: CREAM }}>
                <div style={{ fontSize: 12, fontWeight: 700 }}>{t.label}</div>
                <div style={{ fontSize: 12, color: INK_SOFT }}>{t.pts}+ pts</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Mode toggle */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
        {enrolOpen && <button onClick={() => setMode('join')} style={{ flex: 1, height: 46, borderRadius: 12, border: BORDER, background: mode === 'join' ? ACCENT : SURFACE, color: INK, fontWeight: mode === 'join' ? 700 : 500, fontSize: 14, cursor: 'pointer', fontFamily: FONT }}>Join</button>}
        <button onClick={() => setMode('check')} style={{ flex: 1, height: 46, borderRadius: 12, border: BORDER, background: mode === 'check' ? ACCENT : SURFACE, color: INK, fontWeight: mode === 'check' ? 700 : 500, fontSize: 14, cursor: 'pointer', fontFamily: FONT }}>Check my points</button>
      </div>

      <div style={{ background: SURFACE, border: BORDER, borderRadius: 18, padding: 20 }}>
        {mode === 'check' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <input type="tel" value={checkPhone} onChange={e => setCheckPhone(e.target.value)} placeholder="Your mobile number" style={inp} />
            <button onClick={check} disabled={checking || !checkPhone.trim()} style={{ height: 46, borderRadius: 12, border: BORDER, background: ACCENT, color: INK, fontWeight: 700, fontSize: 15, cursor: 'pointer', fontFamily: FONT, opacity: checking ? 0.6 : 1 }}>{checking ? 'Checking…' : 'Check points'}</button>
            {balance && (
              <div style={{ textAlign: 'center', border: BORDER, borderRadius: 14, padding: 16, background: CREAM }}>
                <div style={{ fontSize: 13, color: INK_SOFT }}>Hi {balance.name}, you have</div>
                <div style={{ fontSize: 34, fontWeight: 800 }}>{balance.points} pts</div>
                <div style={{ fontSize: 12, color: INK_SOFT }}>{balance.visits} visits</div>
              </div>
            )}
            {needsCode && biz.slug && (
              <a href={'/' + biz.slug + '/onboarding?next=' + encodeURIComponent('/' + biz.slug + '/wallet')} style={{ display: 'block', textAlign: 'center', border: BORDER, borderRadius: 12, padding: '13px 12px', background: SURFACE, color: INK, fontSize: 14, fontWeight: 700, textDecoration: 'none' }}>Confirm your number with a code to see your points</a>
            )}
            {checkMsg && <p style={{ fontSize: 13, color: INK_SOFT, textAlign: 'center' }}>{checkMsg}</p>}
          </div>
        ) : !enrolOpen ? (
          <p style={{ fontSize: 14, color: INK_SOFT, textAlign: 'center', lineHeight: 1.5 }}>Sign-ups happen in store — just ask our team to add you next time you visit.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {[
              { label: 'Full name *', key: 'name', type: 'text', placeholder: 'Jane Smith' },
              { label: 'Mobile number *', key: 'phone', type: 'tel', placeholder: '0400 000 000' },
              { label: 'Email (optional)', key: 'email', type: 'email', placeholder: 'jane@email.com' },
              { label: 'Birthday (optional)', key: 'birthday', type: 'date', placeholder: '' },
            ].map(({ label, key, type, placeholder }) => (
              <div key={key}>
                <label htmlFor={'join-' + key} style={{ fontSize: 13, color: INK_SOFT, display: 'block', marginBottom: 5 }}>{label}</label>
                <input id={'join-' + key} autoComplete={key === 'phone' ? 'tel' : key === 'birthday' ? 'bday' : key} type={type} value={(form as Record<string, string>)[key]} onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))} placeholder={placeholder} style={inp} />
              </div>
            ))}
            <label style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 44, fontSize: 14.5, lineHeight: 1.45, color: INK, cursor: 'pointer' }}>
              <input type="checkbox" checked={offersOk} onChange={e => setOffersOk(e.target.checked)} style={{ width: 22, height: 22, flexShrink: 0, accentColor: INK }} />
              <span>Send me offers from {biz.name} by text and email. I can stop any time.</span>
            </label>
            {error && <p style={{ color: '#b42318', fontSize: 13 }}>{error}</p>}
            <TurnstileWidget onToken={setTurnstileToken} theme="light" />
            <button onClick={submit} disabled={submitting} style={{ height: 48, borderRadius: 12, border: BORDER, background: ACCENT, color: INK, fontWeight: 700, fontSize: 15, cursor: 'pointer', fontFamily: FONT, opacity: submitting ? 0.6 : 1 }}>{submitting ? 'Joining…' : 'Join loyalty programme →'}</button>
            <p style={{ fontSize: 12, color: INK_SOFT, textAlign: 'center', lineHeight: 1.4 }}>You can join and earn rewards without getting offers.</p>
          </div>
        )}
      </div>

      <div style={{ textAlign: 'center', marginTop: 18, fontSize: 12, color: INK_SOFT }}>Powered by Aria</div>
    </div>
  )
}
