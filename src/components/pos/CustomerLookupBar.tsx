'use client'
import { useState, useRef, useCallback, useEffect } from 'react'
import { heldAtTill } from '@/lib/loyalty/held'
import { currentTillPerson } from '@/lib/pos/till-user'
import { affordable, type PointReward, paysFor, type RewardItems } from '@/lib/loyalty/point-rewards'

export interface LoyaltyCustomer {
  id: string
  name: string
  phone: string | null
  email: string | null
  points_balance: number
  stamps_count: number
  total_spent: number
  visit_count: number
  last_visit_at: string | null
  tags: string[]
  loyalty_tier?: string | null
  preload_balance?: number
  stamp_reward_ready?: boolean
}

export interface PendingRedemption {
  rule_id: string | null
  type: 'points' | 'stamp'
  points_delta: number
  stamps_delta: number
  reward_redeemed: string | null
  discount_dollars: number
  /** The item a point reward takes off the bill. The amount is worked out from the cart, not here. */
  product_id?: string | null
  /** Everything it pays for: any one of these comes off (POS-1). */
  items?: RewardItems | null
}

interface LoyaltyConfig {
  program_type: string
  points_per_dollar: number
  stamps_to_reward: number
  stamp_reward_text: string
  point_value_cents: number
  /** Rewards bought with points, from /api/pos/loyalty/config. */
  rewards?: PointReward[]
  /** What a full stamp card pays for. null = the owner has not said. */
  stamp_items?: RewardItems | null
  /** Members whose points are on hold for the owner to look at. They still earn. */
  held?: string[]
}

interface HereNowEntry {
  id: string
  customer_id: string | null
  loyalty_identity_id: string | null
  name: string
  points_balance: number
  stamps_count: number
  loyalty_tier: string | null
  expires_in_seconds: number
}

interface Props {
  onSelect: (customer: LoyaltyCustomer | null) => void
  selected: LoyaltyCustomer | null
  loyaltyConfig?: LoyaltyConfig | null
  cartTotal?: number
  outletId?: string | null
  onRedeem?: (redemption: PendingRedemption) => void
  pendingRedemption?: PendingRedemption | null
  onClearRedemption?: () => void
  /** Dollars the picked reward takes off right now. 0 = its item is not in the cart. */
  rewardOff?: number
  rewardItemName?: string | null
  onCheckinConsumed?: (checkinId: string) => void
}

// Keyboard-wedge scanner: 10 digits arrive in < 150 ms → auto-submit
const WEDGE_THRESHOLD_MS = 150

