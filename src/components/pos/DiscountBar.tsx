'use client'
import { useState, useEffect, useCallback, useRef } from 'react'
import type { CartItem as EngineCartItem, AppliedDiscount } from '@/lib/pos/discount-engine'
import { decideManualApply, syncPromotions, withJustPut } from '@/lib/pos/manual-discount-policy'

export interface DiscountBarCartItem {
  product_id: string
  product_name: string
  category_id: string | null
  qty: number
  unit_price: number
  /** M107 — at a customer, group or member price: promotions leave it alone. */
  alone?: boolean
}

interface Props {
  cart: DiscountBarCartItem[]
  /** Who the sale is for: promotions for a group need it. It was read from a place nothing wrote to, so they never came off. */
  customerId?: string | null
  appliedDiscounts: AppliedDiscount[]
  onApply: (discount: AppliedDiscount) => void
  onRemove: (promotionId: string) => void
  manualDiscountAmount: number
  onManualDiscount: (amount: number, reason: string) => void
  businessType?: string
  /** Marks the bar where it is new, so the replay tool can tell it from what was there. */
  outsideFood?: boolean
  /** Promotions staff took off this sale. The till owns it and empties it with the cart. */
  takenOff?: Set<string>
}

function toEngineCart(cart: DiscountBarCartItem[]): EngineCartItem[] {
  return cart.filter(i => !i.alone).map(i => ({
    product_id: i.product_id,
    product_name: i.product_name,
    category_id: i.category_id,
    quantity: i.qty,
    unit_price: i.unit_price,
    line_total: i.unit_price * i.qty,
  }))
}

const REASONS = ['Staff discount', 'Manager override', 'Customer complaint', 'Damaged goods', 'Promotional', 'Other']

