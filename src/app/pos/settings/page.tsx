'use client';
import DesignPicker from '@/components/pos/till-next/DesignPicker';
import SettingsWait from '@/components/pos/SettingsWait';
import { savePosSettings } from '@/lib/pos/settings-form';
import { useState, useEffect } from 'react';
import SwitchPlate from '@/components/pos/shop/SwitchPlate';
import { useTillChoice } from '@/lib/pos/till-design';
import Link from 'next/link';

const C = { bg: 'var(--bg-base)', card: 'var(--bg-surface)', border: '#D9D9D9', text: 'var(--text-primary)', muted: 'var(--text-secondary)', dim: 'var(--text-tertiary)', violet: '#006AFF', green: '#00B140', red: '#EF4444' };
const iStyle: React.CSSProperties = { background: 'var(--bg-base)', border: `1px solid ${C.border}`, borderRadius: 8, padding: '9px 12px', fontSize: 13, color: C.text, outline: 'none', width: '100%', fontFamily: 'inherit' };
const lStyle: React.CSSProperties = { display: 'block', fontSize: 11, fontWeight: 700, color: C.muted, marginBottom: 6 };

interface Settings {
  business_name: string; currency: string; tax_inclusive: boolean;
  receipt_footer: string; receipt_header: string; business_abn: string;
  business_address: string; business_phone: string; business_website: string;
  receipt_show_gst: boolean; receipt_show_cashier: boolean; receipt_show_loyalty: boolean;
  low_stock_notify: boolean; loyalty_enabled: boolean; cash_rounding: boolean;
  display_mode: 'classic' | 'journey';
}

const SETTING_SECTIONS = [
  { label: 'Payment Methods', href: '/pos/settings/payments', desc: 'Configure EFTPOS, cash, and split payment options' },
  { label: 'Tax Rates', href: '/pos/settings/tax', desc: 'Manage GST and custom tax rates' },
  { label: 'Loyalty Program', href: '/pos/settings/loyalty', desc: 'Points per dollar, redemption thresholds' },
  { label: 'Users & Permissions', href: '/pos/settings/users', desc: 'Manage register staff and access levels' },
  { label: 'Surcharging', href: '/pos/settings/surcharging', desc: 'Weekend and public holiday surcharges' },
  { label: 'Tips', href: '/pos/settings/tips', desc: 'Offer an optional tip on the till. Off until you turn it on' },
  { label: 'Spoken alerts', href: '/pos/settings/announce', desc: 'The till says it when there is a void, a refund, a big discount or the drawer is opened. Off until you turn it on' },
  { label: 'Scale labels', href: '/pos/settings/labels', desc: 'Read the price or weight inside your scale\'s barcodes. Off until you turn it on' },
  { label: 'Integrations', href: '/pos/settings/integrations', desc: 'Xero, accounting, and third-party connections' },
];

const DEFAULT: Settings = {
  business_name: '', currency: 'AUD', tax_inclusive: true,
  receipt_footer: 'Thank you for your business!', receipt_header: '',
  business_abn: '', business_address: '', business_phone: '', business_website: '',
  receipt_show_gst: true, receipt_show_cashier: true, receipt_show_loyalty: true,
  low_stock_notify: true, loyalty_enabled: false, cash_rounding: true,
  // ARIA-DISPLAY-2B — 'classic' so an owner who has never opened this page, and every business
  // with no pos_settings row at all (which is currently all of them), keeps today's screen.
  display_mode: 'classic',
};

