'use client'
import PriceOrder from '@/components/pos/PriceOrder'
import { saveFetch } from '@/lib/api/save-fetch'
import { useEffect, useState } from 'react'
import { markdownToPlainLines } from '@/lib/aria/markdown-lite'
import { useVerticalCopy } from '@/lib/industry/use-industry'

interface Tier { id: string; tier_name: string; tier_order: number; min_spend: number; points_multiplier: number; perks: string | null; color: string }
interface Referral { id: string; referral_code: string | null; referral_date: string; referrer_points_awarded: number | null; referred_points_awarded: number | null }
interface LeaderEntry { customer_id: string; name: string; referrals: number; points_earned: number }
interface Rule { id: string; rule_type: string; points_value: number; is_active: boolean; threshold_value?: number | null; config?: Record<string, unknown> | null }
const BEHAVIOUR_RULE_TYPES = ['spend_threshold', 'visit_count', 'category_purchase']
interface FraudFlag { id?: string; customer_id: string; customer_name: string; flag_type: string; details: Record<string, unknown>; resolved?: boolean; created_at?: string }
const FLAG_LABELS: Record<string, string> = { velocity_earn: 'Rapid earns', point_spike: 'Large single earn', frequent_redeem: 'Frequent redemptions', balance_spike: 'Points spike', referral_ring: 'Referral ring', shared_identity: 'Shared contact details' }
interface ForecastSummary { loyalty_members: number; non_loyalty: number; avg_loyalty_spend: number; avg_non_loyalty_spend: number; spend_multiplier: number; at_risk: Record<string, { count: number; annual_revenue_at_risk: number }> }
interface Offer { id: string; title: string; description: string | null; image_url: string | null; offer_type: string; point_cost: number | null; active: boolean; starts_at: string | null; ends_at: string | null }

const OFFER_TYPES = [
  { key: 'info', label: 'Announcement' },
  { key: 'points_reward', label: 'Points reward' },
  { key: 'bonus', label: 'Bonus' },
]

// LOY-OFFERS — owner CRUD for loyalty offers shown on customers' dashboards.
export function OffersTab() {
  const [offers, setOffers] = useState<Offer[]>([])
  const [form, setForm] = useState({ title: '', description: '', image_url: '', offer_type: 'info', point_cost: '', ends_at: '' })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function load() {
    const r = await fetch('/api/loyalty/offers').then(r => r.json()).catch(() => ({ offers: [] }))
    setOffers(r.offers ?? [])
  }
  useEffect(() => { load() }, [])

  async function add() {
    if (!form.title.trim()) { setError('Title is required.'); return }
    setSaving(true); setError('')
    const body = {
      title: form.title, description: form.description || null, image_url: form.image_url || null,
      offer_type: form.offer_type, point_cost: form.point_cost === '' ? null : Number(form.point_cost),
      ends_at: form.ends_at || null, active: true,
    }
    const res = await fetch('/api/loyalty/offers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json()).catch(() => ({}))
    if (res.offer) { setOffers(o => [res.offer, ...o]); setForm({ title: '', description: '', image_url: '', offer_type: 'info', point_cost: '', ends_at: '' }) }
    else setError(res.error || 'Could not create offer.')
    setSaving(false)
  }

  async function toggleActive(o: Offer) {
    const res = await saveFetch('/api/loyalty/offers', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: o.id, active: !o.active }) }).then(r => r.json()).catch(() => ({}))
    if (res.offer) setOffers(list => list.map(x => x.id === o.id ? res.offer : x))
  }

  async function remove(id: string) {
    if (!(await saveFetch(`/api/loyalty/offers?id=${id}`, { method: 'DELETE' })).ok) return
    setOffers(list => list.filter(x => x.id !== id))
  }

  const inp = { width: '100%', padding: '8px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(127,184,151,0.2)', color: '#fff', fontSize: 12, fontFamily: 'inherit' } as const

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>Offers</h2>
        <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginBottom: 12 }}>Post offers your members see on their loyalty dashboard. Redemption happens in store.</p>
      </div>

      {offers.length === 0 ? (
        <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.55)' }}>No offers yet — create your first below.</p>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
          {offers.map(o => (
            <div key={o.id} style={{ padding: 14, borderRadius: 12, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', opacity: o.active ? 1 : 0.55 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <p style={{ fontSize: 13, fontWeight: 700 }}>{o.title}</p>
                <span style={{ fontSize: 10, color: o.active ? '#7FB897' : 'rgba(255,255,255,0.55)' }}>{o.active ? 'Active' : 'Hidden'}</span>
              </div>
              {o.description && <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.6)' }}>{o.description}</p>}
              <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginTop: 6 }}>{OFFER_TYPES.find(t => t.key === o.offer_type)?.label ?? o.offer_type}{o.point_cost != null ? ` · ${o.point_cost} pts` : ''}{o.ends_at ? ` · ends ${new Date(o.ends_at).toLocaleDateString('en-AU')}` : ''}</p>
              <div style={{ display: 'flex', gap: 12, marginTop: 8 }}>
                <button onClick={() => toggleActive(o)} style={{ fontSize: 11, color: '#7FB897', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', padding: 0 }}>{o.active ? 'Deactivate' : 'Activate'}</button>
                <button onClick={() => remove(o.id)} style={{ fontSize: 11, color: '#EF4444', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', padding: 0 }}>Delete</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div style={{ padding: 14, borderRadius: 12, background: 'rgba(127,184,151,0.06)', border: '1px solid rgba(127,184,151,0.2)' }}>
        <p style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>Create offer</p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <input style={inp} placeholder="Title (e.g. Double points weekend)" value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} />
          <textarea style={{ ...inp, minHeight: 50, resize: 'vertical' }} placeholder="Description" value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} />
          <div className="m-stat-row" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.2fr) minmax(0,1fr) minmax(0,0.8fr) minmax(0,1fr)', gap: 6 }}>
            <input style={inp} placeholder="Image URL (https://, optional)" value={form.image_url} onChange={e => setForm(f => ({ ...f, image_url: e.target.value }))} />
            <select style={inp} value={form.offer_type} onChange={e => setForm(f => ({ ...f, offer_type: e.target.value }))}>
              {OFFER_TYPES.map(t => <option key={t.key} value={t.key} style={{ color: '#000' }}>{t.label}</option>)}
            </select>
            <input style={inp} type="number" min={0} placeholder="Point cost" value={form.point_cost} onChange={e => setForm(f => ({ ...f, point_cost: e.target.value }))} />
            <input style={inp} type="date" value={form.ends_at} onChange={e => setForm(f => ({ ...f, ends_at: e.target.value }))} />
          </div>
          {error && <p style={{ fontSize: 12, color: '#EF4444' }}>{error}</p>}
          <button onClick={add} disabled={saving || !form.title.trim()} style={{ padding: '9px 14px', borderRadius: 8, border: 'none', background: '#7FB897', color: '#0E1812', fontSize: 12, fontWeight: 700, cursor: 'pointer', opacity: saving || !form.title.trim() ? 0.5 : 1, alignSelf: 'flex-start' }}>{saving ? 'Creating…' : 'Create offer'}</button>
        </div>
      </div>
    </div>
  )
}

const RULE_TYPES = [
  { key: 'review_left', label: 'Review left' },
  { key: 'birthday_visit', label: 'Birthday visit' },
  { key: 'referral_made', label: 'Referral made' },
  { key: 'fifth_visit', label: '5th visit milestone' },
  { key: 'spending_milestone', label: 'Spending milestone' },
]

export function TiersTab() {
  // FIX-ROUND-4B — business-type wording (lib/industry/vertical-copy.ts); missing industry = retail.
  const vc = useVerticalCopy()
  const [tiers, setTiers] = useState<Tier[]>([])
  const [form, setForm] = useState({ tier_name: '', tier_order: 1, min_spend: 0, points_multiplier: 1, perks: '', color: '#7FB897' })
  const [saving, setSaving] = useState(false)

  async function load() {
    const r = await fetch('/api/loyalty/tiers').then(r => r.json()).catch(() => ({ tiers: [] }))
    setTiers(r.tiers ?? [])
  }
  useEffect(() => { load() }, [])

  async function add() {
    if (!form.tier_name.trim()) return
    setSaving(true)
    const res = await saveFetch('/api/loyalty/tiers', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...form, tier_order: Number(form.tier_order), min_spend: Number(form.min_spend), points_multiplier: Number(form.points_multiplier), perks: form.perks || null }),
    }).then(r => r.json()).catch(() => ({}))
    if (res.tier) { setTiers(t => [...t, res.tier].sort((a, b) => a.tier_order - b.tier_order)); setForm({ tier_name: '', tier_order: tiers.length + 1, min_spend: 0, points_multiplier: 1, perks: '', color: '#7FB897' }) }
    setSaving(false)
  }

  async function remove(id: string) {
    if (!(await saveFetch(`/api/loyalty/tiers?id=${id}`, { method: 'DELETE' })).ok) return
    setTiers(t => t.filter(x => x.id !== id))
  }

  const inp = { width: '100%', padding: '8px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(127,184,151,0.2)', color: '#fff', fontSize: 12, fontFamily: 'inherit' } as const

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 8 }}>VIP Tiers</h2>
        <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginBottom: 12 }}>Set spend thresholds and point multipliers. Customers are auto-promoted as they cross thresholds.</p>
      </div>
      {tiers.length === 0 ? (
        <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.55)' }}>No tiers yet — add Bronze / Silver / Gold to start.</p>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
          {tiers.map(t => (
            <div key={t.id} data-own="self" style={{ padding: 14, borderRadius: 12, borderLeft: `4px solid ${t.color}`, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.05)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <p data-own style={{ fontSize: 13, fontWeight: 700, color: t.color }}>{t.tier_name}</p>
                <button onClick={() => remove(t.id)} style={{ fontSize: 10, color: '#EF4444', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit' }}>Remove</button>
              </div>
              <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)' }}>Min spend: A${Number(t.min_spend).toFixed(0)}</p>
              <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)' }}>{t.points_multiplier}× points</p>
              {t.perks && <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.7)', marginTop: 4, fontStyle: 'italic' }}>{t.perks}</p>}
            </div>
          ))}
        </div>
      )}
      <div style={{ padding: 14, borderRadius: 12, background: 'rgba(127,184,151,0.06)', border: '1px solid rgba(127,184,151,0.2)' }}>
        <p style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>Add tier</p>
        <div className="m-stat-row" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.4fr) minmax(0,0.7fr) minmax(0,1fr) minmax(0,1fr) minmax(0,0.6fr) auto', gap: 6 }}>
          <input style={inp} placeholder="Bronze / Silver / Gold" value={form.tier_name} onChange={e => setForm(f => ({ ...f, tier_name: e.target.value }))} />
          <input style={inp} type="number" min={1} placeholder="Order" value={form.tier_order} onChange={e => setForm(f => ({ ...f, tier_order: Number(e.target.value) }))} />
          <input style={inp} type="number" min={0} placeholder="Min spend $" value={form.min_spend} onChange={e => setForm(f => ({ ...f, min_spend: Number(e.target.value) }))} />
          <input style={inp} type="number" min={0.5} step={0.5} placeholder="Multiplier" value={form.points_multiplier} onChange={e => setForm(f => ({ ...f, points_multiplier: Number(e.target.value) }))} />
          <input style={{ ...inp, padding: 4 }} type="color" value={form.color} onChange={e => setForm(f => ({ ...f, color: e.target.value }))} />
          <button onClick={add} disabled={saving || !form.tier_name.trim()}
            style={{ padding: '8px 14px', borderRadius: 8, border: 'none', background: '#7FB897', color: '#0E1812', fontSize: 12, fontWeight: 700, cursor: 'pointer', opacity: saving || !form.tier_name.trim() ? 0.5 : 1 }}>Add</button>
        </div>
        <input style={{ ...inp, marginTop: 6 }} placeholder={vc.perksExample} value={form.perks} onChange={e => setForm(f => ({ ...f, perks: e.target.value }))} />
      </div>
    </div>
  )
}

