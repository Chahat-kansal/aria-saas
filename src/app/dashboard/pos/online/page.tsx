'use client'
import { useState, useEffect, useCallback, useRef } from 'react'
import { useBusiness } from '@/components/providers/BusinessProvider'
import { HandOver, saveHandOver } from '@/components/licence/HandOver'
import { lines18, mayComplete, type HandOver as Hand } from '@/lib/licence/age'
import { CallOff, OrderRefund, type CardMoney } from '@/components/payments/OrderMoney'
import { useReader } from '@/lib/query/use-read'
import QRCode from 'qrcode'
import { PUBLIC_ORIGIN } from '@/lib/public/site-url'
import { publicMenuUrl } from '@/lib/ui/public-menu-url'
import { useVerticalCopy } from '@/lib/industry/use-industry'

const C = { bg: 'var(--bg-base)', card: 'var(--bg-surface)', text: '#F0F4F0', muted: 'var(--text-secondary,#A8B5A8)', green: '#7FB897', darkGreen: '#2D5240', red: '#ef4444', amber: '#f59e0b', border: 'rgba(127,184,151,0.15)' }

interface Outlet { id: string; name: string; accepts_online_orders: boolean; delivery_enabled: boolean; delivery_fee: number; min_order_amount: number; prep_time_minutes: number; pickup_ready_estimate_minutes: number | null; online_ordering_note: string | null }
interface OnlineOrder { id: string; order_number: string; customer_name: string; customer_phone: string | null; customer_email: string | null; fulfillment_type: string; status: string; total: number; subtotal: number; delivery_fee: number; delivery_address?: string | null; items: Array<{ product_name?: string; quantity?: number; unit_price?: number; note?: string; modifiers?: Array<{ name: string; price_cents?: number }> }>; notes: string | null; special_instructions: string | null; aria_upsell: string | null; created_at: string; accepted_at: string | null; estimated_ready_at: string | null; hand_over?: Hand | null; card?: CardMoney | null }

const STATUS_COLOR: Record<string, string> = { pending: C.amber, accepted: '#60a5fa', preparing: '#a78bfa', ready: C.green, completed: C.muted, rejected: C.red }

