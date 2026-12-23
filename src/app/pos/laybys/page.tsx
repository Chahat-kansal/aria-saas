'use client';
import { useState, useEffect, useCallback } from 'react';
import { newId } from '@/lib/pos/bill-cart';

/** POS-2 — laybys: who, what is left, every payment, take a payment, hand over, cancel. */
interface Layby {
  id: string; customer_id: string; deposit_cents: number; paid_cents: number | null;
  total_cents: number; due_date: string | null; status: string; notes: string | null; created_at: string;
  items: Array<{ product_name?: string; qty?: number; unit_price?: number }> | null;
  pos_customers?: { name: string | null; phone: string | null } | null;
}
interface Payment { id: string; kind: 'deposit' | 'payment' | 'given_back'; method: string; amount_cents: number; at: string }

const btn: React.CSSProperties = { minHeight: 44, padding: '8px 14px', borderRadius: 10, border: '1px solid color-mix(in srgb, currentColor 32%, transparent)', background: 'transparent', color: 'var(--text-primary)', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' };
const main: React.CSSProperties = { ...btn, border: 'none', background: '#2D5240', color: '#fff', fontWeight: 700 };
const field: React.CSSProperties = { minHeight: 44, width: '100%', boxSizing: 'border-box', borderRadius: 10, border: '1px solid color-mix(in srgb, currentColor 32%, transparent)', background: 'var(--bg-base)', color: 'var(--text-primary)', padding: '8px 12px', fontSize: 16, fontFamily: 'inherit' };
const card: React.CSSProperties = { background: 'var(--bg-surface)', border: '1px solid color-mix(in srgb, currentColor 14%, transparent)', borderRadius: 12 };
const dim: React.CSSProperties = { fontSize: 14, color: 'var(--text-secondary)' };
const money = (cents: number) => 'A$' + ((Number(cents) || 0) / 100).toFixed(2);
const date = (d: string) => new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
const left = (l: Layby) => l.total_cents - (l.paid_cents ?? 0);
const late = (l: Layby) => l.status === 'active' && !!l.due_date && l.due_date < new Date().toLocaleDateString('en-CA');
const cash5 = (cents: number) => Math.round(cents / 5) * 5;
const tillUser = (): string | null => { try { const u = JSON.parse(localStorage.getItem('aria_pos_user') ?? 'null'); return u?.id && u.id !== 'owner' ? u.id : null; } catch { return null; } };

export default function LaybysPage() {
  const [laybys, setLaybys] = useState<Layby[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'active' | 'completed' | 'cancelled' | 'all'>('active');
  // Kept on its own: a layby that is finished or cancelled leaves this list, and staff still have to see that it worked.
  const [open, setOpen] = useState<Layby | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/pos/laybys?status=${filter}`, { cache: 'no-store' }), d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setLaybys(d.laybys ?? []); setError(null);
    } catch (e) { setLaybys(l => l ?? []); setError((e as Error).message || 'The laybys could not be read.'); }
  }, [filter]);
  useEffect(() => { setLaybys(null); void load(); }, [load]);

  return (
    <div style={{ minHeight: '100%', background: 'var(--bg-base)', color: 'var(--text-primary)', fontFamily: "'Manrope',sans-serif", padding: '24px 16px' }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: 0 }}>Laybys</h1>
      <p style={{ ...dim, margin: '4px 0 16px' }}>Goods put aside and paid off over time. Start one on the till with a customer on the sale.</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
        {(['active', 'completed', 'cancelled', 'all'] as const).map(s => <button key={s} type="button" aria-pressed={filter === s} style={filter === s ? main : btn} onClick={() => setFilter(s)}>{s.charAt(0).toUpperCase() + s.slice(1)}</button>)}
      </div>
      {error && <p role="alert" style={{ padding: 10, borderRadius: 10, background: '#5B1F1A', color: '#fff', fontSize: 14 }}>{error}</p>}
      {laybys === null ? <p style={dim}>Loading…</p> : laybys.length === 0 && !error ? <p style={{ fontSize: 15 }}>No {filter === 'all' ? '' : filter + ' '}laybys.</p> : (
        <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 320px), 1fr))' }}>
          {(laybys ?? []).map(l => (
            <button key={l.id} type="button" onClick={() => setOpen(l)} style={{ ...btn, ...card, padding: 14, textAlign: 'left', display: 'grid', gap: 4 }}>
              <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 16, fontWeight: 700 }}><span style={{ overflowWrap: 'anywhere' }}>{l.pos_customers?.name ?? 'Name not known'}</span><span>{l.status === 'active' ? money(left(l)) + ' left' : money(l.total_cents)}</span></span>
              <span style={{ ...dim, fontWeight: 400 }}>{money(l.paid_cents ?? 0)} of {money(l.total_cents)} paid{l.status !== 'active' ? ` · ${l.status}` : ''}</span>
              {l.due_date && l.status === 'active' && <span style={{ fontSize: 14, fontWeight: late(l) ? 700 : 400, color: late(l) ? 'var(--text-primary)' : 'var(--text-secondary)' }}>{late(l) ? 'Overdue since' : 'Due'} {date(l.due_date)}</span>}
            </button>
          ))}
        </div>
      )}
      {open && <Detail key={open.id} l={open} close={() => setOpen(null)} reload={async now => { if (now) setOpen(o => (o ? { ...o, ...now } : o)); await load(); }} />}
    </div>
  );
}

function Detail({ l, close, reload }: { l: Layby; close: () => void; reload: (now?: Partial<Layby>) => Promise<void> }) {
  const [payments, setPayments] = useState<Payment[] | null>(null);
  const [amount, setAmount] = useState(''), [mode, setMode] = useState<null | 'cancel'>(null);
  const [payId, setPayId] = useState(newId);
  const [busy, setBusy] = useState(false), [said, setSaid] = useState<{ text: string; bad?: boolean } | null>(null);
  const read = useCallback(() => fetch(`/api/pos/laybys?payments=${l.id}`, { cache: 'no-store' }).then(r => (r.ok ? r.json() : Promise.reject(new Error()))).then(d => setPayments(d.payments ?? [])).catch(() => setSaid({ text: 'The payments could not be read.', bad: true })), [l.id]);
  useEffect(() => { void read(); }, [read]);
  const paid = l.paid_cents ?? 0, rest = left(l), typed = Math.round((Number(amount) || 0) * 100);
  // Older payments were kept only as a total.
  const listed = (payments ?? []).reduce((s, p) => s + (p.kind === 'given_back' ? 0 : p.amount_cents), 0);

  async function act(body: Record<string, unknown>, ok: string) {
    if (busy) return;
    setBusy(true); setSaid(null);
    try {
      const r = await fetch('/api/pos/laybys', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: l.id, pos_user_id: tillUser(), ...body }) }), d = await r.json().catch(() => ({}));
      if (r.ok) { setSaid({ text: ok }); setAmount(''); setMode(null); setPayId(newId()); } else { setSaid({ text: d.error ?? 'This was not saved. Try again.', bad: true }); if (r.status === 409) setPayId(newId()); }
      await Promise.all([reload(r.ok ? d.layby : undefined), read()]);
    } catch { setSaid({ text: 'No connection, so it is not known if this was saved. Press the same button again: it is only taken once.', bad: true }); }
    setBusy(false);
  }
  const give = Math.min(paid, typed);
  return (
    <div role="dialog" aria-modal="true" aria-label="Layby" onClick={close} style={{ position: 'fixed', inset: 0, zIndex: 900, background: 'rgba(0,0,0,0.55)', display: 'flex', justifyContent: 'flex-end' }}>
      <div onClick={e => e.stopPropagation()} style={{ width: 'min(480px, 100%)', height: '100dvh', overflowY: 'auto', background: 'var(--bg-elevated)', color: 'var(--text-primary)', padding: 16, boxSizing: 'border-box', display: 'grid', gap: 14, alignContent: 'start' }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 18, fontWeight: 700, overflowWrap: 'anywhere' }}>{l.pos_customers?.name ?? 'Name not known'}</div>{l.pos_customers?.phone && <a href={`tel:${l.pos_customers.phone}`} style={{ ...dim, textDecoration: 'underline', display: 'inline-flex', minHeight: 44, alignItems: 'center' }}>{l.pos_customers.phone}</a>}</div><button type="button" style={btn} onClick={close}>Close</button></div>
        <div style={{ ...card, padding: 14 }}>
          {([['Total', money(l.total_cents)], ['Paid', money(paid)], ['Left', money(rest)], ['Started', date(l.created_at)], ['Due', l.due_date ? date(l.due_date) + (late(l) ? ' (overdue)' : '') : 'No date'], ['Status', l.status], ...(l.notes ? [['Notes', l.notes]] : [])] as string[][]).map(([k, v]) => <div key={k} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '5px 0', fontSize: 15, fontWeight: k === 'Left' ? 700 : 400 }}><span style={dim}>{k}</span><span style={{ textAlign: 'right', overflowWrap: 'anywhere' }}>{v}</span></div>)}
        </div>
        {said && <p role={said.bad ? 'alert' : 'status'} style={{ margin: 0, padding: 10, borderRadius: 10, background: said.bad ? '#5B1F1A' : '#2D5240', color: '#fff', fontSize: 14 }}>{said.text}</p>}

        {l.status === 'active' && rest > 0 && mode === null && <div style={{ ...card, padding: 14, display: 'grid', gap: 8 }}>
          <strong style={{ fontSize: 16 }}>Take a payment</strong>
          <input style={field} inputMode="decimal" aria-label="Amount" placeholder="0.00" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.]/g, ''))} />
          <button type="button" style={btn} onClick={() => setAmount((rest / 100).toFixed(2))}>All of it, {money(rest)}</button>
          <div style={{ display: 'flex', gap: 8 }}>{(['cash', 'card'] as const).map(m => { const n = m === 'cash' && typed !== rest ? cash5(typed) : typed; return <button key={m} type="button" disabled={busy || n <= 0 || n > rest} style={{ ...main, flex: 1, opacity: busy || n <= 0 || n > rest ? 0.5 : 1 }} onClick={() => void act({ action: 'pay', payment_id: payId, method: m, amount_cents: n }, `${money(n)} ${m === 'cash' ? 'in cash' : 'by card'} is saved.`)}>{m === 'cash' ? 'Cash' : 'Card'}{n > 0 ? ' ' + money(n) : ''}</button>; })}</div>
          {typed > rest && <p role="alert" style={{ margin: 0, fontSize: 14 }}>Only {money(rest)} is left.</p>}
          <p style={{ ...dim, margin: 0 }}>Take a card payment on your card machine first.</p>
        </div>}
        {l.status === 'active' && rest <= 0 && <button type="button" style={{ ...main, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={() => void act({ action: 'complete' }, 'Handed over. It is now a sale.')}>All paid: hand over the goods</button>}

        <div><strong style={{ fontSize: 16 }}>Payments</strong>
          {payments === null ? <p style={dim}>Loading…</p> : <div style={{ ...card, marginTop: 8 }}>
            {listed < paid && <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 14px', fontSize: 14 }}><span>Earlier payments, no details kept</span><span>{money(paid - listed)}</span></div>}
            {payments.map(p => <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '10px 14px', fontSize: 14 }}><span>{date(p.at)}, {p.kind === 'deposit' ? 'deposit, ' : p.kind === 'given_back' ? 'given back, ' : ''}{p.method}</span><span>{p.kind === 'given_back' ? '−' : ''}{money(p.amount_cents)}</span></div>)}
            {payments.length === 0 && listed >= paid && <p style={{ ...dim, padding: '0 14px' }}>None yet.</p>}
          </div>}
        </div>
        {(l.items ?? []).length > 0 && <div><strong style={{ fontSize: 16 }}>Items</strong><div style={{ ...card, marginTop: 8 }}>{l.items!.map((i, n) => <div key={n} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '10px 14px', fontSize: 14 }}><span>{i.qty} × {i.product_name}</span><span>{money((i.unit_price ?? 0) * (i.qty ?? 0) * 100)}</span></div>)}</div></div>}

        {l.status === 'active' && mode === null && <button type="button" style={btn} onClick={() => { setMode('cancel'); setAmount((paid / 100).toFixed(2)); setSaid(null); }}>Cancel this layby</button>}
        {mode === 'cancel' && <div style={{ ...card, padding: 14, display: 'grid', gap: 8 }}>
          <strong style={{ fontSize: 16 }}>Cancel this layby</strong>
          {paid > 0 && <><label style={{ fontSize: 14 }}>How much of the {money(paid)} is given back?<input style={{ ...field, marginTop: 6 }} inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.]/g, ''))} /></label>
            {give < paid && <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>{money(paid - give)} is kept. Only keep a cancellation fee the customer was told about when the layby began. It is not recorded as a sale.</p>}</>}
          <div style={{ display: 'flex', gap: 8 }}>{(paid > 0 && give > 0 ? (['cash', 'card'] as const) : (['card'] as const)).map(m => <button key={m} type="button" disabled={busy || typed > paid} style={{ ...main, flex: 1, background: '#8A2B22', opacity: busy || typed > paid ? 0.5 : 1 }} onClick={() => void act({ action: 'cancel', give_back_cents: paid > 0 ? give : 0, method: m }, paid > 0 && give > 0 ? `Cancelled. Give ${money(give)} back ${m === 'cash' ? 'from the drawer' : 'on your card machine'}.` : 'Cancelled.')}>{give > 0 && paid > 0 ? `Cancel, ${m === 'cash' ? 'cash back' : 'back to card'}` : 'Cancel the layby'}</button>)}</div>
          <button type="button" style={btn} onClick={() => { setMode(null); setAmount(''); }}>Keep the layby</button>
        </div>}
      </div>
    </div>
  );
}