export default function DiscountBar({ cart, customerId, appliedDiscounts, onApply, onRemove, manualDiscountAmount, onManualDiscount, businessType, outsideFood, takenOff: given }: Props) {
  const own = useRef(new Set<string>())
  const takenOff = given ?? own.current
  const [autoDiscounts, setAutoDiscounts]   = useState<AppliedDiscount[]>([])
  const [manualDiscounts, setManualDiscounts] = useState<AppliedDiscount[]>([])
  // PROMO-EXCLUSIVE-UI-1 — one line near the total, never a modal: a modal in a queue gets
  // dismissed unread. Cleared whenever the cashier changes the applied set.
  const [notice, setNotice] = useState('')
  const [showPicker,  setShowPicker]  = useState(false)
  const [pickerMode,  setPickerMode]  = useState<'pct' | 'amt' | 'promo' | 'code'>('pct')
  const [inputVal,    setInputVal]    = useState('')
  const [codeInput,   setCodeInput]   = useState('')
  const [reason,      setReason]      = useState(REASONS[0])
  const [loading,     setLoading]     = useState(false)
  const [error,       setError]       = useState('')

  void businessType // all industries get discounts

  const asked = useRef(0)
  const justPut = useRef<AppliedDiscount[]>([])
  const [answer, setAnswer] = useState<{ auto?: AppliedDiscount[]; manual?: AppliedDiscount[]; coupons?: AppliedDiscount[] } | null>(null)
  const fetchAuto = useCallback(async () => {
    const mine = ++asked.current // an older cart's answer must not land on this one
    if (!cart.length) { setAutoDiscounts([]); setManualDiscounts([]); return }
    if (cart.every(i => i.alone)) { setAutoDiscounts([]); setManualDiscounts([]); setAnswer({ auto: [], manual: [], coupons: [] }); return }
    try {
      const res = await fetch('/api/pos/promotions/applicable', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cart: toEngineCart(cart), customer_id: customerId ?? null }),
      })
      const d = await res.json()
      if (mine !== asked.current || !res.ok) return
      setAnswer(d)
      setAutoDiscounts(d.auto ?? [])
      setManualDiscounts(d.manual ?? [])
    } catch { /* silent */ }
  }, [cart.map(i => `${i.product_id}:${i.qty}:${i.unit_price}${i.alone ? ':a' : ''}`).join(','), customerId])

  useEffect(() => { fetchAuto() }, [fetchAuto])

  // Auto-apply detections when they appear; POS-1 — and take off or re-price what the cart no longer earns.
  useEffect(() => {
    if (!answer) return
    const { remove, put } = syncPromotions(withJustPut(appliedDiscounts, justPut.current), answer, takenOff)
    remove.forEach(onRemove)
    put.forEach(onApply)
    justPut.current = put
  }, [answer]) // eslint-disable-line react-hooks/exhaustive-deps

  // No gate — all industries get discounts

  // One taken off by hand can be put back from the list.
  const offered = [...manualDiscounts, ...autoDiscounts.filter(d => takenOff.has(d.promotion_id))]

  const totalOff = appliedDiscounts.reduce((s, d) => s + d.amount_off, 0) + manualDiscountAmount

  async function applyCode() {
    if (!codeInput.trim()) return
    setLoading(true); setError('')
    const res = await fetch('/api/pos/promotions/apply-code', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: codeInput.trim(), cart: toEngineCart(cart) }),
    })
    const d = await res.json()
    if (!d.valid || !d.discount) { setError(d.error ?? 'Invalid code'); setLoading(false); return }
    takenOff.delete(d.discount.promotion_id)
    onApply(d.discount)
    setCodeInput(''); setShowPicker(false); setLoading(false)
  }

  function applyManual() {
    const val = parseFloat(inputVal)
    if (!val || val <= 0) return
    const cartTotal = cart.reduce((s, i) => s + i.unit_price * i.qty, 0)
    const amountOff = pickerMode === 'pct'
      ? parseFloat((cartTotal * val / 100).toFixed(2))
      : parseFloat(Math.min(val, cartTotal).toFixed(2))
    if (amountOff <= 0) return
    onManualDiscount(amountOff, reason)
    setInputVal(''); setShowPicker(false)
  }

  // PROMO-EXCLUSIVE-UI-1 — stacks_with_others is the OWNER'S SAFETY SWITCH and it defaults to off.
  // PROMO-STACK-1 made it real on the auto path; on this path it did nothing — every eligible promo
  // got a button and clicking two exclusives applied both.
  //
  // Enforcement lives HERE, not in the engine, on purpose: on the manual path the cashier is the one
  // choosing, so the engine must keep returning every eligible option. Resolving it engine-side would
  // silently take that choice away (see the note in discount-engine.test.ts).
  //
  // Option B of the three considered: show everything, mark the exclusive ones, and SAY what happened.
  // Not hiding buttons (a cashier who cannot see an option cannot explain it to a customer, and a
  // vanishing button reads as a bug) and not warn-then-allow (that is today's behaviour with a label).
  // PROMO-EXCLUSIVE-UI-1 — decision lives in decideManualApply() so the money rule is unit-tested.
  // Option B of three: show every eligible promo, MARK the exclusive ones, and say what happened.
  // Not hiding buttons (a cashier who cannot see an option cannot explain it to a customer, and a
  // vanishing button reads as a bug) and not warn-then-allow (that is today's behaviour with a
  // label on it, and the flag would still mean nothing).
  function applyPromo(d: AppliedDiscount) {
    justPut.current = []
    takenOff.delete(d.promotion_id)
    const decision = decideManualApply(appliedDiscounts, d)
    if (decision.action === 'refuse') {
      setNotice(decision.notice)     // button stays visible and clickable; the refusal IS the response
      return
    }
    if (decision.action === 'replace') {
      for (const id of decision.removeIds) onRemove(id)
      onApply(d)
      setNotice(decision.notice)
      setShowPicker(false)
      return
    }
    setNotice('')
    onApply(d)
    setShowPicker(false)
  }

  return (
    <div data-promos={outsideFood ? '' : undefined} style={{ padding: '8px 12px', borderBottom: '1px solid var(--divider)', background: 'var(--bg-surface)' }}>
      {/* Applied chips */}
      {(appliedDiscounts.length > 0 || manualDiscountAmount > 0) && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 6 }}>
          {appliedDiscounts.map(d => (
            <span key={d.promotion_id} style={{
              display: 'inline-flex', alignItems: 'center', gap: 4,
              fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 99,
              background: 'rgba(127,184,151,0.12)', color: '#7FB897', border: '1px solid rgba(127,184,151,0.25)',
            }}>
              {d.promotion_name} −A${d.amount_off.toFixed(2)}
              <button aria-label={'Take off ' + d.promotion_name} onClick={() => { setNotice(''); if (!d.promotion_id.startsWith('loyalty-redeem-')) takenOff.add(d.promotion_id); justPut.current = []; onRemove(d.promotion_id) }} style={{ background: 'none', border: 'none', color: '#7FB897', cursor: 'pointer', fontSize: 13, padding: 0, lineHeight: 1 }}>×</button>
            </span>
          ))}
          {notice && (
            <div style={{ flexBasis: '100%', fontSize: 11, color: 'var(--text-secondary)', marginTop: 4 }}>
              {notice}
            </div>
          )}
          {manualDiscountAmount > 0 && (
            <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 99, background: 'rgba(245,158,11,0.1)', color: '#F59E0B', border: '1px solid rgba(245,158,11,0.2)' }}>
              Manual −A${manualDiscountAmount.toFixed(2)}
            </span>
          )}
        </div>
      )}

      {/* Total savings row */}
      {totalOff > 0 && (
        <div style={{ fontSize: 11, color: '#7FB897', fontWeight: 600, marginBottom: 6 }}>
          Total savings: A${totalOff.toFixed(2)}
        </div>
      )}

      {/* Add discount button */}
      {!showPicker ? (
        <button onClick={() => setShowPicker(true)} style={{
          fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)',
          background: 'none', border: '1px dashed var(--divider)', borderRadius: 7,
          padding: '4px 10px', cursor: 'pointer', fontFamily: 'inherit',
        }}>+ Add discount</button>
      ) : (
        <div style={{ background: 'var(--bg-elevated)', borderRadius: 10, padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {/* Mode tabs */}
          <div style={{ display: 'flex', gap: 4 }}>
            {([['pct', '% Off'], ['amt', '$ Off'], ['promo', 'Promo'], ['code', 'Code']] as const).map(([mode, label]) => (
              <button key={mode} onClick={() => { setPickerMode(mode); setError('') }}
                style={{ padding: '4px 10px', borderRadius: 6, fontSize: 11, fontWeight: 700, border: 'none', cursor: 'pointer', fontFamily: 'inherit',
                  background: pickerMode === mode ? 'var(--violet)' : 'transparent',
                  color: pickerMode === mode ? '#fff' : 'var(--text-secondary)' }}>
                {label}
              </button>
            ))}
          </div>

          {(pickerMode === 'pct' || pickerMode === 'amt') && (
            <>
              <div style={{ display: 'flex', gap: 6 }}>
                <input autoFocus value={inputVal} onChange={e => setInputVal(e.target.value)}
                  placeholder={pickerMode === 'pct' ? 'e.g. 10' : 'e.g. 5.00'}
                  style={{ flex: 1, padding: '6px 10px', borderRadius: 7, border: '1px solid var(--divider)', background: 'var(--bg-base)', color: 'var(--text-primary)', fontSize: 12, fontFamily: 'inherit', outline: 'none' }} />
                <select value={reason} onChange={e => setReason(e.target.value)}
                  style={{ flex: 1, padding: '6px 8px', borderRadius: 7, border: '1px solid var(--divider)', background: 'var(--bg-base)', color: 'var(--text-primary)', fontSize: 11, fontFamily: 'inherit', outline: 'none' }}>
                  {REASONS.map(r => <option key={r}>{r}</option>)}
                </select>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button onClick={applyManual} disabled={!inputVal} style={{ flex: 1, padding: '6px 0', borderRadius: 7, border: 'none', background: 'var(--violet)', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', opacity: !inputVal ? 0.5 : 1 }}>
                  Apply
                </button>
                <button onClick={() => setShowPicker(false)} style={{ padding: '6px 12px', borderRadius: 7, border: '1px solid var(--divider)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' }}>
                  Cancel
                </button>
              </div>
            </>
          )}

          {pickerMode === 'promo' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {offered.length === 0 ? (
                <p style={{ fontSize: 12, color: 'var(--text-tertiary)', textAlign: 'center', padding: '8px 0' }}>No applicable promotions for current cart.</p>
              ) : offered.map(d => (
                <button key={d.promotion_id} onClick={() => applyPromo(d)}
                  style={{ textAlign: 'left', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--divider)', background: 'var(--bg-base)', cursor: 'pointer', fontFamily: 'inherit' }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)' }}>
                    {d.promotion_name}
                    {!d.stacks_with_others && (
                      <span style={{ marginLeft: 6, fontSize: 10, fontWeight: 700, padding: '1px 5px', borderRadius: 4, border: '1px solid var(--divider)', color: 'var(--text-secondary)' }}>Exclusive</span>
                    )}
                  </div>
                  <div style={{ fontSize: 11, color: '#7FB897' }}>−A${d.amount_off.toFixed(2)} · {d.description}</div>
                </button>
              ))}
              <button onClick={() => setShowPicker(false)} style={{ marginTop: 4, padding: '5px 0', borderRadius: 7, border: '1px solid var(--divider)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 11, cursor: 'pointer', fontFamily: 'inherit' }}>
                Cancel
              </button>
            </div>
          )}

          {pickerMode === 'code' && (
            <>
              <div style={{ display: 'flex', gap: 6 }}>
                <input autoFocus value={codeInput} onChange={e => setCodeInput(e.target.value.toUpperCase())}
                  placeholder="Enter coupon code"
                  onKeyDown={e => e.key === 'Enter' && applyCode()}
                  style={{ flex: 1, padding: '6px 10px', borderRadius: 7, border: '1px solid var(--divider)', background: 'var(--bg-base)', color: 'var(--text-primary)', fontSize: 12, fontFamily: 'inherit', outline: 'none', textTransform: 'uppercase' as const }} />
              </div>
              {error && <p style={{ fontSize: 11, color: 'var(--destructive)', margin: 0 }}>{error}</p>}
              <div style={{ display: 'flex', gap: 6 }}>
                <button onClick={applyCode} disabled={loading || !codeInput.trim()} style={{ flex: 1, padding: '6px 0', borderRadius: 7, border: 'none', background: 'var(--violet)', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', opacity: loading || !codeInput.trim() ? 0.5 : 1 }}>
                  {loading ? '…' : 'Apply Code'}
                </button>
                <button onClick={() => { setShowPicker(false); setError('') }} style={{ padding: '6px 12px', borderRadius: 7, border: '1px solid var(--divider)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' }}>
                  Cancel
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}