function elapsed(from: string) {
  const s = Math.floor((Date.now() - new Date(from).getTime()) / 1000)
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s/60)}m ${s%60}s`
  return `${Math.floor(s/3600)}h ${Math.floor((s%3600)/60)}m`
}

export default function OnlineOrderingPage() {
  // FIX-ROUND-4B — business-type wording (lib/industry/vertical-copy.ts); missing industry = retail.
  const vc = useVerticalCopy()
  const [bizId, setBizId]       = useState('')
  const [outlet, setOutlet]     = useState<Outlet | null>(null)
  const [orders, setOrders]     = useState<OnlineOrder[]>([])
  const [selected, setSelected] = useState<OnlineOrder | null>(null)
  const [tab, setTab]           = useState<'queue' | 'settings'>('queue')
  const [loading, setLoading]   = useState(true)
  const [saving, setSaving]     = useState(false)
  const [tick, setTick]         = useState(0)
  const [settings, setSettings] = useState<Partial<Outlet>>({})
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)
  // FIX-ROUND-3B — the business row (select('*')) carries `slug`; use it only when it is the same business.
  const activeBiz = useBusiness() as ({ id: string; slug?: string | null } | null)
  const [copied, setCopied]     = useState(false)
  const [saveErr, setSaveErr]   = useState('')
  const [said, setSaid]         = useState(''), read = useReader()

  const loadAll = useCallback(async (bid: string) => {
    const [outRes, ordRes, setRes] = await Promise.all([
      fetch(`/api/pos/outlets?business_id=${bid}`),
      fetch('/api/pos/online-orders'),
      fetch('/api/pos/online'),
    ])
    // EXTERNAL-1 — these switches were saved on the outlet, which no customer page reads. The public menu,
    // the store and the order route read pos_online_settings, so this page now shows and saves that row.
    const pub = ((await setRes.json().catch(() => ({}))) as { settings?: { enabled?: boolean; accept_orders?: boolean; delivery_enabled?: boolean; delivery_fee?: number; min_order_amount?: number; prep_time_minutes?: number } | null }).settings
    const outData = await outRes.json().catch(() => ({}))
    const ordData = await ordRes.json().catch(() => ({}))
    const o = (outData.outlet ?? outData.outlets?.[0]) as Outlet | null
    setOutlet(o)
    if (o) setSettings({ accepts_online_orders: pub ? pub.enabled === true && pub.accept_orders !== false : false, delivery_enabled: pub?.delivery_enabled ?? false, delivery_fee: Number(pub?.delivery_fee ?? o.delivery_fee ?? 0), min_order_amount: Number(pub?.min_order_amount ?? o.min_order_amount ?? 0), prep_time_minutes: Number(pub?.prep_time_minutes ?? o.prep_time_minutes ?? 15), online_ordering_note: o.online_ordering_note })
    setOrders((ordData.orders ?? []) as OnlineOrder[])
    setLoading(false)
  }, [])

  useEffect(() => {
    fetch('/api/pos/products').then(r => r.json()).then((d: Record<string,unknown>) => {
      if (d.business_id) { setBizId(d.business_id as string); loadAll(d.business_id as string) }
      else setLoading(false)
    }).catch(() => setLoading(false))
  }, [loadAll])

  useEffect(() => {
    if (!bizId) return
    pollRef.current = setInterval(() => {
      fetch('/api/pos/online-orders').then(r => r.json()).then((d: Record<string,unknown>) => setOrders((d.orders ?? []) as OnlineOrder[]))
    }, 20_000)
    return () => { if (pollRef.current) clearInterval(pollRef.current) }
  }, [bizId])

  useEffect(() => { const t = setInterval(() => setTick(n => n + 1), 1000); return () => clearInterval(t) }, [])
  void tick

  async function updateOrder(id: string, status: string, extra?: Record<string, unknown>) {
    // EXTERNAL-1 — the /[id] route is the one that sends the ticket to the kitchen and tells the customer.
    // This page called the list route, which only changed the word on the screen.
    const res = await fetch('/api/pos/online-orders/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status, ...extra }) }).catch(() => null)
    if (!res?.ok) { setSaveErr('That order was not updated. Please try again.'); return }
    setSaveErr('')
    const d = await res.json().catch(() => null) as { refund?: { says: string } | null } | null
    setSaid(d?.refund?.says ?? '')
    setOrders(prev => prev.map(o => o.id === id ? { ...o, status } : o))
    if (selected?.id === id) setSelected(s => s ? { ...s, status } : s)
    if (d?.refund) await readOrders()
  }
  /** MS-MONEY (M93d) — after money moved: read the list again, and the order that is open. */
  async function readOrders() {
    const d = await read<{ orders?: OnlineOrder[] }>('/api/pos/online-orders', { fresh: true, quiet: true }).catch(() => null)
    if (!d?.orders) return
    const list = d.orders
    setOrders(list); setSelected(s => (s ? list.find(o => o.id === s.id) ?? s : s))
  }

  async function saveSettings() {
    if (!outlet) return
    setSaving(true)
    const json = { 'Content-Type': 'application/json' }
    const [a, b] = await Promise.all([
      fetch(`/api/pos/outlets?id=${outlet.id}`, { method: 'PATCH', headers: json, body: JSON.stringify(settings) }),
      fetch('/api/pos/online', { method: 'POST', headers: json, body: JSON.stringify({
        enabled: !!settings.accepts_online_orders, accept_orders: !!settings.accepts_online_orders, delivery_enabled: !!settings.delivery_enabled,
        delivery_fee: settings.delivery_fee ?? 0, min_order_amount: settings.min_order_amount ?? 0, prep_time_minutes: Math.round(settings.prep_time_minutes ?? 15),
      }) }),
    ]).catch(() => [null, null])
    if (!a?.ok || !b?.ok) { setSaveErr('Your settings were not saved. Please try again.'); setSaving(false); return }
    setSaveErr('')
    setOutlet(o => o ? { ...o, ...settings } : o)
    setSaving(false)
  }

  const pending = orders.filter(o => o.status === 'pending')
  const active  = orders.filter(o => ['accepted','preparing','ready'].includes(o.status))
  const done    = orders.filter(o => ['completed','rejected'].includes(o.status) && !(o.card?.owed ?? 0))
  const owed    = orders.filter(o => (o.card?.owed ?? 0) > 0)
  // FIX-ROUND-3B — public link by slug (canonical /menu/<slug>), id only as a fallback; was always the raw id.
  const menuUrl = publicMenuUrl(PUBLIC_ORIGIN, activeBiz && activeBiz.id === bizId ? activeBiz.slug : null, bizId) ?? ''
  // Drawn here; it was fetched from someone else's website, so it could disappear or change under the owner.
  const [menuQr, setMenuQr] = useState('')
  useEffect(() => { if (menuUrl) QRCode.toDataURL(menuUrl, { width: 720, margin: 2 }).then(setMenuQr).catch(() => {}) }, [menuUrl])
  const copyMenuUrl = () => {
    if (!menuUrl) return
    navigator.clipboard?.writeText(menuUrl).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) }).catch(() => {})
  }

  if (loading) return <div style={{ padding: 32, color: C.muted }}>Loading…</div>

  return (
    <div style={{ minHeight: '100vh', background: C.bg, color: C.text, fontFamily: 'Inter, sans-serif', display: 'flex', gap: 0 }}>

      {/* Left: order list */}
      <div style={{ flex: 1, padding: 24, maxWidth: 520, overflowY: 'auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 20 }}>
          <h1 style={{ fontSize: 22, fontWeight: 700 }}>Online Orders</h1>
          <div style={{ display: 'flex', gap: 8 }}>
            {(['queue','settings'] as const).map(t => (
              <button key={t} onClick={() => setTab(t)} style={{ padding: '6px 16px', borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 600, background: tab === t ? C.darkGreen : 'transparent', color: tab === t ? '#9AD0B2' : C.muted }}>
                {t === 'queue' ? `Queue${pending.length > 0 ? ` (${pending.length} new)` : ''}` : 'Settings'}
              </button>
            ))}
          </div>
        </div>

        {saveErr && <p role="alert" style={{ color: C.red, fontSize: 13, margin: '0 0 12px' }}>{saveErr}</p>}
        {tab === 'queue' && (
          <>
            {owed.length > 0 && (
              <div style={{ marginBottom: 20 }}>
                <p style={{ fontSize: 13, fontWeight: 700, color: C.red, marginBottom: 8 }}>Refund still owed ({owed.length})</p>
                {owed.map(o => <OrderCard key={o.id} order={o} selected={selected?.id === o.id} onClick={() => setSelected(o)} elapsedStr={elapsed(o.created_at)} />)}
              </div>
            )}
            {pending.length > 0 && (
              <div style={{ marginBottom: 20 }}>
                <p style={{ fontSize: 12, fontWeight: 700, color: C.amber, marginBottom: 8, textTransform: 'uppercase', letterSpacing: 1 }}>⚡ Needs action ({pending.length})</p>
                {pending.map(o => <OrderCard key={o.id} order={o} selected={selected?.id === o.id} onClick={() => setSelected(o)} elapsedStr={elapsed(o.created_at)} />)}
              </div>
            )}
            {active.length > 0 && (
              <div style={{ marginBottom: 20 }}>
                <p style={{ fontSize: 12, fontWeight: 700, color: '#60a5fa', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 1 }}>In progress ({active.length})</p>
                {active.map(o => <OrderCard key={o.id} order={o} selected={selected?.id === o.id} onClick={() => setSelected(o)} elapsedStr={elapsed(o.created_at)} />)}
              </div>
            )}
            {done.slice(0, 20).length > 0 && (
              <div>
                <p style={{ fontSize: 12, fontWeight: 700, color: C.muted, marginBottom: 8, textTransform: 'uppercase', letterSpacing: 1 }}>Completed</p>
                {done.slice(0, 20).map(o => <OrderCard key={o.id} order={o} selected={selected?.id === o.id} onClick={() => setSelected(o)} elapsedStr={elapsed(o.created_at)} />)}
              </div>
            )}
            {orders.length === 0 && <p style={{ color: C.muted, fontSize: 14 }}>No orders yet. Share your {vc.orderingCatalogue} link to start receiving orders.</p>}
            {/* FIX-ROUND-3B — the sentence above had no link anywhere on this tab (phone audit row 51). */}
            {orders.length === 0 && menuUrl && (
              <div style={{ marginTop: 12, background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <a href={menuUrl} target="_blank" rel="noopener" style={{ fontSize: 13, color: C.green, wordBreak: 'break-all', textDecoration: 'underline' }}>{menuUrl}</a>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button onClick={copyMenuUrl} style={{ fontSize: 12, padding: '8px 14px', borderRadius: 7, background: C.darkGreen, color: '#9AD0B2', border: 'none', cursor: 'pointer' }}>{copied ? '✓ Copied' : 'Copy link'}</button>
                  <button onClick={() => setTab('settings')} style={{ fontSize: 12, padding: '8px 14px', borderRadius: 7, background: 'transparent', color: C.muted, border: `1px solid ${C.border}`, cursor: 'pointer' }}>QR code &amp; settings</button>
                </div>
              </div>
            )}
          </>
        )}

        {tab === 'settings' && outlet && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div style={{ background: C.card, borderRadius: 14, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <h3 style={{ fontSize: 15, fontWeight: 600 }}>Order settings</h3>
              <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14 }}>
                <input type="checkbox" checked={!!settings.accepts_online_orders} onChange={e => setSettings(s => ({ ...s, accepts_online_orders: e.target.checked }))} />
                Accept online orders
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14 }}>
                <input type="checkbox" checked={!!settings.delivery_enabled} onChange={e => setSettings(s => ({ ...s, delivery_enabled: e.target.checked }))} />
                Enable delivery
              </label>
              {([
                { label: 'Delivery fee ($)', key: 'delivery_fee', type: 'number' },
                { label: 'Min order ($)', key: 'min_order_amount', type: 'number' },
                { label: 'Prep time (mins)', key: 'prep_time_minutes', type: 'number' },
              ] as const).map(({ label, key, type }) => (
                <div key={key}>
                  <label style={{ fontSize: 12, color: C.muted, display: 'block', marginBottom: 4 }}>{label}</label>
                  <input type={type} value={String(settings[key] ?? '')} onChange={e => setSettings(s => ({ ...s, [key]: parseFloat(e.target.value) || 0 }))}
                    style={{ width: '100%', background: 'rgba(255,255,255,0.04)', border: `1px solid ${C.border}`, borderRadius: 8, padding: '8px 12px', color: C.text, fontSize: 14, boxSizing: 'border-box' }} />
                </div>
              ))}
              <div>
                <label style={{ fontSize: 12, color: C.muted, display: 'block', marginBottom: 4 }}>Note shown to customers at checkout</label>
                <textarea value={settings.online_ordering_note ?? ''} onChange={e => setSettings(s => ({ ...s, online_ordering_note: e.target.value }))} rows={2}
                  style={{ width: '100%', background: 'rgba(255,255,255,0.04)', border: `1px solid ${C.border}`, borderRadius: 8, padding: '8px 12px', color: C.text, fontSize: 14, resize: 'vertical', boxSizing: 'border-box' }} />
              </div>
              <button onClick={saveSettings} disabled={saving} style={{ alignSelf: 'flex-start', background: C.darkGreen, color: '#9AD0B2', border: 'none', borderRadius: 8, padding: '10px 20px', fontWeight: 600, cursor: 'pointer' }}>
                {saving ? 'Saving…' : 'Save settings'}
              </button>
            </div>
            <div style={{ background: C.card, borderRadius: 14, padding: 20, display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center' }}>
              <h3 style={{ fontSize: 15, fontWeight: 600, alignSelf: 'flex-start' }}>Your order link</h3>
              {menuQr && <img src={menuQr} alt="QR code for your menu" style={{ width: 180, height: 180, borderRadius: 10 }} />}
              <p style={{ fontSize: 12, color: C.muted, wordBreak: 'break-all', textAlign: 'center' }}>{menuUrl}</p>
              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => navigator.clipboard.writeText(menuUrl)} style={{ fontSize: 12, padding: '6px 14px', borderRadius: 7, background: C.darkGreen, color: '#9AD0B2', border: 'none', cursor: 'pointer' }}>Copy link</button>
                <a href={menuUrl} target="_blank" rel="noopener" style={{ fontSize: 12, padding: '6px 14px', borderRadius: 7, color: C.muted, border: `1px solid ${C.border}`, textDecoration: 'none' }}>Preview ↗</a>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Right: order detail */}
      {selected && (
        <div style={{ width: 360, borderLeft: `1px solid ${C.border}`, padding: 24, overflowY: 'auto', background: C.card }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <h2 style={{ fontSize: 18, fontWeight: 700 }}>#{selected.order_number}</h2>
            <button onClick={() => setSelected(null)} style={{ background: 'transparent', border: 'none', color: C.muted, fontSize: 20, cursor: 'pointer' }}>×</button>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
            <span style={{ fontSize: 12, padding: '3px 10px', borderRadius: 20, background: (STATUS_COLOR[selected.status] || C.muted) + '22', color: STATUS_COLOR[selected.status] || C.muted, fontWeight: 700 }}>{selected.status.toUpperCase()}</span>
            <span style={{ fontSize: 12, color: C.muted }}>{selected.fulfillment_type === 'delivery' ? '🚗 Delivery' : '🏪 Pickup'}</span>
            <span style={{ fontSize: 12, color: C.muted }}>{elapsed(selected.created_at)} ago</span>
          </div>
          <div style={{ marginBottom: 16 }}>
            <p style={{ fontSize: 14, fontWeight: 600 }}>{selected.customer_name}</p>
            {selected.customer_phone && <p style={{ fontSize: 13, color: C.muted }}>{selected.customer_phone}</p>}
            {selected.customer_email && <p style={{ fontSize: 13, color: C.muted }}>{selected.customer_email}</p>}
          </div>
          <div style={{ marginBottom: 16 }}>
            <p style={{ fontSize: 12, color: C.muted, marginBottom: 8, fontWeight: 600 }}>ITEMS</p>
            {(selected.items ?? []).map((item, i) => (
              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, marginBottom: 6 }}>
                <span>{item.quantity ?? 1}× {item.product_name ?? 'Item'}{item.modifiers?.length ? <span style={{ color: C.muted }}> {item.modifiers.map(m => m.name).join(', ')}</span> : ''}{item.note ? <span style={{ color: C.muted }}> ({item.note})</span> : ''}</span>
                <span>${(((Number(item.unit_price) || 0) + (item.modifiers ?? []).reduce((s, m) => s + (Number(m.price_cents) || 0), 0) / 100) * (item.quantity ?? 1)).toFixed(2)}</span>
              </div>
            ))}
            <div style={{ borderTop: `1px solid ${C.border}`, marginTop: 8, paddingTop: 8, display: 'flex', justifyContent: 'space-between', fontWeight: 700, fontFamily: 'var(--font-fraunces, Fraunces), serif', fontStyle: 'italic', fontSize: 16 }}>
              <span>Total</span><span>${(Number(selected.total)||0).toFixed(2)}</span>
            </div>
          </div>
          {selected.fulfillment_type === 'delivery' && <p style={{ fontSize: 13, marginBottom: 16 }}>Deliver to: {selected.delivery_address || 'no address given, call the customer'}{Number(selected.delivery_fee) > 0 ? ` (includes $${Number(selected.delivery_fee).toFixed(2)} delivery)` : ''}</p>}
          {(selected.notes || selected.special_instructions) && (
            <div style={{ background: 'rgba(255,255,255,0.03)', borderRadius: 8, padding: 12, marginBottom: 16, fontSize: 13, color: C.muted }}>
              {selected.notes || selected.special_instructions}
            </div>
          )}
          {selected.aria_upsell && (
            <div style={{ background: 'rgba(127,184,151,0.08)', border: `1px solid ${C.border}`, borderRadius: 10, padding: 12, marginBottom: 16, fontSize: 13 }}>
              <span style={{ color: C.green, fontWeight: 600 }}>✦ Aria · </span>{selected.aria_upsell}
            </div>
          )}
          {said && <p role="status" style={{ fontSize: 14, lineHeight: 1.5, margin: '0 0 12px' }}>{said}</p>}
          <div style={{ marginBottom: 12 }}><OrderRefund orderId={selected.id} businessId={bizId || undefined} card={selected.card} onDone={readOrders} /></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {selected.status === 'pending' && (
              <>
                <button onClick={() => updateOrder(selected.id, 'accepted')} style={{ background: C.darkGreen, color: '#9AD0B2', border: 'none', borderRadius: 10, padding: '12px 0', fontWeight: 700, fontSize: 15, cursor: 'pointer' }}>✓ Accept order</button>
                <CallOff key={selected.id} word="Reject" askReason card={selected.card} go={o => updateOrder(selected.id, 'rejected', { rejection_reason: o.reason || 'Unable to fulfil', ...(o.refund ? { refund: true } : {}) })} />
              </>
            )}
            {/* A card order is accepted by itself when it is paid, so it must be possible to reject it here too. */}
            {['accepted', 'confirmed'].includes(selected.status) && <CallOff key={selected.id + 'a'} word="Reject" askReason card={selected.card} go={o => updateOrder(selected.id, 'rejected', { rejection_reason: o.reason || 'Unable to fulfil', ...(o.refund ? { refund: true } : {}) })} />}
            {selected.status === 'accepted' && (
              <button onClick={() => updateOrder(selected.id, 'preparing')} style={{ background: 'rgba(167,139,250,0.15)', color: '#a78bfa', border: '1px solid rgba(167,139,250,0.3)', borderRadius: 10, padding: '12px 0', fontWeight: 700, cursor: 'pointer' }}>Start preparing</button>
            )}
            {selected.status === 'preparing' && (
              <button onClick={() => updateOrder(selected.id, 'ready')} style={{ background: C.darkGreen, color: '#9AD0B2', border: 'none', borderRadius: 10, padding: '12px 0', fontWeight: 700, cursor: 'pointer' }}>Mark ready for {selected.fulfillment_type === 'delivery' ? 'pickup' : 'collection'}</button>
            )}
            {lines18(selected.items).length > 0 && !['completed', 'rejected', 'cancelled'].includes(selected.status) && (
              <HandOver items={selected.items} hand={selected.hand_over} delivery={selected.fulfillment_type === 'delivery'} save={saveHandOver(selected.id)}
                onSaved={h => { setOrders(prev => prev.map(o => (o.id === selected.id ? { ...o, hand_over: h } : o))); setSelected(s => (s ? { ...s, hand_over: h } : s)) }} />
            )}
            {selected.hand_over?.result === 'refused' && !['completed', 'rejected', 'cancelled'].includes(selected.status) && (
              <CallOff key={selected.id + 'c'} word="Cancel order" card={selected.card} go={o => updateOrder(selected.id, 'cancelled', o.refund ? { refund: true } : undefined)} />
            )}
            {selected.status === 'ready' && !mayComplete(selected.items, selected.hand_over) && (
              <button onClick={() => updateOrder(selected.id, 'completed')} style={{ background: 'rgba(127,184,151,0.1)', color: C.green, border: `1px solid ${C.border}`, borderRadius: 10, padding: '12px 0', fontWeight: 700, cursor: 'pointer' }}>{selected.hand_over?.result === 'refused' ? 'Hand over the rest' : 'Complete order'}</button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function OrderCard({ order, selected, onClick, elapsedStr }: { order: OnlineOrder; selected: boolean; onClick: () => void; elapsedStr: string }) {
  const color = STATUS_COLOR[order.status] || '#A8B5A8'
  return (
    <div onClick={onClick} style={{ background: selected ? 'rgba(127,184,151,0.08)' : 'rgba(255,255,255,0.02)', border: `1px solid ${selected ? 'rgba(127,184,151,0.3)' : 'rgba(255,255,255,0.04)'}`, borderRadius: 12, padding: '14px 16px', marginBottom: 8, cursor: 'pointer', transition: 'all 0.15s' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontWeight: 700, fontSize: 14 }}>#{order.order_number}</span>
        <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 12, background: color + '22', color, fontWeight: 700 }}>{order.status}</span>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6 }}>
        <span style={{ fontSize: 13, color: '#F0F4F0' }}>{order.customer_name}</span>
        <span style={{ fontSize: 13, fontFamily: 'var(--font-fraunces, Fraunces), serif', fontStyle: 'italic', color: '#7FB897' }}>${(Number(order.total)||0).toFixed(2)}</span>
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
        <span style={{ fontSize: 11, color: 'var(--text-secondary,#A8B5A8)' }}>{order.fulfillment_type === 'delivery' ? '🚗' : '🏪'} {elapsedStr}</span>
        {order.aria_upsell && <span style={{ fontSize: 11, color: '#7FB897' }}>✦ Aria tip</span>}
      </div>
    </div>
  )
}