export function ReferralsTab() {
  const [referrals, setReferrals] = useState<Referral[]>([])
  const [leaderboard, setLeaderboard] = useState<LeaderEntry[]>([])
  const [cfg, setCfg] = useState({ enabled: false, referrer_points: 100, referee_points: 50 })
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState('')

  useEffect(() => {
    fetch('/api/loyalty/referrals').then(r => r.json()).then(d => {
      setReferrals(d.referrals ?? []); setLeaderboard(d.leaderboard ?? [])
      if (d.config) setCfg(d.config)
    }).catch(() => {})
  }, [])

  async function saveCfg() {
    setSaving(true); setMsg('')
    const r = await fetch('/api/loyalty/referrals', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ config: true, ...cfg }) }).then(r => r.json()).catch(() => ({}))
    setSaving(false); setMsg(r.ok ? 'Saved' : (r.error || 'Could not save'))
    setTimeout(() => setMsg(''), 2200)
  }

  const cfgInp = { width: 110, padding: '8px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(127,184,151,0.2)', color: '#fff', fontSize: 13, fontFamily: 'inherit' } as const

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>Referral program</h2>
        <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginBottom: 12 }}>Members get a shareable invite link. When a friend joins and makes their first purchase, both earn points — automatically, through your loyalty ledger.</p>
      </div>

      {/* LOY-REFERRALS — enable + bonus amounts (the existing config fields) */}
      <div style={{ padding: 16, borderRadius: 12, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <p style={{ fontSize: 13, fontWeight: 600 }}>🤝 Refer-a-friend</p>
          <button onClick={saveCfg} disabled={saving} style={{ padding: '6px 14px', borderRadius: 8, border: 'none', background: '#2D5240', color: '#9AD0B2', fontSize: 12, fontWeight: 700, cursor: 'pointer', opacity: saving ? 0.5 : 1 }}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
        <button type="button" onClick={() => setCfg(c => ({ ...c, enabled: !c.enabled }))}
          style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left', padding: '10px 12px', borderRadius: 10, background: 'var(--bg-surface, #0E1812)', border: '1px solid rgba(127,184,151,0.2)', color: 'var(--text-primary)', cursor: 'pointer', marginBottom: 12 }}>
          <span style={{ width: 38, height: 22, borderRadius: 999, background: cfg.enabled ? '#2D5240' : 'rgba(255,255,255,0.12)', padding: 2, flexShrink: 0, transition: 'background 150ms' }}>
            <span style={{ display: 'block', width: 18, height: 18, borderRadius: '50%', background: cfg.enabled ? '#7FB897' : '#888', transform: cfg.enabled ? 'translateX(16px)' : 'translateX(0)', transition: 'transform 150ms' }} />
          </span>
          <span style={{ fontSize: 13, fontWeight: 600 }}>{cfg.enabled ? 'On — members can invite friends' : 'Off — referrals disabled'}</span>
        </button>
        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
          <div>
            <label style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)', display: 'block', marginBottom: 4 }}>Referrer gets</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input type="number" min={0} value={cfg.referrer_points} onChange={e => setCfg(c => ({ ...c, referrer_points: Math.max(0, Math.floor(Number(e.target.value) || 0)) }))} style={cfgInp} />
              <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>pts</span>
            </div>
          </div>
          <div>
            <label style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)', display: 'block', marginBottom: 4 }}>Friend gets</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input type="number" min={0} value={cfg.referee_points} onChange={e => setCfg(c => ({ ...c, referee_points: Math.max(0, Math.floor(Number(e.target.value) || 0)) }))} style={cfgInp} />
              <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>pts</span>
            </div>
          </div>
        </div>
        <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginTop: 10 }}>Points are paid only on the friend&apos;s first real purchase — never on signup alone (anti-abuse).</p>
        {msg && <p style={{ fontSize: 11, color: msg === 'Saved' ? '#7FB897' : '#EF4444', marginTop: 6 }}>{msg === 'Saved' ? '✓ Saved' : msg}</p>}
      </div>
      <div style={{ padding: 14, borderRadius: 12, background: 'rgba(127,184,151,0.06)', border: '1px solid rgba(127,184,151,0.2)' }}>
        <p style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>🏆 Top referrers</p>
        {leaderboard.length === 0 ? <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)' }}>No referrals yet.</p> : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {leaderboard.map((l, i) => (
              <div key={l.customer_id} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', fontSize: 12 }}>
                <span style={{ color: 'rgba(255,255,255,0.7)' }}>{i + 1}. {l.name}</span>
                <span style={{ color: '#7FB897', fontWeight: 700 }}>{l.referrals} referrals · {l.points_earned} pts</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <div>
        <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>Recent referrals</p>
        {referrals.length === 0 ? <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)' }}>None yet.</p> : (
          <div style={{ borderRadius: 10, border: '1px solid rgba(255,255,255,0.05)', overflow: 'hidden' }}>
            {referrals.slice(0, 20).map(r => (
              <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 14px', borderBottom: '1px solid rgba(255,255,255,0.04)', fontSize: 12 }}>
                <span style={{ fontFamily: 'monospace', color: '#7FB897' }}>{r.referral_code ?? '—'}</span>
                <span style={{ color: 'rgba(255,255,255,0.5)' }}>{new Date(r.referral_date).toLocaleDateString('en-AU')}</span>
                <span style={{ color: '#7FB897' }}>+{r.referrer_points_awarded ?? 0} / +{r.referred_points_awarded ?? 0}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

const TRIGGER_LABELS: Record<string, string> = { spend_threshold: 'Spend ≥ $', visit_count: 'On the Nth visit', category_purchase: 'Buys from category' }

export function RewardRulesTab() {
  // FIX-ROUND-4B — business-type wording (lib/industry/vertical-copy.ts); missing industry = retail.
  const vc = useVerticalCopy()
  const [rules, setRules] = useState<Rule[]>([])
  const [flags, setFlags] = useState<FraudFlag[]>([])
  const [trigForm, setTrigForm] = useState({ rule_type: 'spend_threshold', threshold_value: '', category: '', points_value: '50' })

  const [scanning, setScanning] = useState(false)
  const [scanMsg, setScanMsg] = useState('')
  // undefined = not read yet, null = could not be read.
  const [holdOn, setHoldOn] = useState<boolean | null | undefined>(undefined)

  async function load() {
    const r = await fetch('/api/loyalty/reward-rules').then(r => r.json()).catch(() => ({ rules: [] }))
    setRules(r.rules ?? [])
    const f = await fetch('/api/loyalty/fraud').then(r => r.json()).catch(() => ({ flags: [] }))
    setFlags(f.flags ?? [])
    setHoldOn(typeof f.hold_on === 'boolean' ? f.hold_on : null)
  }
  async function changeHold(on: boolean) {
    if ((await saveFetch('/api/loyalty/fraud', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'hold', on }) })).ok) setHoldOn(on)
  }
  useEffect(() => { load() }, [])

  async function runScan() {
    setScanning(true); setScanMsg('')
    const r = await saveFetch('/api/loyalty/fraud', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'scan' }) }).then(r => r.json()).catch(() => ({}))
    setScanning(false)
    if (r.flags) setFlags(r.flags)
    setScanMsg(r.created != null ? (r.created > 0 ? `${r.created} new flag${r.created === 1 ? '' : 's'}` : 'No new issues found') : 'Scan failed')
    setTimeout(() => setScanMsg(''), 3000)
  }
  async function resolveFlag(id?: string) {
    if (!id) return
    if (!(await saveFetch('/api/loyalty/fraud', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'resolve', id }) })).ok) return
    setFlags(fs => fs.map(f => f.id === id ? { ...f, resolved: true } : f))
  }

  const triggerRules = rules.filter(r => BEHAVIOUR_RULE_TYPES.includes(r.rule_type))

  async function addTrigger() {
    const points = Math.max(1, Math.floor(Number(trigForm.points_value) || 0))
    const body: Record<string, unknown> = { rule_type: trigForm.rule_type, points_value: points, is_active: true }
    if (trigForm.rule_type === 'category_purchase') body.config = { category: trigForm.category.trim() }
    else body.threshold_value = Number(trigForm.threshold_value) || 0
    const res = await saveFetch('/api/loyalty/reward-rules', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json()).catch(() => ({}))
    if (res.rule) { setRules(rs => [...rs, res.rule]); setTrigForm({ rule_type: 'spend_threshold', threshold_value: '', category: '', points_value: '50' }) }
  }
  async function removeTrigger(id: string) {
    if (!(await saveFetch(`/api/loyalty/reward-rules?id=${id}`, { method: 'DELETE' })).ok) return
    setRules(rs => rs.filter(r => r.id !== id))
  }
  async function toggleTrigger(r: Rule) {
    if (!(await saveFetch(`/api/loyalty/reward-rules?id=${r.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ is_active: !r.is_active }) })).ok) return
    setRules(rs => rs.map(x => x.id === r.id ? { ...x, is_active: !x.is_active } : x))
  }
  function triggerDesc(r: Rule): string {
    if (r.rule_type === 'spend_threshold') return `Spend ≥ $${(Number(r.threshold_value) || 0).toFixed(2)} → +${r.points_value} pts`
    if (r.rule_type === 'visit_count') return `On visit #${Math.round(Number(r.threshold_value) || 0)} → +${r.points_value} pts`
    if (r.rule_type === 'category_purchase') return `Buys "${String((r.config ?? {}).category ?? '')}" → +${r.points_value} pts`
    return r.rule_type
  }

  async function upsert(type: string, points_value: number, is_active: boolean, existing?: Rule) {
    if (existing) {
      if (!(await saveFetch(`/api/loyalty/reward-rules?id=${existing.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ points_value, is_active }) })).ok) return
      setRules(rs => rs.map(r => r.id === existing.id ? { ...r, points_value, is_active } : r))
    } else {
      const res = await saveFetch('/api/loyalty/reward-rules', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rule_type: type, points_value, is_active }) }).then(r => r.json())
      if (res.rule) setRules(rs => [...rs, res.rule])
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>Behaviour-based rewards</h2>
        <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginBottom: 12 }}>Award points for actions beyond purchases.</p>
      </div>
      <div style={{ borderRadius: 12, border: '1px solid rgba(255,255,255,0.06)', overflow: 'hidden' }}>
        {RULE_TYPES.map(rt => {
          const r = rules.find(x => x.rule_type === rt.key)
          return (
            <div key={rt.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px', borderBottom: '1px solid rgba(255,255,255,0.04)', background: 'rgba(255,255,255,0.02)' }}>
              <span style={{ fontSize: 13 }}>{rt.label}</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <input type="number" min={0} defaultValue={r?.points_value ?? 25} onBlur={e => upsert(rt.key, Number(e.target.value), r?.is_active ?? true, r)}
                  style={{ width: 70, padding: '5px 8px', borderRadius: 6, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(127,184,151,0.2)', color: '#fff', fontSize: 12 }} />
                <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)' }}>pts</span>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 12, color: 'rgba(255,255,255,0.6)' }}>
                  <input type="checkbox" checked={r?.is_active ?? false} onChange={e => upsert(rt.key, r?.points_value ?? 25, e.target.checked, r)} />
                  Active
                </label>
              </div>
            </div>
          )
        })}
      </div>
      {/* LOY-REWARD-RULES — behaviour-triggered rules evaluated on each real sale */}
      <div>
        <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>🎯 Spend & visit triggers</h3>
        <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginBottom: 10 }}>Award bonus points automatically when a member hits a spend, visit, or category milestone on a real sale.</p>
        {triggerRules.length > 0 && (
          <div style={{ borderRadius: 12, border: '1px solid rgba(255,255,255,0.06)', overflow: 'hidden', marginBottom: 10 }}>
            {triggerRules.map(r => (
              <div key={r.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', borderBottom: '1px solid rgba(255,255,255,0.04)', background: 'rgba(255,255,255,0.02)', opacity: r.is_active ? 1 : 0.5 }}>
                <span style={{ fontSize: 13 }}>{triggerDesc(r)}</span>
                <div style={{ display: 'flex', gap: 12 }}>
                  <button onClick={() => toggleTrigger(r)} style={{ fontSize: 11, color: '#7FB897', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', padding: 0 }}>{r.is_active ? 'Pause' : 'Activate'}</button>
                  <button onClick={() => removeTrigger(r.id)} style={{ fontSize: 11, color: '#EF4444', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', padding: 0 }}>Delete</button>
                </div>
              </div>
            ))}
          </div>
        )}
        <div style={{ padding: 12, borderRadius: 12, background: 'rgba(127,184,151,0.06)', border: '1px solid rgba(127,184,151,0.2)', display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end' }}>
          <select value={trigForm.rule_type} onChange={e => setTrigForm(f => ({ ...f, rule_type: e.target.value }))}
            style={{ padding: '8px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(127,184,151,0.2)', color: '#fff', fontSize: 12 }}>
            {BEHAVIOUR_RULE_TYPES.map(t => <option key={t} value={t} style={{ color: '#000' }}>{TRIGGER_LABELS[t]}</option>)}
          </select>
          {trigForm.rule_type === 'category_purchase' ? (
            <input placeholder={vc.categoryExample} value={trigForm.category} onChange={e => setTrigForm(f => ({ ...f, category: e.target.value }))}
              style={{ width: 150, padding: '8px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(127,184,151,0.2)', color: '#fff', fontSize: 12 }} />
          ) : (
            <input type="number" min={1} placeholder={trigForm.rule_type === 'spend_threshold' ? 'Min spend $' : 'Visit number'} value={trigForm.threshold_value} onChange={e => setTrigForm(f => ({ ...f, threshold_value: e.target.value }))}
              style={{ width: 120, padding: '8px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(127,184,151,0.2)', color: '#fff', fontSize: 12 }} />
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input type="number" min={1} value={trigForm.points_value} onChange={e => setTrigForm(f => ({ ...f, points_value: e.target.value }))}
              style={{ width: 80, padding: '8px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(127,184,151,0.2)', color: '#fff', fontSize: 12 }} />
            <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)' }}>pts</span>
          </div>
          <button onClick={addTrigger} style={{ padding: '8px 14px', borderRadius: 8, border: 'none', background: '#7FB897', color: '#0E1812', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Add rule</button>
        </div>
      </div>

      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <h3 style={{ fontSize: 14, fontWeight: 600 }}>⚠️ Fraud flags</h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {scanMsg && <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)' }}>{scanMsg}</span>}
            <button onClick={runScan} disabled={scanning} style={{ padding: '5px 12px', borderRadius: 8, border: 'none', background: '#2D5240', color: '#9AD0B2', fontSize: 11, fontWeight: 700, cursor: 'pointer', opacity: scanning ? 0.5 : 1 }}>{scanning ? 'Scanning…' : 'Run scan'}</button>
          </div>
        </div>
        {holdOn !== undefined && <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: 14 }}>
          <input type="checkbox" checked={holdOn === true} disabled={holdOn === null} onChange={e => void changeHold(e.target.checked)} style={{ width: 22, height: 22 }} />Hold a flagged member’s points until I resolve the flag
        </label>}
        <p style={{ fontSize: 14, lineHeight: 1.5, color: 'rgba(255,255,255,0.75)', marginBottom: 8 }}>{holdOn === null ? 'This setting could not be read. Reload the page to see it.' : holdOn ? 'While a flag is open, that member still earns but cannot spend points or stamps. Resolve the flag to release them. A till that is already open picks this up when it is reloaded.' : 'Flags are for you to look at. They do not stop a member earning or spending points.'}</p>
        {flags.filter(f => !f.resolved).length === 0 ? <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)' }}>No open flags.</p> : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {flags.filter(f => !f.resolved).map((f, i) => (
              <div key={f.id ?? i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '10px 14px', borderRadius: 8, background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.2)', fontSize: 12 }}>
                <div>
                  <div><strong style={{ color: '#F87171' }}>{f.customer_name}</strong> · {FLAG_LABELS[f.flag_type] ?? f.flag_type}{holdOn ? ' · points on hold' : ''}</div>
                  <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)', marginTop: 2 }}>{Object.entries(f.details ?? {}).filter(([k]) => k !== 'auto_held' && k !== 'membership_ids').map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`).join(' · ')}</div>
                </div>
                <button onClick={() => resolveFlag(f.id)} style={{ fontSize: 11, color: '#7FB897', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', padding: 0, whiteSpace: 'nowrap' }}>Resolve</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export function RevenueForecastCard() {
  const [data, setData] = useState<{ summary: ForecastSummary; insight: string } | null>(null)
  const [loading, setLoading] = useState(false)

  async function run() {
    setLoading(true)
    const r = await saveFetch('/api/loyalty/revenue-forecast', { method: 'POST' }).then(r => r.json()).catch(() => null)
    setData(r)
    setLoading(false)
  }

  return (
    <div style={{ borderRadius: 12, padding: 16, background: 'rgba(45,82,64,0.18)', border: '1px solid rgba(127,184,151,0.25)' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
        <div>
          <p style={{ fontSize: 11, fontWeight: 700, color: '#7FB897', textTransform: 'uppercase', letterSpacing: '0.06em' }}>✦ Revenue forecast</p>
          <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)' }}>How much your loyalty members are worth</p>
        </div>
        <button onClick={run} disabled={loading}
          style={{ padding: '6px 14px', borderRadius: 8, border: 'none', background: '#2D5240', color: '#9AD0B2', fontSize: 12, fontWeight: 700, cursor: 'pointer', opacity: loading ? 0.5 : 1 }}>
          {loading ? 'Analysing…' : data ? 'Refresh' : 'Run AI forecast'}
        </button>
      </div>
      {data?.summary && (
        <div className="m-stat-row" style={{ display: 'grid', gridTemplateColumns: 'repeat(4,minmax(0,1fr))', gap: 8, marginBottom: 10 }}>
          <div><p style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)' }}>Members</p><p style={{ fontSize: 16, fontWeight: 700, color: '#fff' }}>{data.summary.loyalty_members}</p></div>
          <div><p style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)' }}>Avg loyalty spend</p><p style={{ fontSize: 16, fontWeight: 700, color: '#7FB897' }}>A${data.summary.avg_loyalty_spend.toFixed(0)}</p></div>
          <div><p style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)' }}>Avg non-loyalty</p><p style={{ fontSize: 16, fontWeight: 700, color: '#A78BFA' }}>A${data.summary.avg_non_loyalty_spend.toFixed(0)}</p></div>
          <div><p style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)' }}>Multiplier</p><p style={{ fontSize: 16, fontWeight: 700, color: '#F59E0B' }}>{data.summary.spend_multiplier}×</p></div>
        </div>
      )}
      {data?.insight && <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.85)', lineHeight: 1.55 }}>{markdownToPlainLines(String(data.insight ?? ''))}</p>}
    </div>
  )
}

export function BrandingSection() {
  const [branding, setBranding] = useState({ loyalty_program_name: '', loyalty_points_name: 'points', loyalty_points_expiry_months: 12 })
  const [shownAs, setShownAs] = useState('')
  const [savedMsg, setSavedMsg] = useState('')

  useEffect(() => {
    fetch('/api/loyalty/branding').then(r => r.json()).then(d => { if (d.branding) setBranding(d.branding); setShownAs(d.shown_as ?? '') }).catch(() => {})
  }, [])

  async function save() {
    if (!(await saveFetch('/api/loyalty/branding', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(branding) })).ok) return
    setSavedMsg('Saved')
    setTimeout(() => setSavedMsg(''), 1800)
  }

  const inp = { width: '100%', padding: '8px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(127,184,151,0.2)', color: '#fff', fontSize: 13, fontFamily: 'inherit' } as const

  return (
    <div style={{ padding: 16, borderRadius: 12, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <p style={{ fontSize: 13, fontWeight: 600 }}>🎨 Program branding</p>
        <button onClick={save} style={{ padding: '6px 14px', borderRadius: 8, border: 'none', background: '#2D5240', color: '#9AD0B2', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Save</button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr) minmax(0,0.7fr)', gap: 8 }}>
        <div>
          <label style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)', display: 'block', marginBottom: 4 }}>Program name</label>
          <input style={inp} value={branding.loyalty_program_name} onChange={e => setBranding(b => ({ ...b, loyalty_program_name: e.target.value }))} placeholder={shownAs || 'Your shop’s name and Rewards'} />
        </div>
        <div>
          <label style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)', display: 'block', marginBottom: 4 }}>Points name</label>
          <input style={inp} value={branding.loyalty_points_name} onChange={e => setBranding(b => ({ ...b, loyalty_points_name: e.target.value }))} placeholder="points / sips / bottles" />
        </div>
        <div>
          <label style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)', display: 'block', marginBottom: 4 }}>Expiry (months)</label>
          <input style={inp} type="number" min={0} value={branding.loyalty_points_expiry_months} onChange={e => setBranding(b => ({ ...b, loyalty_points_expiry_months: Number(e.target.value) }))} />
        </div>
      </div>
      {savedMsg && <p style={{ fontSize: 11, color: '#7FB897', marginTop: 6 }}>✓ {savedMsg}</p>}
    </div>
  )
}

// LOY-MEMBER-PRICING — owner control. Enable + set the member discount %; reused at checkout via the
// existing discount engine (a "Members" group + an auto promotion). Members get the price automatically.
export function MemberPricingSection() {
  const [enabled, setEnabled] = useState(false)
  const [percent, setPercent] = useState(10)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState('')

  useEffect(() => {
    fetch('/api/loyalty/member-pricing').then(r => r.json())
      .then(d => { setEnabled(!!d.enabled); if (Number(d.percent) > 0) setPercent(Number(d.percent)) })
      .catch(() => {})
  }, [])

  async function save() {
    setSaving(true); setMsg('')
    const r = await fetch('/api/loyalty/member-pricing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled, percent }) }).then(r => r.json()).catch(() => ({}))
    setSaving(false)
    setMsg(r.ok ? 'Saved' : (r.error || 'Could not save'))
    setTimeout(() => setMsg(''), 2200)
  }

  return (
    <div style={{ padding: 16, borderRadius: 12, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <p style={{ fontSize: 13, fontWeight: 600 }}>🏷️ Member pricing</p>
        <button onClick={save} disabled={saving} style={{ padding: '6px 14px', borderRadius: 8, border: 'none', background: '#2D5240', color: '#9AD0B2', fontSize: 12, fontWeight: 700, cursor: 'pointer', opacity: saving ? 0.5 : 1 }}>{saving ? 'Saving…' : 'Save'}</button>
      </div>
      <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginBottom: 12 }}>Loyalty members get this discount automatically when added to a sale at the till.</p>
      <button type="button" onClick={() => setEnabled(v => !v)}
        style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left', padding: '10px 12px', borderRadius: 10, background: 'var(--bg-surface, #0E1812)', border: '1px solid rgba(127,184,151,0.2)', color: 'var(--text-primary)', cursor: 'pointer', marginBottom: 10 }}>
        <span style={{ width: 38, height: 22, borderRadius: 999, background: enabled ? '#2D5240' : 'rgba(255,255,255,0.12)', padding: 2, flexShrink: 0, transition: 'background 150ms' }}>
          <span style={{ display: 'block', width: 18, height: 18, borderRadius: '50%', background: enabled ? '#7FB897' : '#888', transform: enabled ? 'translateX(16px)' : 'translateX(0)', transition: 'transform 150ms' }} />
        </span>
        <span style={{ fontSize: 13, fontWeight: 600 }}>{enabled ? 'On — members get the member price' : 'Off — no member pricing'}</span>
      </button>
      <label style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)', display: 'block', marginBottom: 4 }}>Members get this % off</label>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <input type="number" min={1} max={90} step={1} value={percent}
          onChange={e => setPercent(Math.max(0, Math.min(90, Math.floor(Number(e.target.value) || 0))))}
          style={{ width: 120, padding: '8px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(127,184,151,0.2)', color: '#fff', fontSize: 13, fontFamily: 'inherit' }} />
        <span style={{ fontSize: 14, color: 'var(--text-secondary)' }}>% off every sale</span>
      </div>
      <PriceOrder />
      {msg && <p style={{ fontSize: 11, color: msg === 'Saved' ? '#7FB897' : '#EF4444', marginTop: 6 }}>{msg === 'Saved' ? '✓ Saved' : msg}</p>}
    </div>
  )
}

// LOY-WHATSAPP — owner enable for the WhatsApp loyalty channel. Actual sending needs a provider
// (founder-console TODO); until then this just records the opt-in for the channel.
export function WhatsAppSection() {
  const [enabled, setEnabled] = useState(false)
  const [providerOk, setProviderOk] = useState(false)
  const [msg, setMsg] = useState('')

  useEffect(() => {
    fetch('/api/loyalty/whatsapp?owner=1').then(r => r.json()).then(d => { setEnabled(!!d.enabled); setProviderOk(!!d.provider_configured) }).catch(() => {})
  }, [])

  async function save(next: boolean) {
    setEnabled(next); setMsg('')
    const r = await fetch('/api/loyalty/whatsapp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'config', enabled: next }) }).then(r => r.json()).catch(() => ({}))
    setMsg(r.ok ? 'Saved' : 'Could not save'); setTimeout(() => setMsg(''), 2000)
  }

  return (
    <div style={{ padding: 16, borderRadius: 12, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}>
      <p style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>💬 WhatsApp</p>
      <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginBottom: 12 }}>Let members enrol, check their balance, and receive offers on WhatsApp — the highest-engagement channel in many markets.</p>
      <button type="button" onClick={() => save(!enabled)}
        style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left', padding: '10px 12px', borderRadius: 10, background: 'var(--bg-surface, #0E1812)', border: '1px solid rgba(127,184,151,0.2)', color: 'var(--text-primary)', cursor: 'pointer' }}>
        <span style={{ width: 38, height: 22, borderRadius: 999, background: enabled ? '#2D5240' : 'rgba(255,255,255,0.12)', padding: 2, flexShrink: 0 }}>
          <span style={{ display: 'block', width: 18, height: 18, borderRadius: '50%', background: enabled ? '#7FB897' : '#888', transform: enabled ? 'translateX(16px)' : 'translateX(0)', transition: 'transform 150ms' }} />
        </span>
        <span style={{ fontSize: 13, fontWeight: 600 }}>{enabled ? 'On — members can use WhatsApp' : 'Off — WhatsApp disabled'}</span>
      </button>
      <p style={{ fontSize: 11, color: providerOk ? '#7FB897' : 'rgba(255,255,255,0.55)', marginTop: 8 }}>
        {providerOk ? '✓ WhatsApp provider connected' : 'Provider not connected yet — members can opt in, but sends activate once a WhatsApp provider is configured.'}
      </p>
      {msg && <p style={{ fontSize: 11, color: msg === 'Saved' ? '#7FB897' : '#EF4444', marginTop: 6 }}>{msg === 'Saved' ? '✓ Saved' : msg}</p>}
    </div>
  )
}

// LOY-PRELOAD — owner control for member stored-value. Enable, set load amounts + an optional load bonus.
// Real money: loads are taken via Stripe and credited only on webhook success (append-only ledger).
export function PreloadSection() {
  const [cfg, setCfg] = useState({ enabled: false, amounts: [20, 50, 100] as number[], bonus_threshold: 0, bonus_amount: 0 })
  const [amountsText, setAmountsText] = useState('20, 50, 100')
  const [msg, setMsg] = useState('')

  useEffect(() => {
    fetch('/api/loyalty/preload?owner=1').then(r => r.json()).then(d => {
      if (d && d.amounts) { setCfg({ enabled: !!d.enabled, amounts: d.amounts, bonus_threshold: Number(d.bonus_threshold) || 0, bonus_amount: Number(d.bonus_amount) || 0 }); setAmountsText((d.amounts as number[]).join(', ')) }
    }).catch(() => {})
  }, [])

  async function save() {
    setMsg('')
    const amounts = amountsText.split(',').map(s => Math.round(Number(s.trim()))).filter(n => n > 0)
    const r = await fetch('/api/loyalty/preload', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: cfg.enabled, amounts, bonus_threshold: cfg.bonus_threshold, bonus_amount: cfg.bonus_amount }) }).then(r => r.json()).catch(() => ({}))
    setMsg(r.ok ? 'Saved' : (r.error || 'Could not save'))
    if (r.ok && r.amounts) setAmountsText((r.amounts as number[]).join(', '))
    setTimeout(() => setMsg(''), 2200)
  }
  const inp = { padding: '8px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(127,184,151,0.2)', color: '#fff', fontSize: 13, fontFamily: 'inherit' } as const

  return (
    <div style={{ padding: 16, borderRadius: 12, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <p style={{ fontSize: 13, fontWeight: 600 }}>💳 Preload balance</p>
        <button onClick={save} style={{ padding: '6px 14px', borderRadius: 8, border: 'none', background: '#2D5240', color: '#9AD0B2', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Save</button>
      </div>
      <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginBottom: 12 }}>Let members top up a balance and pay from it in store (Starbucks-style). Loads are taken securely via Stripe.</p>
      <button type="button" onClick={() => setCfg(c => ({ ...c, enabled: !c.enabled }))}
        style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left', padding: '10px 12px', borderRadius: 10, background: 'var(--bg-surface, #0E1812)', border: '1px solid rgba(127,184,151,0.2)', color: 'var(--text-primary)', cursor: 'pointer', marginBottom: 12 }}>
        <span style={{ width: 38, height: 22, borderRadius: 999, background: cfg.enabled ? '#2D5240' : 'rgba(255,255,255,0.12)', padding: 2, flexShrink: 0 }}>
          <span style={{ display: 'block', width: 18, height: 18, borderRadius: '50%', background: cfg.enabled ? '#7FB897' : '#888', transform: cfg.enabled ? 'translateX(16px)' : 'translateX(0)', transition: 'transform 150ms' }} />
        </span>
        <span style={{ fontSize: 13, fontWeight: 600 }}>{cfg.enabled ? 'On — members can preload' : 'Off — preload disabled'}</span>
      </button>
      <label style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)', display: 'block', marginBottom: 4 }}>Load amounts ($, comma-separated)</label>
      <input value={amountsText} onChange={e => setAmountsText(e.target.value)} style={{ ...inp, width: '100%', boxSizing: 'border-box', marginBottom: 12 }} />
      <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div>
          <label style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)', display: 'block', marginBottom: 4 }}>Bonus when loading ≥ $</label>
          <input type="number" min={0} value={cfg.bonus_threshold} onChange={e => setCfg(c => ({ ...c, bonus_threshold: Math.max(0, Number(e.target.value) || 0) }))} style={{ ...inp, width: 110 }} />
        </div>
        <div>
          <label style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)', display: 'block', marginBottom: 4 }}>Bonus amount $</label>
          <input type="number" min={0} value={cfg.bonus_amount} onChange={e => setCfg(c => ({ ...c, bonus_amount: Math.max(0, Number(e.target.value) || 0) }))} style={{ ...inp, width: 110 }} />
        </div>
      </div>
      <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginTop: 10 }}>e.g. load $50, get $5 free. Money is kept separate from points — every load/spend is on an append-only ledger.</p>
      {msg && <p style={{ fontSize: 11, color: msg === 'Saved' ? '#7FB897' : '#EF4444', marginTop: 6 }}>{msg === 'Saved' ? '✓ Saved' : msg}</p>}
    </div>
  )
}