export default function SettingsPage() {
  const shop = !!useTillChoice();
  const [form, setForm]     = useState<Settings>(DEFAULT);
  const [loading, setLoading] = useState(true);
  const [saving,  setSaving]  = useState(false);
  const [saved,   setSaved]   = useState(false);
  const [failed,  setFailed]  = useState(false);   // the saved values did not load: showing the form would let Save write defaults over them
  const [error,   setError]   = useState<string | null>(null);
  const [tab,     setTab]     = useState<'general' | 'receipt'>('general');

  const load = () => {
    setLoading(true); setFailed(false);
    const read = async (u: string) => { const r = await fetch(u); if (!r.ok) throw new Error(u); return r.json(); };
    Promise.all([
      read('/api/pos/settings'),
      read('/api/loyalty/config'),
    ]).then(([sd, ld]) => {
      const merged: Settings = { ...DEFAULT, ...(sd.settings ?? {}) };
      // program_enabled on pos_loyalty_config is canonical; override loyalty_enabled from it
      if (typeof (ld.config as { program_enabled?: boolean } | null)?.program_enabled === 'boolean') {
        merged.loyalty_enabled = (ld.config as { program_enabled: boolean }).program_enabled;
      }
      setForm(merged);
      setLoading(false);
    }).catch(() => { setFailed(true); setLoading(false); });
  };
  useEffect(load, []);

  async function save() {
    setSaving(true);
    // loyalty_enabled excluded from pos_settings write — pos_loyalty_config.program_enabled is canonical
    const { loyalty_enabled, ...posSettingsBody } = form;
    setError(null);
    const problem = await savePosSettings(posSettingsBody) ?? await savePosSettings({ program_enabled: loyalty_enabled }, '/api/loyalty/config');
    if (problem) { setError(problem); setSaving(false); return; }
    // ARIA-DISPLAY-2B — push the backdrop change to an already-open display so nobody has to walk
    // over and reload the screen. Same-origin BroadcastChannel, the transport the display already
    // listens on. Fire-and-forget: if no display is open, nothing listens and nothing breaks.
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const bc = new BroadcastChannel('aria-pos-display');
        bc.postMessage({ type: 'display_mode', mode: form.display_mode });
        bc.close();
      }
    } catch { /* non-fatal — the terminal's next payload carries the mode anyway */ }
    setSaving(false); setSaved(true);
    setTimeout(() => setSaved(false), 3000);
  }

  const F = (key: keyof Settings) => ({
    value: form[key] as string,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      setForm(f => ({ ...f, [key]: e.target.value })),
  });
  const CHK = (key: keyof Settings) => ({
    checked: form[key] as boolean,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm(f => ({ ...f, [key]: e.target.checked })),
  });

  if (failed) return <SettingsWait failed onRetry={load} />;
  return (
    <div style={{ minHeight: '100%', background: C.bg, color: C.text, fontFamily: "'Manrope',sans-serif", padding: '20px 24px', maxWidth: 720, margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
        <div>
          <h1 style={{ fontSize: 20, fontWeight: 700, color: C.text, marginBottom: 2 }}>Settings</h1>
          <p style={{ fontSize: 12, color: C.muted }}>POS configuration and receipt template</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {error && <span role="alert" style={{ fontSize: 13, color: '#EF4444', fontWeight: 600 }}>{error}</span>}
          {saved && <span style={{ fontSize: 12, color: C.green, fontWeight: 600 }}>Saved!</span>}
          <button onClick={save} disabled={saving}
            style={{ padding: '9px 20px', borderRadius: 9, border: 'none', background: C.violet, color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', opacity: saving ? 0.6 : 1 }}>
            {saving ? 'Saving…' : 'Save Settings'}
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: 4, marginBottom: 20, background: '#FAFAFA', borderRadius: 10, padding: 4, width: 'fit-content' }}>
        {(['general', 'receipt'] as const).map(t => (
          <button key={t} onClick={() => setTab(t)}
            style={{ padding: '7px 18px', borderRadius: 8, fontSize: 13, fontWeight: 600, textTransform: 'capitalize', cursor: 'pointer', fontFamily: 'inherit', border: 'none', background: tab === t ? C.card : 'transparent', color: tab === t ? C.text : C.muted }}>
            {t}
          </button>
        ))}
      </div>

      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 48 }}>
          <div style={{ width: 24, height: 24, borderRadius: '50%', border: `2px solid rgba(139,92,246,0.3)`, borderTopColor: C.violet, animation: 'pos-processing 0.7s linear infinite' }} />
        </div>
      ) : tab === 'general' ? (
        <>
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, padding: '20px 22px', marginBottom: 14 }}>
            <p style={{ fontSize: 11, fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 16 }}>Business</p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }}>
              <div>
                <label style={lStyle}>Business Name</label>
                <input {...F('business_name')} style={iStyle} />
              </div>
              <div>
                <label style={lStyle}>Currency</label>
                <select {...F('currency')} style={{ ...iStyle, background: 'var(--bg-base)' }}>
                  {['AUD', 'NZD', 'USD', 'GBP', 'EUR', 'CAD', 'SGD'].map(c => (
                    <option key={c} style={{ background: 'var(--bg-base)', color: C.text }}>{c}</option>
                  ))}
                </select>
              </div>
            </div>
            {shop && <SwitchPlate name={String(form.business_name || 'Your shop')} switches={([
              ['tax_inclusive', 'Tax-inclusive pricing (GST included in displayed prices)', 'Prices with GST'], ['cash_rounding', 'Cash rounding — round to nearest 5 cents', 'Round cash to 5c'], ['low_stock_notify', 'Notify when stock is low', 'Low stock alerts'], ['loyalty_enabled', 'Enable loyalty points program', 'Loyalty points'],
            ] as const).map(([key, label, short]) => ({ key, label, short, on: !!form[key], set: (on: boolean) => setForm(f => ({ ...f, [key]: on })) }))} />}
            <div hidden={shop} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {([
                ['tax_inclusive',    'Tax-inclusive pricing (GST included in displayed prices)'],
                ['cash_rounding',    'Cash rounding — round to nearest 5 cents'],
                ['low_stock_notify', 'Notify when stock is low'],
                ['loyalty_enabled',  'Enable loyalty points program'],
              ] as const).map(([k, label]) => (
                <label key={k} style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input type="checkbox" {...CHK(k as keyof Settings)} style={{ accentColor: C.violet, width: 14, height: 14 }} />
                  <span style={{ fontSize: 13, color: C.text }}>{label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* ARIA-DISPLAY-2B — customer display backdrop */}
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, padding: '20px 22px', marginBottom: 14 }}>
            <p style={{ fontSize: 11, fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 6 }}>Customer Display</p>
            <p style={{ fontSize: 12, color: C.muted, marginBottom: 14 }}>
              What the customer-facing screen shows behind the order. The order, celebration and greeting are the same either way.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {([
                ['classic', 'Classic', 'The current animated backdrop.'],
                ['journey', 'Journey', 'A slow film of the Southern Ocean cliffs. Dims while an order is on screen.'],
              ] as const).map(([value, label, desc]) => (
                <label key={value} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer' }}>
                  <input
                    type="radio"
                    name="display_mode"
                    value={value}
                    checked={form.display_mode === value}
                    onChange={() => setForm(f => ({ ...f, display_mode: value }))}
                    style={{ accentColor: C.violet, width: 14, height: 14, marginTop: 2 }}
                  />
                  <span>
                    <span style={{ fontSize: 13, color: C.text, fontWeight: 600 }}>{label}</span>
                    <span style={{ display: 'block', fontSize: 12, color: C.muted }}>{desc}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>

          {/* Till design: looks only, kept on this device */}
          <div id="till-design" ref={el => { if (el && window.location.hash === '#till-design') el.scrollIntoView({ block: 'start' }) }} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, padding: '20px 22px', marginBottom: 14, scrollMarginTop: 12 }}>
            <p style={{ fontSize: 11, fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 6 }}>Till design</p>
            <p style={{ fontSize: 12, color: C.muted, marginBottom: 14 }}>
              What the Terminal button opens on this device. Every button and every sale works the same in all of them, in light and in dark, and you can switch at any time, even during a sale.
            </p>
            <DesignPicker />
          </div>

          {/* Layout customisation */}
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, padding: '18px 22px', marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <p style={{ fontSize: 13, fontWeight: 600, color: C.text, marginBottom: 3 }}>Customise layout</p>
                <p style={{ fontSize: 11, color: C.muted }}>Drag and drop nav items and create groups. Changes save automatically.</p>
              </div>
              <button
                onClick={() => window.dispatchEvent(new CustomEvent('pos-customise-layout'))}
                style={{ padding: '9px 20px', borderRadius: 9, border: 'none', background: '#2D5240', color: '#7FB897', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' }}
              >
                Customise layout
              </button>
            </div>
          </div>

          {/* Sub-sections */}
          <p style={{ fontSize: 11, fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 12 }}>More Settings</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,1fr)', gap: 10 }}>
            {SETTING_SECTIONS.map(s => (
              <Link key={s.href} href={s.href}
                style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, padding: '14px 18px', textDecoration: 'none', display: 'block' }}>
                <p style={{ fontSize: 13, fontWeight: 600, color: C.text, marginBottom: 3 }}>{s.label}</p>
                <p style={{ fontSize: 11, color: C.muted }}>{s.desc}</p>
              </Link>
            ))}
          </div>
        </>
      ) : (
        /* Receipt tab */
        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, padding: '20px 22px' }}>
          <p style={{ fontSize: 11, fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 16 }}>Receipt Template</p>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }}>
            <div>
              <label style={lStyle}>ABN</label>
              <input {...F('business_abn')} placeholder="e.g. 12 345 678 901" style={iStyle} />
            </div>
            <div>
              <label style={lStyle}>Phone</label>
              <input {...F('business_phone')} placeholder="+61 2 1234 5678" style={iStyle} />
            </div>
          </div>

          <div style={{ marginBottom: 14 }}>
            <label style={lStyle}>Business Address</label>
            <textarea {...F('business_address')} rows={2} placeholder="123 Main St, Sydney NSW 2000"
              style={{ ...iStyle, resize: 'vertical' }} />
          </div>

          <div style={{ marginBottom: 14 }}>
            <label style={lStyle}>Website</label>
            <input {...F('business_website')} placeholder="https://yourstore.com.au" style={iStyle} />
          </div>

          <div style={{ marginBottom: 14 }}>
            <label style={lStyle}>Receipt Header</label>
            <textarea {...F('receipt_header')} rows={2} placeholder="Custom text at the top of every receipt"
              style={{ ...iStyle, resize: 'vertical' }} />
          </div>

          <div style={{ marginBottom: 16 }}>
            <label style={lStyle}>Receipt Footer</label>
            <textarea {...F('receipt_footer')} rows={2} placeholder="Thank you for your business!"
              style={{ ...iStyle, resize: 'vertical' }} />
          </div>

          <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 16 }}>
            <p style={{ fontSize: 11, fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 12 }}>Show on Receipt</p>
            {([
              ['receipt_show_gst',     'GST breakdown (excl. GST + GST amount)'],
              ['receipt_show_cashier', 'Cashier name'],
              ['receipt_show_loyalty', 'Loyalty points earned'],
            ] as const).map(([k, label]) => (
              <label key={k} style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', marginBottom: 10 }}>
                <input type="checkbox" {...CHK(k as keyof Settings)} style={{ accentColor: C.violet, width: 14, height: 14 }} />
                <span style={{ fontSize: 13, color: C.text }}>{label}</span>
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
