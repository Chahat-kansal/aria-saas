'use client';
import { useState, useEffect } from 'react';
import { PUBLIC_ORIGIN } from '@/lib/public/site-url';

interface OnlineSettings { enabled: boolean; store_name: string | null; store_slug: string | null; settings?: { payid?: string; payid_name?: string; description?: string; [k: string]: unknown } | null }

// EXTERNAL-1 — the store lives at /store/<slug>. This page linked to /shop/<slug>, which has never existed.

export default function OnlineStorePage() {
  const [settings, setSettings] = useState<OnlineSettings>({ enabled: false, store_name: '', store_slug: '', settings: {} });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);
  const [bizSlug, setBizSlug] = useState('');

  useEffect(() => {
    fetch('/api/pos/online').then(r => r.json()).then(d => {
      if (d.settings) setSettings(d.settings);
      setBizSlug(d.business_slug ?? '');
      setLoading(false);
    }).catch(() => { setErr('Your store settings could not be loaded. Please refresh.'); setLoading(false); });
  }, []);

  async function save() {
    setSaving(true); setErr('');
    const res = await fetch('/api/pos/online', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(settings) }).catch(() => null);
    const d = await res?.json().catch(() => null) as { error?: string } | null;
    setSaving(false);
    if (!res?.ok) { setErr(d?.error ?? 'Your changes were not saved. Please try again.'); return; }
    setSaved(true);
    setTimeout(() => setSaved(false), 3000);
  }

  const slug = settings.store_slug || bizSlug;
  const storeUrl = slug ? `/store/${slug}` : null;
  const fullUrl = storeUrl ? PUBLIC_ORIGIN + storeUrl : '';

  return (
    <div className="p-6 max-w-2xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-semibold text-[#1a1a16]">Online Store</h1>
          <p className="text-xs text-[rgba(26,26,22,.45)] mt-0.5">Sell your products online with a public storefront</p>
        </div>
        {storeUrl && (
          <a href={storeUrl} target="_blank" rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-lg text-xs font-medium border border-[rgba(0,0,0,.1)] text-[rgba(26,26,22,.6)] hover:bg-[rgba(0,0,0,.04)] transition-colors">
            View Store →
          </a>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-[rgba(0,0,0,.08)] shadow-sm p-6 space-y-5">
        {/* Enable toggle */}
        <div className="flex items-center justify-between p-4 rounded-xl" style={{ background: settings.enabled ? 'rgba(22,163,74,.06)' : 'rgba(0,0,0,.03)', border: `1.5px solid ${settings.enabled ? 'rgba(22,163,74,.2)' : 'rgba(0,0,0,.08)'}` }}>
          <div>
            <p className="text-sm font-semibold text-[#1a1a16]">{settings.enabled ? 'Store is Live' : 'Store is Offline'}</p>
            <p className="text-xs text-[rgba(26,26,22,.45)] mt-0.5">{settings.enabled ? 'Your store is publicly visible and accepting orders' : 'Enable to publish your online storefront'}</p>
          </div>
          <button onClick={() => setSettings(s => ({ ...s, enabled: !s.enabled }))}
            className={`relative w-11 h-6 rounded-full transition-colors ${settings.enabled ? 'bg-violet-500' : 'bg-[rgba(0,0,0,.15)]'}`}>
            <span className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${settings.enabled ? 'translate-x-5.5 left-0' : 'left-0.5'}`} style={{ transform: settings.enabled ? 'translateX(20px)' : 'translateX(0)' }} />
          </button>
        </div>

        <div>
          <label className="block text-xs font-medium text-[rgba(26,26,22,.6)] mb-1.5">Store Name</label>
          <input value={settings.store_name ?? ''} onChange={e => setSettings(s => ({ ...s, store_name: e.target.value }))}
            placeholder="My Awesome Store"
            className="w-full bg-[#fafaf8] border border-[rgba(0,0,0,.1)] rounded-lg px-3 py-2.5 text-sm text-[#1a1a16] placeholder-[rgba(26,26,22,.3)] focus:outline-none focus:border-[#2563eb]" />
        </div>

        <div>
          <label className="block text-xs font-medium text-[rgba(26,26,22,.6)] mb-1.5">Store URL Slug</label>
          <div className="flex items-center gap-0">
            <span className="px-3 py-2.5 bg-[rgba(0,0,0,.04)] border border-r-0 border-[rgba(0,0,0,.1)] rounded-l-lg text-xs text-[rgba(26,26,22,.5)]">ariaos.site/store/</span>
            <input value={settings.store_slug ?? ''} onChange={e => setSettings(s => ({ ...s, store_slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') }))}
              placeholder={bizSlug || 'my-store'}
              className="flex-1 bg-[#fafaf8] border border-[rgba(0,0,0,.1)] rounded-r-lg px-3 py-2.5 text-sm text-[#1a1a16] placeholder-[rgba(26,26,22,.3)] focus:outline-none focus:border-[#2563eb]" />
          </div>
        </div>

        {storeUrl && (
          <div className="flex items-center gap-3 flex-wrap">
            <a href={storeUrl} target="_blank" rel="noopener noreferrer" className="text-sm text-[#2563eb] underline break-all">{fullUrl}</a>
            <button onClick={() => navigator.clipboard?.writeText(fullUrl).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) }).catch(() => {})}
              className="px-3 min-h-[44px] rounded-lg text-xs font-medium border border-[rgba(0,0,0,.1)] text-[#1a1a16]">{copied ? 'Copied' : 'Copy link'}</button>
          </div>
        )}

        <div>
          <label htmlFor="store-description" className="block text-xs font-medium text-[rgba(26,26,22,.6)] mb-1.5">Store Description</label>
          <textarea id="store-description" value={settings.settings?.description ?? ''} onChange={e => setSettings(s => ({ ...s, settings: { ...(s.settings ?? {}), description: e.target.value } }))} rows={3} maxLength={300}
            placeholder="Describe your store to customers…"
            className="w-full bg-[#fafaf8] border border-[rgba(0,0,0,.1)] rounded-lg px-3 py-2.5 text-sm text-[#1a1a16] placeholder-[rgba(26,26,22,.3)] focus:outline-none focus:border-[#2563eb] resize-none" />
        </div>

        <div>
          <label htmlFor="online-payid" className="block text-xs font-medium text-[rgba(26,26,22,.6)] mb-1.5">PayID for online orders (optional)</label>
          <input id="online-payid" value={settings.settings?.payid ?? ''} onChange={e => setSettings(s => ({ ...s, settings: { ...(s.settings ?? {}), payid: e.target.value } }))}
            placeholder="phone, email or ABN" className="w-full bg-[#fafaf8] border border-[rgba(0,0,0,.1)] rounded-lg px-3 py-2.5 text-sm text-[#1a1a16] mb-2" />
          <input aria-label="Name on the PayID" value={settings.settings?.payid_name ?? ''} onChange={e => setSettings(s => ({ ...s, settings: { ...(s.settings ?? {}), payid_name: e.target.value } }))}
            placeholder="Name customers will see on the PayID" className="w-full bg-[#fafaf8] border border-[rgba(0,0,0,.1)] rounded-lg px-3 py-2.5 text-sm text-[#1a1a16]" />
          <p className="text-xs text-[rgba(26,26,22,.4)] mt-1.5">Customers can pick PayID on your menu only after you fill this in. It is shown to them after they order.</p>
        </div>

        <div className="pt-1 border-t border-[rgba(0,0,0,.06)] flex items-center justify-between">
          <p className="text-xs text-[rgba(26,26,22,.4)]">Every active product appears in your store</p>
          <div className="flex items-center gap-3">
            {err && <span role="alert" className="text-xs text-red-600 font-medium">{err}</span>}
            {saved && <span className="text-xs text-violet-600 font-medium">Saved!</span>}
            <button onClick={save} disabled={saving}
              className="px-4 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-50"
              style={{ background: 'linear-gradient(135deg,#2563eb,#1d4ed8)' }}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}