// LOY-TIER-PERKS — owner control for per-tier benefits (beyond pricing). Tiers come from the existing
// pos_loyalty_config thresholds; perks grant via the existing ledger (points multiplier) or as a flag.
interface TierPerk { id: string; tier: string; perk_type: string; perk_value: number | null; config: Record<string, unknown> | null; is_active: boolean }
const PERK_TIERS = ['silver', 'gold', 'platinum'] as const
export function TierPerksSection() {
  const [perks, setPerks] = useState<TierPerk[]>([])
  const [thresholds, setThresholds] = useState<{ silver: number; gold: number; platinum: number } | null>(null)
  const [form, setForm] = useState({ tier: 'gold', perk_type: 'points_multiplier', perk_value: '2' })
  const [msg, setMsg] = useState('')

  async function load() {
    const d = await fetch('/api/loyalty/tier-perks?owner=1').then(r => r.json()).catch(() => ({ perks: [] }))
    setPerks(d.perks ?? []); setThresholds(d.thresholds ?? null)
  }
  useEffect(() => { load() }, [])

  async function add() {
    setMsg('')
    const body: Record<string, unknown> = { tier: form.tier, perk_type: form.perk_type, is_active: true }
    if (form.perk_type === 'points_multiplier') body.perk_value = Math.max(1, Number(form.perk_value) || 1)
    const r = await fetch('/api/loyalty/tier-perks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json()).catch(() => ({}))
    if (r.ok) { await load(); setMsg('Saved') } else setMsg(r.error || 'Could not save')
    setTimeout(() => setMsg(''), 2000)
  }
  async function toggle(p: TierPerk) {
    if (!(await saveFetch('/api/loyalty/tier-perks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tier: p.tier, perk_type: p.perk_type, perk_value: p.perk_value, is_active: !p.is_active }) })).ok) return
    setPerks(ps => ps.map(x => x.id === p.id ? { ...x, is_active: !x.is_active } : x))
  }
  async function remove(id: string) {
    if (!(await saveFetch(`/api/loyalty/tier-perks?id=${id}`, { method: 'DELETE' })).ok) return
    setPerks(ps => ps.filter(x => x.id !== id))
  }
  function desc(p: TierPerk): string {
    if (p.perk_type === 'points_multiplier') return `Earn ×${Number(p.perk_value) || 1} points`
    if (p.perk_type === 'priority') return 'Priority service'
    return p.perk_type
  }
  const sel = { padding: '8px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(127,184,151,0.2)', color: '#fff', fontSize: 12 } as const
  const tierColor = (t: string) => t === 'platinum' ? '#C0C0F0' : t === 'gold' ? '#E8C66B' : '#B8C2CC'

  return (
    <div style={{ padding: 16, borderRadius: 12, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}>
      <p style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>👑 Tier perks</p>
      <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginBottom: 12 }}>
        Reward your top tiers with benefits beyond pricing.{thresholds ? ` Silver ${thresholds.silver}+ · Gold ${thresholds.gold}+ · Platinum ${thresholds.platinum}+ pts.` : ''}
      </p>
      {perks.length > 0 && (
        <div style={{ borderRadius: 12, border: '1px solid rgba(255,255,255,0.06)', overflow: 'hidden', marginBottom: 10 }}>
          {perks.map(p => (
            <div key={p.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', borderBottom: '1px solid rgba(255,255,255,0.04)', background: 'rgba(255,255,255,0.02)', opacity: p.is_active ? 1 : 0.5 }}>
              <span style={{ fontSize: 13 }}><span style={{ fontWeight: 700, color: tierColor(p.tier), textTransform: 'capitalize' }}>{p.tier}</span> — {desc(p)}</span>
              <div style={{ display: 'flex', gap: 12 }}>
                <button onClick={() => toggle(p)} style={{ fontSize: 11, color: '#7FB897', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', padding: 0 }}>{p.is_active ? 'Pause' : 'Activate'}</button>
                <button onClick={() => remove(p.id)} style={{ fontSize: 11, color: '#EF4444', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', padding: 0 }}>Delete</button>
              </div>
            </div>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <select value={form.tier} onChange={e => setForm(f => ({ ...f, tier: e.target.value }))} style={sel}>
          {PERK_TIERS.map(t => <option key={t} value={t} style={{ color: '#000' }}>{t[0].toUpperCase() + t.slice(1)}</option>)}
        </select>
        <select value={form.perk_type} onChange={e => setForm(f => ({ ...f, perk_type: e.target.value }))} style={sel}>
          <option value="points_multiplier" style={{ color: '#000' }}>Points multiplier</option>
          <option value="priority" style={{ color: '#000' }}>Priority service</option>
        </select>
        {form.perk_type === 'points_multiplier' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)' }}>×</span>
            <input type="number" min={1} step={0.5} value={form.perk_value} onChange={e => setForm(f => ({ ...f, perk_value: e.target.value }))} style={{ ...sel, width: 70 }} />
          </div>
        )}
        <button onClick={add} style={{ padding: '8px 14px', borderRadius: 8, border: 'none', background: '#2D5240', color: '#9AD0B2', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Add perk</button>
        {msg && <span style={{ fontSize: 11, color: msg === 'Saved' ? '#7FB897' : '#EF4444' }}>{msg === 'Saved' ? '✓ Saved' : msg}</span>}
      </div>
    </div>
  )
}

// LOY-CHALLENGES — owner control. Turn on AI-personalised missions; each member's challenges are generated
// from their REAL purchase history and award points through the existing loyalty ledger when completed.
export function ChallengesSection() {
  const [enabled, setEnabled] = useState(false)
  const [reward, setReward] = useState(50)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState('')
  const [kept, setKept] = useState<Array<{ item: string; count: number }> | null>([])

  useEffect(() => {
    fetch('/api/loyalty/challenges?owner=1').then(r => r.json())
      .then(d => { setKept(Array.isArray(d.kept_back) ? d.kept_back : d.kept_back === null ? null : []); setEnabled(!!d.enabled); if (Number(d.reward_points) > 0) setReward(Number(d.reward_points)) })
      .catch(() => {})
  }, [])

  async function save() {
    setSaving(true); setMsg('')
    const r = await fetch('/api/loyalty/challenges', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled, reward_points: reward }) }).then(r => r.json()).catch(() => ({}))
    setSaving(false)
    setMsg(r.ok ? 'Saved' : (r.error || 'Could not save'))
    setTimeout(() => setMsg(''), 2200)
  }

  return (
    <div style={{ padding: 16, borderRadius: 12, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <p style={{ fontSize: 13, fontWeight: 600 }}>🎯 Personalised challenges</p>
        <button onClick={save} disabled={saving} style={{ padding: '6px 14px', borderRadius: 8, border: 'none', background: '#2D5240', color: '#9AD0B2', fontSize: 12, fontWeight: 700, cursor: 'pointer', opacity: saving ? 0.5 : 1 }}>{saving ? 'Saving…' : 'Save'}</button>
      </div>
      <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginBottom: 12 }}>AI sets each member a goal from what they actually buy (e.g. &ldquo;Buy 2 more flat whites this week&rdquo;). Completing it credits bonus points automatically — through your normal loyalty ledger.</p>
      <button type="button" onClick={() => setEnabled(v => !v)}
        style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left', padding: '10px 12px', borderRadius: 10, background: 'var(--bg-surface, #0E1812)', border: '1px solid rgba(127,184,151,0.2)', color: 'var(--text-primary)', cursor: 'pointer', marginBottom: 10 }}>
        <span style={{ width: 38, height: 22, borderRadius: 999, background: enabled ? '#2D5240' : 'rgba(255,255,255,0.12)', padding: 2, flexShrink: 0, transition: 'background 150ms' }}>
          <span style={{ display: 'block', width: 18, height: 18, borderRadius: '50%', background: enabled ? '#7FB897' : '#888', transform: enabled ? 'translateX(16px)' : 'translateX(0)', transition: 'transform 150ms' }} />
        </span>
        <span style={{ fontSize: 13, fontWeight: 600 }}>{enabled ? 'On — members get personalised challenges' : 'Off — no challenges'}</span>
      </button>
      <label style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)', display: 'block', marginBottom: 4 }}>Bonus points per completed challenge</label>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <input type="number" min={10} max={500} step={5} value={reward}
          onChange={e => setReward(Math.max(10, Math.min(500, Math.floor(Number(e.target.value) || 0))))}
          style={{ width: 120, padding: '8px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(127,184,151,0.2)', color: '#fff', fontSize: 13, fontFamily: 'inherit' }} />
        <span style={{ fontSize: 14, color: 'var(--text-secondary)' }}>points each</span>
      </div>
      <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginTop: 8 }}>Every goal is grounded in real purchases — no invented products. Progress only counts real in-store sales. Alcohol and other 18+ items are never asked for and never count.</p>
      {kept === null && <p style={{ fontSize: 13, color: 'var(--text-primary)', marginTop: 8 }}>Aria could not check whether any running challenge asks for an 18+ item. Until it can, item challenges are not shown to customers.</p>}
      {!!kept?.length && <div data-kept-back style={{ marginTop: 10, padding: 12, borderRadius: 10, border: '1px solid var(--divider)', fontSize: 13, lineHeight: 1.5, color: 'var(--text-primary)', overflowWrap: 'anywhere' }}><b>Hidden from customers:</b> {kept.map(k => `${k.item} (${k.count} ${k.count === 1 ? 'challenge' : 'challenges'})`).join(', ')}. A challenge cannot ask anyone to buy more alcohol or another 18+ item, or an item Aria cannot find. They earn no points and run out by themselves. If an item is not 18+, correct its strength, 18+ tick or category in Products.</div>}
      {msg && <p style={{ fontSize: 11, color: msg === 'Saved' ? '#7FB897' : '#EF4444', marginTop: 6 }}>{msg === 'Saved' ? '✓ Saved' : msg}</p>}
    </div>
  )
}

// CX-GAME-2 — per-business community level thresholds + perk overrides, and the human-gated bulk
// backfill approval banner. Perks reference the SAME loyalty_reward_rules rows RewardRulesTab
// manages — never a parallel reward-definition concept.
interface LevelThresholdRow { level: number; name: string; min_points: number; perk_reward_rule_id: string | null }
interface CommunityRewardRule { id: string; rule_type: string; points_value: number; threshold_value?: number | null; config?: Record<string, unknown> | null }

function describeCommunityRule(r: CommunityRewardRule): string {
  if (r.rule_type === 'spend_threshold') return `Spend ≥ $${(Number(r.threshold_value) || 0).toFixed(2)} → +${r.points_value} pts`
  if (r.rule_type === 'visit_count') return `Visit #${Math.round(Number(r.threshold_value) || 0)} → +${r.points_value} pts`
  return `+${r.points_value} pts (${r.rule_type})`
}

export function CommunityLevelsSection() {
  const [thresholds, setThresholds] = useState<LevelThresholdRow[]>([])
  const [rules, setRules] = useState<CommunityRewardRule[]>([])
  const [isDefault, setIsDefault] = useState(true)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState('')
  const [warning, setWarning] = useState('')
  const [pending, setPending] = useState<{ id: string; awards_pending: number; identity_count: number } | null>(null)
  const [queueBusy, setQueueBusy] = useState(false)

  async function load() {
    const d = await fetch('/api/dashboard/community/level-config').then(r => r.json()).catch(() => ({}))
    interface RawThreshold { level: number; name: string; min: number; perkRewardRuleId: string | null }
    setThresholds(((d.thresholds ?? []) as RawThreshold[]).map(t => ({ level: t.level, name: t.name, min_points: t.min, perk_reward_rule_id: t.perkRewardRuleId })))
    setRules(d.reward_rules ?? [])
    setIsDefault(d.is_default ?? true)
    const q = await fetch('/api/dashboard/community/backfill-queue').then(r => r.json()).catch(() => ({}))
    setPending(q.pending ?? null)
  }
  useEffect(() => { load() }, [])

  function updateRow(i: number, patch: Partial<LevelThresholdRow>) {
    setThresholds(rs => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  }
  function addRow() {
    const last = thresholds[thresholds.length - 1]
    const nextLevel = (last?.level ?? 0) + 1
    if (nextLevel > 10) return
    setThresholds(rs => [...rs, { level: nextLevel, name: `Level ${nextLevel}`, min_points: (last?.min_points ?? 0) + 500, perk_reward_rule_id: null }])
  }
  function removeRow(i: number) {
    setThresholds(rs => rs.filter((_, j) => j !== i))
  }

  async function save() {
    setSaving(true); setMsg(''); setWarning('')
    const r = await fetch('/api/dashboard/community/level-config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ thresholds }) }).then(r => r.json()).catch(() => ({}))
    setSaving(false)
    if (r.ok) { setMsg('Saved'); setIsDefault(false); if (r.warning) setWarning(r.warning) } else setMsg(r.error || 'Could not save')
    setTimeout(() => setMsg(''), 3000)
  }

  async function resolveBackfill(action: 'approve' | 'reject') {
    setQueueBusy(true)
    const r = await fetch(`/api/dashboard/community/backfill-queue?action=${action}`, { method: 'POST' }).then(r => r.json()).catch(() => ({}))
    setQueueBusy(false)
    if (r.ok) setPending(null)
  }

  const sel = { padding: '8px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(127,184,151,0.2)', color: '#fff', fontSize: 12 } as const

  return (
    <div style={{ padding: 16, borderRadius: 12, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', marginBottom: 12 }}>
      <p style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>🏅 Community levels</p>
      <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginBottom: 12 }}>
        {isDefault ? 'Using the default thresholds (Regular/Local/Insider/VIP/Legend) — edit below to customise.' : 'Custom thresholds for this business.'} Levels derive only from real lifetime points earned.
      </p>

      {pending && (
        <div style={{ padding: '10px 12px', borderRadius: 10, background: 'rgba(232,198,107,0.1)', border: '1px solid rgba(232,198,107,0.3)', marginBottom: 12 }}>
          <p style={{ fontSize: 12, fontWeight: 700, color: '#E8C66B', marginBottom: 4 }}>⚠️ Bulk level-up backfill pending approval</p>
          <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.6)', marginBottom: 8 }}>
            {pending.awards_pending} level-ups across {pending.identity_count} members would be issued on the first run — too many to auto-issue. Review before approving.
          </p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={() => resolveBackfill('approve')} disabled={queueBusy} style={{ padding: '6px 14px', borderRadius: 8, border: 'none', background: '#2D5240', color: '#9AD0B2', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Approve &amp; issue</button>
            <button onClick={() => resolveBackfill('reject')} disabled={queueBusy} style={{ padding: '6px 14px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.2)', background: 'transparent', color: 'rgba(255,255,255,0.7)', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Dismiss</button>
          </div>
        </div>
      )}

      <div style={{ borderRadius: 12, border: '1px solid rgba(255,255,255,0.06)', overflow: 'hidden', marginBottom: 10 }}>
        {thresholds.map((t, i) => (
          <div key={i} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '10px 14px', borderBottom: '1px solid rgba(255,255,255,0.04)', background: 'rgba(255,255,255,0.02)' }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: '#7FB897', width: 20 }}>L{t.level}</span>
            <input value={t.name} onChange={e => updateRow(i, { name: e.target.value })} style={{ ...sel, width: 100 }} placeholder="Name" />
            <input type="number" min={0} value={t.min_points} onChange={e => updateRow(i, { min_points: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} style={{ ...sel, width: 90 }} />
            <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)' }}>pts</span>
            <select value={t.perk_reward_rule_id ?? ''} onChange={e => updateRow(i, { perk_reward_rule_id: e.target.value || null })} style={{ ...sel, flex: 1, minWidth: 140 }}>
              <option value="" style={{ color: '#000' }}>No perk</option>
              {rules.map(r => <option key={r.id} value={r.id} style={{ color: '#000' }}>{describeCommunityRule(r)}</option>)}
            </select>
            <button onClick={() => removeRow(i)} style={{ fontSize: 11, color: '#EF4444', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', padding: 0 }}>Remove</button>
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <button onClick={addRow} disabled={thresholds.length >= 10} style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid rgba(127,184,151,0.3)', background: 'transparent', color: '#7FB897', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>+ Add level</button>
        <button onClick={save} disabled={saving || !thresholds.length} style={{ padding: '8px 14px', borderRadius: 8, border: 'none', background: '#2D5240', color: '#9AD0B2', fontSize: 12, fontWeight: 700, cursor: 'pointer', opacity: saving ? 0.5 : 1 }}>{saving ? 'Saving…' : 'Save'}</button>
        {msg && <span style={{ fontSize: 11, color: msg === 'Saved' ? '#7FB897' : '#EF4444' }}>{msg === 'Saved' ? '✓ Saved' : msg}</span>}
      </div>
      {warning && <p style={{ fontSize: 11, color: '#E8C66B', marginTop: 8 }}>⚠️ {warning}</p>}
    </div>
  )
}

export function CommunityLeaderboardRewardsSection() {
  const [config, setConfig] = useState<{ rank1_reward_rule_id: string | null; rank2_reward_rule_id: string | null; rank3_reward_rule_id: string | null }>({ rank1_reward_rule_id: null, rank2_reward_rule_id: null, rank3_reward_rule_id: null })
  const [rules, setRules] = useState<CommunityRewardRule[]>([])
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState('')

  async function load() {
    const d = await fetch('/api/dashboard/community/leaderboard-config').then(r => r.json()).catch(() => ({}))
    if (d.config) setConfig({ rank1_reward_rule_id: d.config.rank1_reward_rule_id, rank2_reward_rule_id: d.config.rank2_reward_rule_id, rank3_reward_rule_id: d.config.rank3_reward_rule_id })
    setRules(d.reward_rules ?? [])
  }
  useEffect(() => { load() }, [])

  async function save() {
    setSaving(true); setMsg('')
    const r = await fetch('/api/dashboard/community/leaderboard-config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(config) }).then(r => r.json()).catch(() => ({}))
    setSaving(false)
    setMsg(r.ok ? 'Saved' : (r.error || 'Could not save'))
    setTimeout(() => setMsg(''), 2200)
  }

  const sel = { padding: '8px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(127,184,151,0.2)', color: '#fff', fontSize: 12, minWidth: 160 } as const
  const ranks: Array<{ key: 'rank1_reward_rule_id' | 'rank2_reward_rule_id' | 'rank3_reward_rule_id'; label: string }> = [
    { key: 'rank1_reward_rule_id', label: '🥇 1st place' },
    { key: 'rank2_reward_rule_id', label: '🥈 2nd place' },
    { key: 'rank3_reward_rule_id', label: '🥉 3rd place' },
  ]

  return (
    <div style={{ padding: 16, borderRadius: 12, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}>
      <p style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>🏆 Weekly leaderboard rewards</p>
      <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginBottom: 12 }}>
        Optional — off by default. When set, the top 3 on the 7-day community leaderboard are rewarded automatically every Monday.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
        {ranks.map(rk => (
          <div key={rk.key} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 12, width: 90 }}>{rk.label}</span>
            <select value={config[rk.key] ?? ''} onChange={e => setConfig(c => ({ ...c, [rk.key]: e.target.value || null }))} style={sel}>
              <option value="" style={{ color: '#000' }}>No reward</option>
              {rules.map(r => <option key={r.id} value={r.id} style={{ color: '#000' }}>{describeCommunityRule(r)}</option>)}
            </select>
          </div>
        ))}
      </div>
      <button onClick={save} disabled={saving} style={{ padding: '8px 14px', borderRadius: 8, border: 'none', background: '#2D5240', color: '#9AD0B2', fontSize: 12, fontWeight: 700, cursor: 'pointer', opacity: saving ? 0.5 : 1 }}>{saving ? 'Saving…' : 'Save'}</button>
      {msg && <span style={{ fontSize: 11, marginLeft: 10, color: msg === 'Saved' ? '#7FB897' : '#EF4444' }}>{msg === 'Saved' ? '✓ Saved' : msg}</span>}
    </div>
  )
}
