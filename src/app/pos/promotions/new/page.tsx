'use client';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { track } from '@/lib/analytics';
import { ProductPick, ProductMultiPick, usePickables } from '@/components/promotions/ProductPick';
import { tillPromoPayload, tillPromoName } from '@/lib/pos/till-promo';

const PROMO_TYPES = ['Percent off', 'Fixed off', 'Bundle price', 'Buy X get Y', 'Mix & match'];
const CONDITION_TYPES = ['All products', 'Category', 'Brand', 'Specific products'];
const CUSTOMER_TYPES = ['All customers', 'Group', 'Segment'];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const STEP_LABELS = ['Type', 'Conditions', 'Schedule', 'Customers', 'Review'];

const iS: React.CSSProperties = { background: 'var(--bg-input)', border: '1px solid var(--border-default)', borderRadius: 8, padding: '7px 11px', fontSize: 13, color: 'var(--text-primary)', outline: 'none', fontFamily: 'inherit' };
const tBtn = (active: boolean): React.CSSProperties => ({ padding: '7px 14px', borderRadius: 7, border: '1px solid', borderColor: active ? 'var(--violet)' : 'var(--border-default)', background: active ? 'var(--violet-dim)' : 'var(--bg-elevated)', color: active ? 'var(--violet)' : 'var(--text-secondary)', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' });

export default function NewPromotionPage() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: '', type: PROMO_TYPES[0], rate: '10', buyQty: '2', getQty: '1', conditions: 'All products', categoryId: '', productIds: [] as string[],
    startsAt: new Date().toISOString().split('T')[0], endsAt: '',
    days: DAYS.map((_, i) => i), hours: [] as number[], customerType: 'All customers', active: true,
    // Sprint D fields
    stackPriority: '100', maxTotalUses: '', maxUsesPerCustomer: '', maxUsesPerDay: '',
    minLifetimeSpend: '', minVisits: '', excludeDiscounted: false,
    customer_group_id: null as string | null,
  });
  const [problem, setProblem] = useState('');
  const { products, categories } = usePickables();
  const [customerGroups, setCustomerGroups] = useState<Array<{ id: string; name: string }>>([]);

  useEffect(() => {
    fetch('/api/pos/customer-groups')
      .then(r => r.json())
      .then(d => setCustomerGroups(d.groups ?? []))
      .catch(() => setCustomerGroups([]))
  }, [])

  function upd(field: string, value: unknown) { setProblem(''); setForm(f => ({ ...f, [field]: value })); }

  async function save() {
    const made = tillPromoPayload(form);
    if ('error' in made) { setProblem(made.error); setStep(made.step); return; }
    setSaving(true); setProblem('');
    const res = await fetch('/api/pos/promotions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(made.payload) }).catch(() => null);
    if (!res?.ok) {
      const d = await res?.json().catch(() => null);
      setProblem(d?.error ?? 'That was not saved. Check your connection and try again.'); setSaving(false); return;
    }
    track('promotion_created', { type: form.type });
    setSaving(false);
    router.push('/pos/promotions');
  }

  return (
    <div style={{ minHeight: '100%', background: 'var(--bg-base)', color: 'var(--text-primary)', fontFamily: "'Manrope',sans-serif" }}>
      {/* Progress bar */}
      <div style={{ padding: '16px 28px', background: 'var(--bg-surface)', borderBottom: '1px solid var(--divider)' }}>
        <div style={{ display: 'flex', gap: 0, maxWidth: 700, overflowX: 'auto' }}>
          {STEP_LABELS.map((label, i) => (
            <div key={label} style={{ display: 'flex', alignItems: 'center', flex: i < 4 ? 1 : 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: step > i + 1 ? 'pointer' : 'default' }} onClick={() => { if (step > i + 1) setStep(i + 1); }}>
                <div style={{ width: 24, height: 24, borderRadius: '50%', background: step > i + 1 ? '#34D399' : step === i + 1 ? 'var(--violet)' : 'var(--bg-elevated)', color: step > i + 1 ? '#fff' : step === i + 1 ? '#fff' : 'var(--text-tertiary)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700 }}>
                  {step > i + 1 ? '✓' : i + 1}
                </div>
                <span style={{ fontSize: 12, color: step === i + 1 ? 'var(--text-primary)' : 'var(--text-tertiary)', fontWeight: step === i + 1 ? 700 : 400, whiteSpace: 'nowrap' }}>{label}</span>
              </div>
              {i < 4 && <div style={{ flex: 1, height: 2, background: step > i + 1 ? '#34D399' : 'var(--bg-overlay)', margin: '0 8px' }} />}
            </div>
          ))}
        </div>
      </div>

      <div style={{ padding: 28, maxWidth: 680 }}>
        {problem && <p role="alert" style={{ margin: '0 0 16px', padding: '10px 14px', borderRadius: 9, border: '1px solid rgba(239,68,68,0.4)', background: 'rgba(239,68,68,0.08)', color: 'var(--text-primary)', fontSize: 13 }}>{problem}</p>}
        {/* STEP 1 — Type */}
        {step === 1 && (<>
          <h2 style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>Promotion type</h2>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 20 }}>What kind of deal is this?</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(160px,1fr))', gap: 10, marginBottom: 24 }}>
            {PROMO_TYPES.map(t => (
              <div key={t} onClick={() => upd('type', t)} style={{ background: form.type === t ? 'var(--violet-dim)' : 'var(--bg-surface)', border: `2px solid ${form.type === t ? 'var(--violet)' : 'transparent'}`, borderRadius: 12, padding: '16px', cursor: 'pointer', fontSize: 14, fontWeight: 600, color: form.type === t ? 'var(--violet)' : 'var(--text-primary)' }}>
                🎯 {t}
              </div>
            ))}
          </div>
          <div style={{ marginBottom: 20 }}>
            <label style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6 }}>Promotion name (optional)</label>
            <input value={form.name} onChange={e => upd('name', e.target.value)} placeholder={tillPromoName({ ...form, name: '' })} style={{ ...iS, width: '100%', boxSizing: 'border-box' }} />
          </div>
          <div style={{ marginBottom: 24, display: 'flex', gap: 14, flexWrap: 'wrap' }}>
            {(form.type === 'Buy X get Y' || form.type === 'Mix & match') && <div>
              <label style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6 }}>{form.type === 'Mix & match' ? 'Any how many' : 'Buy'}</label>
              <input type="number" min={1} aria-label="Buy" value={form.buyQty} onChange={e => upd('buyQty', e.target.value)} style={{ ...iS, width: 120 }} />
            </div>}
            {form.type === 'Buy X get Y' ? <div>
              <label style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6 }}>Get free</label>
              <input type="number" min={1} aria-label="Get free" value={form.getQty} onChange={e => upd('getQty', e.target.value)} style={{ ...iS, width: 120 }} />
            </div> : <div>
              <label style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6 }}>{form.type === 'Percent off' ? 'Discount %' : form.type === 'Fixed off' ? 'Discount A$' : 'Price for the deal A$'}</label>
              <input type="number" min={0} aria-label="Amount" value={form.rate} onChange={e => upd('rate', e.target.value)} style={{ ...iS, width: 120 }} />
            </div>}
          </div>
          <button onClick={() => setStep(2)} style={{ padding: '10px 28px', borderRadius: 9, border: 'none', background: 'var(--violet)', color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Continue →</button>
        </>)}

        {/* STEP 2 — Conditions */}
        {step === 2 && (<>
          <h2 style={{ fontSize: 18, fontWeight: 700, marginBottom: 20 }}>Conditions</h2>
          {form.type === 'Bundle price' ? <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 12 }}>Choose the products in the bundle.</p> : <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 24 }}>
            {CONDITION_TYPES.map(c => (
              <label key={c} style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', fontSize: 14 }}>
                <input type="radio" name="cond" checked={form.conditions === c} onChange={() => upd('conditions', c)} style={{ accentColor: 'var(--violet)' }} />
                {c}
              </label>
            ))}
          </div>}
          {form.type !== 'Bundle price' && form.conditions === 'Category' && <div style={{ marginBottom: 20 }}><ProductPick label="Category" placeholder="Search categories…" list={categories} value={form.categoryId} onPick={id => upd('categoryId', id)} style={{ ...iS, width: '100%', boxSizing: 'border-box' }} /></div>}
          {(form.type === 'Bundle price' || form.conditions === 'Brand' || form.conditions === 'Specific products') && <div style={{ marginBottom: 20 }}>
            {form.type !== 'Bundle price' && form.conditions === 'Brand' && <p style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '0 0 8px' }}>Choose the brand’s products.</p>}
            <ProductMultiPick label="Products" placeholder="Search products…" list={products} ids={form.productIds} onChange={ids => upd('productIds', ids)} style={{ ...iS, width: '100%', boxSizing: 'border-box' }} />
          </div>}
          <div style={{ display: 'flex', gap: 10 }}>
            <button onClick={() => setStep(1)} style={{ padding: '10px 20px', borderRadius: 9, border: '1px solid var(--border-default)', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>← Back</button>
            <button onClick={() => setStep(3)} style={{ padding: '10px 28px', borderRadius: 9, border: 'none', background: 'var(--violet)', color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Continue →</button>
          </div>
        </>)}

        {/* STEP 3 — Schedule */}
        {step === 3 && (<>
          <h2 style={{ fontSize: 18, fontWeight: 700, marginBottom: 20 }}>Schedule</h2>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 20 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6 }}>Starts</label>
              <input type="date" value={form.startsAt} onChange={e => upd('startsAt', e.target.value)} style={iS} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6 }}>Ends (optional)</label>
              <input type="date" value={form.endsAt} onChange={e => upd('endsAt', e.target.value)} style={iS} />
            </div>
          </div>
          <div style={{ marginBottom: 24 }}>
            <label style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginBottom: 10 }}>Days of week</label>
            <div style={{ display: 'flex', gap: 6 }}>
              {DAYS.map((d, i) => (
                <button key={d} style={tBtn(form.days.includes(i))} onClick={() => upd('days', form.days.includes(i) ? form.days.filter(x => x !== i) : [...form.days, i])}>{d}</button>
              ))}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button onClick={() => setStep(2)} style={{ padding: '10px 20px', borderRadius: 9, border: '1px solid var(--border-default)', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>← Back</button>
            <button onClick={() => setStep(4)} style={{ padding: '10px 28px', borderRadius: 9, border: 'none', background: 'var(--violet)', color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Continue →</button>
          </div>
        </>)}

        {/* STEP 4 — Customer eligibility */}
        {step === 4 && (<>
          <h2 style={{ fontSize: 18, fontWeight: 700, marginBottom: 20 }}>Customer eligibility</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 24 }}>
            {CUSTOMER_TYPES.map(c => (
              <label key={c} style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', fontSize: 14 }}>
                <input type="radio" name="cust" checked={form.customerType === c} onChange={() => upd('customerType', c)} style={{ accentColor: 'var(--violet)' }} />
                {c}
              </label>
            ))}
          </div>
          {form.customerType === 'Group' && <p style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '-12px 0 20px' }}>Choose the group just below.</p>}

          {/* Customer tier conditions */}
          <div style={{ borderTop: '1px solid var(--divider)', paddingTop: 20, marginBottom: 20 }}>
            <h3 style={{ fontSize: 14, fontWeight: 700, marginBottom: 14 }}>Tier conditions (optional)</h3>
            <div style={{ marginBottom: 14 }}>
              <label style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6 }}>Customer group (optional)</label>
              <select
                value={form.customer_group_id ?? ''}
                onChange={e => setForm(f => ({ ...f, customer_group_id: e.target.value || null }))}
                style={iS}
              >
                <option value="">All customers</option>
                {customerGroups.map(g => (
                  <option key={g.id} value={g.id}>{g.name}</option>
                ))}
              </select>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6 }}>Min lifetime spend (A$)</label>
                <input type="number" min={0} value={form.minLifetimeSpend} onChange={e => upd('minLifetimeSpend', e.target.value)} placeholder="e.g. 500" style={iS} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6 }}>Min visit count</label>
                <input type="number" min={0} value={form.minVisits} onChange={e => upd('minVisits', e.target.value)} placeholder="e.g. 5" style={iS} />
              </div>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', fontSize: 14 }}>
              <input type="checkbox" checked={form.excludeDiscounted} onChange={e => upd('excludeDiscounted', e.target.checked)} style={{ accentColor: 'var(--violet)' }} />
              Exclude items already on sale
            </label>
          </div>

          {/* Usage limits */}
          <div style={{ borderTop: '1px solid var(--divider)', paddingTop: 20, marginBottom: 24 }}>
            <h3 style={{ fontSize: 14, fontWeight: 700, marginBottom: 14 }}>Usage limits</h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6 }}>Stack priority (lower = first)</label>
                <input type="number" min={1} value={form.stackPriority} onChange={e => upd('stackPriority', e.target.value)} placeholder="100" style={iS} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6 }}>Max total uses</label>
                <input type="number" min={1} value={form.maxTotalUses} onChange={e => upd('maxTotalUses', e.target.value)} placeholder="Unlimited" style={iS} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6 }}>Max per customer</label>
                <input type="number" min={1} value={form.maxUsesPerCustomer} onChange={e => upd('maxUsesPerCustomer', e.target.value)} placeholder="Unlimited" style={iS} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6 }}>Max per day</label>
                <input type="number" min={1} value={form.maxUsesPerDay} onChange={e => upd('maxUsesPerDay', e.target.value)} placeholder="Unlimited" style={iS} />
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10 }}>
            <button onClick={() => setStep(3)} style={{ padding: '10px 20px', borderRadius: 9, border: '1px solid var(--border-default)', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>← Back</button>
            <button onClick={() => setStep(5)} style={{ padding: '10px 28px', borderRadius: 9, border: 'none', background: 'var(--violet)', color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Review →</button>
          </div>
        </>)}

        {/* STEP 5 — Review */}
        {step === 5 && (<>
          <h2 style={{ fontSize: 18, fontWeight: 700, marginBottom: 20 }}>Review & Activate</h2>
          <div style={{ background: 'var(--bg-surface)', borderRadius: 14, padding: 22, marginBottom: 24 }}>
            {[
              ['Name', tillPromoName(form)],
              ['Type', form.type],
              ['Discount', tillPromoName({ ...form, name: '' })],
              ['Conditions', (form.type === 'Bundle price' ? 'Specific products' : form.conditions) + (form.type !== 'Bundle price' && form.conditions === 'Category' ? `: ${categories.find(c => c.id === form.categoryId)?.name ?? 'none chosen'}` : form.type === 'Bundle price' || form.conditions !== 'All products' ? `: ${form.productIds.map(id => products.find(p => p.id === id)?.name ?? 'Item').join(', ') || 'none chosen'}` : '')],
              ['Starts', form.startsAt || 'Immediately'],
              ['Ends', form.endsAt || 'No end date'],
              ['Days', form.days.map(d => DAYS[d]).join(', ')],
              ['Customers', form.customerType],
            ].map(([l, v]) => (
              <div key={l} style={{ display: 'flex', justifyContent: 'space-between', padding: '9px 0', borderBottom: '1px solid var(--divider)' }}>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{l}</span>
                <span style={{ fontSize: 13, fontWeight: 600 }}>{v}</span>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button onClick={() => setStep(4)} style={{ padding: '10px 20px', borderRadius: 9, border: '1px solid var(--border-default)', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>← Back</button>
            <button onClick={save} disabled={saving} style={{ padding: '10px 28px', borderRadius: 9, border: 'none', background: saving ? 'var(--bg-elevated)' : '#34D399', color: saving ? 'var(--text-secondary)' : '#000', fontSize: 14, fontWeight: 700, cursor: saving ? 'not-allowed' : 'pointer', fontFamily: 'inherit' }}>
              {saving ? 'Saving…' : '✓ Activate Promotion'}
            </button>
          </div>
        </>)}
      </div>
    </div>
  );
}