export default function CustomerLookupBar({
  onSelect, selected, loyaltyConfig, cartTotal = 0,
  outletId, onRedeem, pendingRedemption, onClearRedemption, onCheckinConsumed, rewardOff = 0, rewardItemName = null,
}: Props) {
  const [query,        setQuery]        = useState('')
  const [results,      setResults]      = useState<LoyaltyCustomer[]>([])
  const [open,         setOpen]         = useState(false)
  const [loading,      setLoading]      = useState(false)
  const [scanLoading,  setScanLoading]  = useState(false)
  const [scanError,    setScanError]    = useState<string | null>(null)
  const [showNewForm,  setShowNewForm]  = useState(false)
  const [newForm,      setNewForm]      = useState({ name: '', phone: '', email: '' })
  const [saving,       setSaving]       = useState(false)
  const [hereNow,      setHereNow]      = useState<HereNowEntry[]>([])
  const [showHereNow,  setShowHereNow]  = useState(false)
  const inputRef   = useRef<HTMLInputElement>(null)
  const debounce   = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hereNowRef = useRef<ReturnType<typeof setInterval> | null>(null)
  // Keyboard-wedge detection
  const wedgeStart  = useRef<number | null>(null)
  const wedgeBuffer = useRef('')

  const search = useCallback(async (q: string) => {
    if (q.length < 2) { setResults([]); return }
    setLoading(true)
    const res = await fetch('/api/pos/customers/lookup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: q }),
    }).then(r => r.json()).catch(() => ({ customers: [] }))
    setResults(res.customers ?? [])
    setLoading(false)
  }, [])

  const resolveCode = useCallback(async (code: string) => {
    setScanLoading(true)
    setScanError(null)
    try {
      const res = await fetch('/api/pos/loyalty/scan-lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      }).then(r => r.json())

      if (!res.found) {
        setScanError(res.reason === 'identity_not_found' ? 'Card not recognised' : 'Not a member at this business')
        setScanLoading(false)
        return
      }

      onSelect({
        id: res.customer_id,
        name: res.name ?? 'Member',
        phone: null,
        email: null,
        points_balance: res.points_balance ?? 0,
        stamps_count: res.stamps_count ?? 0,
        total_spent: res.total_spent ?? 0,
        visit_count: res.visit_count ?? 0,
        last_visit_at: null,
        tags: [],
        loyalty_tier: res.loyalty_tier ?? null,
        preload_balance: res.preload_balance ?? 0,
        stamp_reward_ready: res.stamp_reward_ready ?? false,
      })
      setQuery('')
      setScanError(null)
    } catch {
      setScanError('Lookup failed — try again')
    }
    setScanLoading(false)
  }, [onSelect])

  function handleChange(val: string) {
    setQuery(val)
    setScanError(null)
    setOpen(true)

    const isAllDigit = /^\d+$/.test(val)
    if (isAllDigit) {
      if (wedgeStart.current === null) wedgeStart.current = Date.now()
      wedgeBuffer.current = val
      if (val.length === 10) {
        const elapsed = Date.now() - (wedgeStart.current ?? Date.now())
        wedgeStart.current = null
        wedgeBuffer.current = ''
        if (elapsed < WEDGE_THRESHOLD_MS) {
          setQuery('')
          resolveCode(val)
          return
        }
      }
    } else {
      wedgeStart.current = null
      wedgeBuffer.current = ''
    }

    if (debounce.current) clearTimeout(debounce.current)
    debounce.current = setTimeout(() => search(val), 250)
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      const v = query.trim()
      if (/^\d{10}$/.test(v)) {
        setQuery('')
        resolveCode(v)
        e.preventDefault()
      }
    }
  }

  function pick(c: LoyaltyCustomer) {
    onSelect(c)
    setQuery('')
    setResults([])
    setOpen(false)
    setScanError(null)
  }

  function clear() {
    onSelect(null)
    setQuery('')
    setResults([])
    setOpen(false)
    setScanError(null)
    if (onClearRedemption) onClearRedemption()
  }

  async function saveNew() {
    if (!newForm.name.trim()) return
    setSaving(true)
    const res = await fetch('/api/pos/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newForm.name, phone: newForm.phone || null, email: newForm.email || null, at_till: true, till_person: currentTillPerson() }),
    }).then(r => r.json()).catch(() => ({}))
    setSaving(false)
    if (res.customer) {
      pick(res.customer as LoyaltyCustomer)
      setShowNewForm(false)
      setNewForm({ name: '', phone: '', email: '' })
    }
  }

  // Poll "Here now" — check-ins from counter QR scans
  const pollHereNow = useCallback(async () => {
    try {
      const qs = outletId ? ('?outlet_id=' + outletId) : ''
      const res = await fetch('/api/pos/loyalty/checkins' + qs).then(r => r.json()).catch(() => ({ checkins: [] }))
      const list = (res.checkins ?? []) as HereNowEntry[]
      setHereNow(list)
      if (list.length > 0 && !selected) setShowHereNow(true)
    } catch { /* silent */ }
  }, [outletId, selected])

  useEffect(() => {
    pollHereNow()
    hereNowRef.current = setInterval(pollHereNow, 20000)
    return () => { if (hereNowRef.current) clearInterval(hereNowRef.current) }
  }, [pollHereNow])

  async function attachFromCheckin(entry: HereNowEntry) {
    if (!entry.customer_id) return
    // Consume the check-in
    await fetch('/api/pos/loyalty/checkins', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ checkin_id: entry.id }),
    }).catch(() => {})
    if (onCheckinConsumed) onCheckinConsumed(entry.id)
    setHereNow(h => h.filter(x => x.id !== entry.id))
    setShowHereNow(false)
    // LOYALTY-FINISH — this used to hand-build the onSelect payload with
    // hardcoded total_spent:0/visit_count:0/preload_balance:0/
    // stamp_reward_ready:false instead of actually calling the resolver (the
    // comment here always said "via scan-lookup" but never did) — a customer
    // attached via counter-QR checkin showed zero preload balance and no
    // reward chips even when they had real ones. resolveCode expects the
    // loyalty_identity UUID, not pos_customers.id, hence loyalty_identity_id.
    if (entry.loyalty_identity_id) {
      await resolveCode(entry.loyalty_identity_id)
    } else {
      // Fallback for any pre-fix check-in row that predates loyalty_identity_id
      // being returned — degrade to the partial data rather than attach nothing.
      onSelect({
        id: entry.customer_id,
        name: entry.name,
        phone: null,
        email: null,
        points_balance: entry.points_balance,
        stamps_count: entry.stamps_count,
        total_spent: 0,
        visit_count: 0,
        last_visit_at: null,
        tags: [],
        loyalty_tier: entry.loyalty_tier,
        preload_balance: 0,
        stamp_reward_ready: false,
      })
    }
  }

  // TILL-FIX-1 P2 — what this customer's points pay for, however they were attached. The price is the
  // rule's own (it used to be read from a column that is 0 on every reward).
  // The till keeps only the stamp count, not the lookup's own flag, so the button never showed (POS-1).
  const onHold = !!selected && heldAtTill(loyaltyConfig, selected.id)
  const stampReady = !onHold && !!selected && !!loyaltyConfig && (selected.stamp_reward_ready || (selected.stamps_count ?? 0) >= (loyaltyConfig.stamps_to_reward || Infinity))
  const redeemRules = selected && !onHold ? affordable(loyaltyConfig?.rewards ?? [], selected.points_balance ?? 0) : []
  function handleRedeem(rule: PointReward) {
    if (!onRedeem || !paysFor(rule.items)) return
    onRedeem({
      rule_id: rule.id,
      type: 'points',
      points_delta: -rule.cost,
      stamps_delta: 0,
      reward_redeemed: rule.label,
      discount_dollars: 0,
      product_id: rule.product_id,
      items: rule.items,
    })
  }

  // Redeem stamp reward
  function handleStampRedeem() {
    if (!onRedeem || !loyaltyConfig) return
    onRedeem({
      rule_id: null,
      type: 'stamp',
      points_delta: 0,
      stamps_delta: -(loyaltyConfig.stamps_to_reward ?? 10),
      reward_redeemed: loyaltyConfig.stamp_reward_text ?? 'Free item',
      discount_dollars: 0,
      items: loyaltyConfig.stamp_items ?? null,
    })
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault()
        inputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const cfg = loyaltyConfig
  const programType  = cfg?.program_type ?? 'points'
  const showPoints   = ['points', 'both'].includes(programType)
  const showStamps   = ['stamps', 'both'].includes(programType)
  const earnPreview  = cfg && cartTotal > 0 && programType !== 'off'
    ? Math.floor(cartTotal * (cfg.points_per_dollar ?? 1))
    : 0
  const stampsToNext = selected && cfg && showStamps
    ? Math.max(0, (cfg.stamps_to_reward ?? 10) - (selected.stamps_count ?? 0))
    : null

  const iS: React.CSSProperties = {
    background: 'var(--bg-base)', border: '1px solid var(--divider)', borderRadius: 8,
    padding: '6px 10px', fontSize: 12, color: 'var(--text-primary)', outline: 'none',
    fontFamily: 'inherit', width: '100%', boxSizing: 'border-box',
  }

  return (
    <div style={{ padding: '8px 12px', borderBottom: '1px solid var(--divider)', background: 'var(--bg-surface)' }}>
      {/* ── Here Now badge (counter QR check-ins) ── */}
      {!selected && hereNow.length > 0 && (
        <div style={{ marginBottom: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
            <span style={{ fontSize: 10, fontWeight: 700, color: '#00B140', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              ● Here now ({hereNow.length})
            </span>
            <button
              onClick={() => setShowHereNow(s => !s)}
              style={{ fontSize: 10, color: 'var(--text-tertiary)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
            >
              {showHereNow ? 'hide' : 'show'}
            </button>
          </div>
          {showHereNow && hereNow.map(entry => (
            <button
              key={entry.id}
              onClick={() => void attachFromCheckin(entry)}
              style={{
                width: '100%', display: 'flex', alignItems: 'center', gap: 8,
                padding: '7px 10px', background: 'rgba(0,177,64,0.08)',
                border: '1px solid rgba(0,177,64,0.2)', borderRadius: 8, marginBottom: 4,
                cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left',
              }}
            >
              <span style={{ fontSize: 13 }}>👋</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)' }}>{entry.name}</div>
                <div style={{ fontSize: 10, color: 'var(--text-tertiary)' }}>
                  {entry.points_balance > 0 ? entry.points_balance + ' pts · ' : ''}
                  expires in {Math.ceil(entry.expires_in_seconds / 60)}m
                </div>
              </div>
              <span style={{ fontSize: 11, color: '#00B140', fontWeight: 700 }}>Attach →</span>
            </button>
          ))}
        </div>
      )}

      {selected ? (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{
              width: 28, height: 28, borderRadius: '50%', background: 'rgba(139,92,246,0.15)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, flexShrink: 0,
            }}>
              {selected.name.charAt(0).toUpperCase()}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {selected.name}
                {selected.loyalty_tier && (
                  <span style={{ fontWeight: 400, color: '#C9A37A', marginLeft: 6, fontSize: 10 }}>{selected.loyalty_tier}</span>
                )}
                {selected.phone && <span style={{ fontWeight: 400, color: 'var(--text-tertiary)', marginLeft: 6 }}>{selected.phone}</span>}
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: 2, flexWrap: 'wrap' }}>
                {cfg && programType !== 'off' && (
                  <>
                    {showPoints && (
                      <span style={{ fontSize: 10, color: '#8B5CF6', fontWeight: 700 }}>
                        {selected.points_balance ?? 0} pts
                      </span>
                    )}
                    {showStamps && (
                      <span style={{ fontSize: 10, color: '#F59E0B', fontWeight: 700 }}>
                        {selected.stamps_count ?? 0}/{cfg.stamps_to_reward} ☕
                        {stampsToNext === 0
                          ? ' — FREE ' + (cfg.stamp_reward_text ?? 'item') + '!'
                          : stampsToNext === 1 ? ' — 1 more!' : ''}
                      </span>
                    )}
                    {(selected.preload_balance ?? 0) > 0 && (
                      <span style={{ fontSize: 10, color: '#0EA5E9', fontWeight: 700 }}>
                        {'$' + (selected.preload_balance ?? 0).toFixed(2) + ' store credit'}
                      </span>
                    )}
                    {earnPreview > 0 && (
                      <span style={{ fontSize: 10, color: '#7FB897' }}>+{earnPreview} pts this sale</span>
                    )}
                  </>
                )}
              </div>
            </div>
            <button onClick={clear} style={{ background: 'none', border: 'none', color: 'var(--text-tertiary)', cursor: 'pointer', fontSize: 16, padding: '0 2px', lineHeight: 1 }}>×</button>
          </div>

          {/* ── Redeemable reward chips ── */}
          {onHold && <div role="status" style={{ fontSize: 14, padding: '6px 0', color: 'var(--text-secondary)' }}>Points on hold. The owner can release them under Loyalty.</div>}
          {!pendingRedemption && (redeemRules.length > 0 || stampReady) && (
            <div style={{ marginTop: 7, display: 'flex', flexWrap: 'wrap', gap: 5 }}>
              {stampReady && cfg && showStamps && (
                <button
                  onClick={handleStampRedeem}
                  title={paysFor(cfg.stamp_items) ? undefined : 'No item is set for this reward, so nothing comes off the bill by itself. Set it in Loyalty, Rewards.'}
                  style={{
                    minHeight: 44,
                    padding: '4px 10px', borderRadius: 999,
                    background: 'rgba(245,158,11,0.15)', border: '1px solid rgba(245,158,11,0.4)',
                    color: '#F59E0B', fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
                  }}
                >
                  🎁 Redeem: {cfg.stamp_reward_text}{paysFor(cfg.stamp_items) ? '' : ' · no item set'}
                </button>
              )}
              {redeemRules.map(rule => (
                <button
                  key={rule.id}
                  onClick={() => handleRedeem(rule)}
                  disabled={!paysFor(rule.items)}
                  title={paysFor(rule.items) ? undefined : 'No item is linked to this reward, so the till cannot take it off the bill.'}
                  style={{
                    minHeight: 44, opacity: paysFor(rule.items) ? 1 : 0.5,
                    padding: '4px 10px', borderRadius: 999,
                    background: 'rgba(139,92,246,0.12)', border: '1px solid rgba(139,92,246,0.35)',
                    color: '#8B5CF6', fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
                  }}
                >
                  {'🏆 ' + rule.label + ' (−' + rule.cost + ' pts)' + (paysFor(rule.items) ? '' : ' · no item set')}
                </button>
              ))}
            </div>
          )}

          {/* ── Active redemption chip ── */}
          {pendingRedemption && (
            <div style={{ marginTop: 7, display: 'flex', alignItems: 'center', gap: 6 }}>
              <div style={{
                flex: 1, padding: '4px 10px', borderRadius: 999,
                background: 'rgba(0,177,64,0.12)', border: '1px solid rgba(0,177,64,0.35)',
                color: '#00B140', fontSize: 11, fontWeight: 700,
              }}>
                ✓ {pendingRedemption.reward_redeemed ?? 'Reward'}
                {paysFor(pendingRedemption.items) && !(rewardOff > 0)
                  ? ': add ' + (rewardItemName ?? 'the item') + ' to the order. Nothing is used until then.'
                  : (rewardOff || pendingRedemption.discount_dollars) > 0
                    ? ' (−$' + (rewardOff || pendingRedemption.discount_dollars).toFixed(2) + ') · ' + (pendingRedemption.stamps_delta ? Math.abs(pendingRedemption.stamps_delta) + ' stamps' : Math.abs(pendingRedemption.points_delta) + ' pts') + ' on completion'
                    : ' · ' + (pendingRedemption.stamps_delta ? Math.abs(pendingRedemption.stamps_delta) + ' stamps' : Math.abs(pendingRedemption.points_delta) + ' pts') + ' on completion'}
              </div>
              {onClearRedemption && (
                <button
                  onClick={onClearRedemption}
                  style={{ background: 'none', border: 'none', color: 'var(--text-tertiary)', cursor: 'pointer', fontSize: 14, padding: '0 2px' }}
                >×</button>
              )}
            </div>
          )}
        </div>
      ) : showNewForm ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', gap: 6 }}>
            <input style={iS} placeholder="Name *" value={newForm.name} onChange={e => setNewForm(f => ({ ...f, name: e.target.value }))} autoFocus />
            <input style={{ ...iS, width: '50%' }} placeholder="Phone" value={newForm.phone} onChange={e => setNewForm(f => ({ ...f, phone: e.target.value }))} />
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <input style={iS} placeholder="Email (optional)" value={newForm.email} onChange={e => setNewForm(f => ({ ...f, email: e.target.value }))} />
            <button onClick={saveNew} disabled={saving || !newForm.name.trim()} style={{ padding: '6px 12px', borderRadius: 7, border: 'none', background: 'var(--violet)', color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0, opacity: saving ? 0.6 : 1 }}>
              {saving ? '…' : 'Save'}
            </button>
            <button onClick={() => setShowNewForm(false)} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid var(--divider)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 11, cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0 }}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div style={{ position: 'relative' }}>
          <div style={{ display: 'flex', gap: 6 }}>
            <div style={{ flex: 1, position: 'relative' }}>
              <input
                ref={inputRef}
                value={query}
                onChange={e => handleChange(e.target.value)}
                onKeyDown={handleKeyDown}
                onFocus={() => query.length >= 2 && setOpen(true)}
                onBlur={() => setTimeout(() => setOpen(false), 150)}
                placeholder={scanLoading ? 'Looking up…' : '🔍 Name, phone or scan loyalty code…'}
                disabled={scanLoading}
                style={{ ...iS, opacity: scanLoading ? 0.6 : 1 }}
              />
              {(loading || scanLoading) && (
                <span style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', fontSize: 10, color: 'var(--text-tertiary)' }}>…</span>
              )}
            </div>
            <button onClick={() => setShowNewForm(true)} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid var(--divider)', background: 'var(--bg-elevated)', color: 'var(--text-secondary)', fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0, whiteSpace: 'nowrap' }}>
              + New
            </button>
          </div>

          {scanError && (
            <div style={{ marginTop: 4, fontSize: 11, color: '#EF4444', fontWeight: 600 }}>
              {scanError}
            </div>
          )}

          {open && results.length > 0 && (
            <div style={{
              position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 200, marginTop: 4,
              background: 'var(--bg-surface)', border: '1px solid var(--divider)', borderRadius: 10,
              boxShadow: '0 8px 24px rgba(0,0,0,0.3)', overflow: 'hidden',
            }}>
              {results.map(c => (
                <button key={c.id} onClick={() => pick(c)} style={{
                  width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px',
                  background: 'none', border: 'none', borderBottom: '1px solid var(--divider)',
                  cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left',
                }}>
                  <div style={{ width: 28, height: 28, borderRadius: '50%', background: 'rgba(139,92,246,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, flexShrink: 0 }}>
                    {c.name.charAt(0).toUpperCase()}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)' }}>{c.name}</div>
                    <div style={{ fontSize: 10, color: 'var(--text-tertiary)' }}>{c.phone ?? c.email ?? ''}</div>
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    {(c.points_balance ?? 0) > 0 && (
                      <div style={{ fontSize: 10, color: '#8B5CF6', fontWeight: 700 }}>{c.points_balance} pts</div>
                    )}
                    {c.visit_count > 0 && (
                      <div style={{ fontSize: 9, color: 'var(--text-tertiary)' }}>{c.visit_count} visits</div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}